const fs = require('node:fs');
const path = require('node:path');
// Payment suites deliberately create small, isolated schemas rather than the full application.
module.exports = async function receivingFixture(query) {
  await query(`ALTER TABLE bookings ADD COLUMN IF NOT EXISTS reservation_account_name text,
    ADD COLUMN IF NOT EXISTS reservation_account_number text, ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz;`);
  await query(fs.readFileSync(path.join(__dirname, '../../database/migrations/20261117-receiving-accounts.sql'), 'utf8'));
};
