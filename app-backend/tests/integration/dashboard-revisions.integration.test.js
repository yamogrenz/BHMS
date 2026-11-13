const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const pool = require("../../src/config/database");
const schema = "revision_test_" + randomUUID().replaceAll("-", "");
let client;
before(async () => {
  client = await pool.connect();
  await client.query("CREATE SCHEMA " + schema);
  await client.query("SET search_path=" + schema);
  await client.query(`CREATE TABLE users(id BIGINT PRIMARY KEY,role TEXT,full_name TEXT,profile_image TEXT);
 CREATE TABLE boarding_houses(id BIGINT PRIMARY KEY,owner_id BIGINT);
 CREATE TABLE rooms(id BIGINT PRIMARY KEY,boarding_house_id BIGINT);
 CREATE TABLE bookings(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT,notes TEXT);
 CREATE TABLE visit_requests(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT);
 CREATE TABLE payments(id BIGINT PRIMARY KEY,booking_id BIGINT,amount NUMERIC);
 CREATE TABLE leases(id BIGINT PRIMARY KEY,tenant_id BIGINT,owner_id BIGINT);
 CREATE TABLE maintenance_requests(id BIGINT PRIMARY KEY,tenant_id BIGINT,room_id BIGINT);
 CREATE TABLE images(id BIGINT PRIMARY KEY,owner_id BIGINT,room_id BIGINT,property_id BIGINT);
 CREATE TABLE room_utility_bills(id BIGINT PRIMARY KEY,owner_id BIGINT);
 CREATE TABLE room_utility_charges(id BIGINT PRIMARY KEY,bill_id BIGINT,tenant_id BIGINT);
 CREATE TABLE room_utility_bill_photos(bill_id BIGINT);
 INSERT INTO users(id,role,full_name)VALUES(1,'admin','Admin'),(2,'tenant','Tenant'),(3,'tenant','Other tenant'),(7,'owner','Owner'),(8,'owner','Other owner');
 INSERT INTO boarding_houses VALUES(1,7),(2,8);INSERT INTO rooms VALUES(1,1),(2,2);INSERT INTO bookings VALUES(1,2,1,'Original'),(2,3,2,'Other');INSERT INTO payments VALUES(1,1,1000);`);
  await client.query(
    fs.readFileSync(
      path.join(
        __dirname,
        "../../database/migrations/20261114-dashboard-revisions.sql",
      ),
      "utf8",
    ),
  );
});
after(async () => {
  if (client) {
    await client.query("SET search_path=public");
    await client.query("DROP SCHEMA " + schema + " CASCADE");
    client.release();
  }
  await pool.end();
});
const versions = async (id) =>
  Object.fromEntries(
    (
      await client.query(
        "SELECT topic,version::text AS version FROM dashboard_revisions WHERE user_id=$1",
        [id],
      )
    ).rows.map((row) => [row.topic, row.version]),
  );
test("payment changes invalidate only the participating owner and tenant", async () => {
  const owner = await versions(7),
    tenant = await versions(2),
    other = await versions(8);
  await client.query("UPDATE payments SET amount=1200 WHERE id=1");
  assert.notEqual((await versions(7)).payments, owner.payments);
  assert.notEqual((await versions(2)).payments, tenant.payments);
  assert.deepEqual(await versions(8), other);
});
test("revision changes roll back with their business transaction", async () => {
  const previous = await versions(7);
  await client.query("BEGIN");
  await client.query("UPDATE bookings SET notes='Changed' WHERE id=1");
  assert.notEqual((await versions(7)).bookings, previous.bookings);
  await client.query("ROLLBACK");
  assert.deepEqual(await versions(7), previous);
});
test("profile changes reach related accounts and administrators without touching unrelated tenants", async () => {
  const owner = await versions(7),
    admin = await versions(1),
    other = await versions(3);
  await client.query(
    "UPDATE users SET profile_image='/uploads/profile/new.webp' WHERE id=2",
  );
  assert.notEqual((await versions(7)).profiles, owner.profiles);
  assert.notEqual((await versions(1)).users, admin.users);
  assert.deepEqual(await versions(3), other);
});
test("new utility bills invalidate the billed tenant even before any payment exists", async () => {
  const tenant = await versions(2),
    owner = await versions(7),
    other = await versions(3);
  await client.query(
    "INSERT INTO room_utility_bills VALUES(1,7);INSERT INTO room_utility_charges VALUES(1,1,2);INSERT INTO room_utility_bill_photos VALUES(1);",
  );
  assert.notEqual((await versions(2)).payments, tenant.payments);
  assert.notEqual((await versions(7)).payments, owner.payments);
  assert.deepEqual(await versions(3), other);
});
test("polling reads a fixed number of indexed counters regardless of booking history size", async () => {
  await client.query(
    "INSERT INTO bookings SELECT n,2,1,repeat('Historical notes ',100) FROM generate_series(100,1099)n",
  );
  const start = performance.now();
  for (let i = 0; i < 50; i++) {
    const rows = (
      await client.query(
        "SELECT topic,version::text AS version FROM dashboard_revisions WHERE user_id=$1",
        [7],
      )
    ).rows;
    assert.equal(rows.length, 9);
    assert(rows.every((row) => typeof row.version === "string"));
  }
  console.log(
    "REVISION_POLL_BASELINE " +
      JSON.stringify({
        historyRows: 1002,
        polls: 50,
        totalMs: Math.round(performance.now() - start),
        maximumReturnedRows: 9,
      }),
  );
});
