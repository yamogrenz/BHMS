const { test } = require('node:test');
const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { report, range } = require('../../src/features/reports/property-reports');
test('report ranges are ordered, bounded and cannot include the future', () => {
  assert.deepEqual(range({ from: '2025-12', to: '2026-11' }, '2026-11-09'), [
    '2025-12-01',
    '2026-11-01',
  ]);
  for (const [from, to] of [
    ['2025-10', '2026-10'],
    ['2026-02', '2026-01'],
    ['2026-02', '2026-12'],
    ['2026-13', '2026-13'],
    [[], null],
  ])
    assert.throws(() => range({ from, to }, '2026-11-09'), { status: 400 });
});
test(
  'reports separate occupancy, booking outcomes and receipts and enforce full property grants',
  {
    skip: !/^kalirent_integration_[a-f0-9]{32}$/.test(process.env.DB_DATABASE || ''),
  },
  async (t) => {
    const pool = require('../../src/config/database');
    const client = await pool.connect();
    t.after(async () => {
      await client.query('ROLLBACK');
      client.release();
      await pool.end();
    });
    await client.query('BEGIN');
    const one = async (sql, args = []) => (await client.query(sql, args)).rows[0];
    const user = () =>
      one(
        `INSERT INTO users(full_name,email,password_hash,role,email_verified_at,owner_verification_status)
    VALUES('Report test',$1,'test','owner',now(),'approved') RETURNING id AS sub,role,email`,
        [randomUUID() + '@example.test'],
      );
    const owner = await user(),
      manager = await user();
    const tenant = await one(
      "INSERT INTO users(full_name,email,password_hash,role) VALUES('Test',$1,'test','tenant') RETURNING id AS sub,role",
      [randomUUID() + '@example.test'],
    );
    const property = await one(
      `INSERT INTO boarding_houses(owner_id,name,address_line,barangay,status,permit_verified_year)
    VALUES($1,'Reports','Test','Estancia','approved',extract(year from now())::int) RETURNING id`,
      [owner.sub],
    );
    const room = await one(
      "INSERT INTO rooms(boarding_house_id,room_number,capacity,monthly_rate) VALUES($1,'101',5,1000) RETURNING id",
      [property.id],
    );
    const book = (reference, status, slots) =>
      one(
        `INSERT INTO bookings(booking_reference,room_id,tenant_id,move_in_date,monthly_rate,number_of_occupants,status,created_at)
    VALUES($1,$2,$3,'2020-01-01',1000,$4,$5,'2020-01-31 16:01Z') RETURNING id`,
        [reference + randomUUID().slice(0, 12), room.id, tenant.sub, slots, status],
      );
    const active = await book('LS-', 'confirmed', 2);
    await one(
      `INSERT INTO leases(booking_id,tenant_id,owner_id,room_id,start_date,monthly_rate)
    VALUES($1,$2,$3,$4,'2020-01-01',1000)`,
      [active.id, tenant.sub, owner.sub, room.id],
    );
    await book('BK-', 'payment_review', 1);
    await book('BK-', 'confirmed', 1);
    await book('BK-', 'rejected', 1);
    await one(
      `INSERT INTO payments(booking_id,amount,payment_for,payment_method,payment_status,paid_at,gateway_livemode)
    VALUES($1,123.45,'other','cash','paid','2020-01-31 16:01Z',NULL),
      ($1,10,'other','cash','paid','2020-02-02',false),($1,5,'other','cash','pending',NULL,NULL)`,
      [active.id],
    );
    const q = { from: '2020-01', to: '2020-02' };
    const result = await report(client, owner, q);
    assert.equal(result.rooms[0].occupied, 2);
    assert.equal(result.rooms[0].reserved, 2);
    assert.equal(result.rooms[0].outstanding, 100000);
    assert.deepEqual(result.rooms[0].history, { '2020-01': 2, '2020-02': 2 });
    assert.deepEqual(result.bookings.map((r) => r.outcome).sort(), [
      'accepted',
      'declined',
      'payment',
    ]);
    assert.equal(result.payments.length, 1);
    assert.equal(result.payments[0].month, '2020-02');
    assert.equal(Number(result.payments[0].cents), 12345);
    // The February move-out day is exclusive. Keep January history and the
    // receipt, but release the slots and stop counting current rent.
    await one("UPDATE leases SET status='ended',end_date='2020-02-29' WHERE booking_id=$1", [
      active.id,
    ]);
    await one("UPDATE bookings SET status='completed' WHERE id=$1", [active.id]);
    const ended = await report(client, owner, { ...q, propertyId: String(property.id) });
    assert.equal(ended.rooms[0].occupied, 0);
    assert.equal(ended.rooms[0].reserved, 2);
    assert.equal(ended.rooms[0].outstanding, 0);
    assert.deepEqual(ended.rooms[0].history, { '2020-01': 2 });
    assert.deepEqual(ended.payments, result.payments);
    assert.equal((await report(client, manager, q)).rooms.length, 0);
    await assert.rejects(report(client, tenant, q), { status: 403 });
    await assert.rejects(report(client, manager, { ...q, propertyId: String(property.id) }), {
      status: 403,
    });
    const invite = await one(
      `INSERT INTO property_manager_invitations(property_id,owner_id,email,token_hash,permissions,accepted_at)
    VALUES($1,$2,$3,$4,'{rooms}',now()) RETURNING id`,
      [property.id, owner.sub, manager.email, randomUUID()],
    );
    const grant = await one(
      `INSERT INTO property_memberships(property_id,owner_id,manager_id,invitation_id,permissions)
    VALUES($1,$2,$3,$4,'{rooms}') RETURNING id`,
      [property.id, owner.sub, manager.sub, invite.id],
    );
    const delegated = { ...q, managedPropertyId: String(property.id) };
    await assert.rejects(report(client, manager, delegated), { status: 403 });
    await one("UPDATE property_memberships SET permissions='{rooms,full_management}' WHERE id=$1", [
      grant.id,
    ]);
    assert.deepEqual((await report(client, manager, delegated)).payments, result.payments);
    await one('UPDATE property_memberships SET revoked_at=now() WHERE id=$1', [grant.id]);
    await assert.rejects(report(client, manager, delegated), { status: 403 });
  },
);
