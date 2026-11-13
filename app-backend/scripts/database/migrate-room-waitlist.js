process.env.KALIRENT_DATABASE_ADMIN='1';
const fs = require('node:fs');
const path = require('node:path');
const { migrationsDirectory } = require('../../src/config/paths');
const db = require('../../src/config/database');
async function migrate() {
  try {
    await db.query(fs.readFileSync(path.join(migrationsDirectory,'room-availability-waitlist.sql'),'utf8'));
    console.log('Room availability waitlist added. Existing application records were preserved.');
  } catch {
    console.error('Room waitlist migration failed. Check database access and run it again.');
    process.exitCode=1;
  } finally { await db.end(); }
}
migrate();
