const fs = require('node:fs');
const path = require('node:path');
const db = require('./db');
async function migrate() {
  try {
    await db.query(fs.readFileSync(path.join(__dirname,'migrations/room-availability-waitlist.sql'),'utf8'));
    console.log('Room availability waitlist added. Existing application records were preserved.');
  } catch {
    console.error('Room waitlist migration failed. Check database access and run it again.');
    process.exitCode=1;
  } finally { await db.end(); }
}
migrate();
