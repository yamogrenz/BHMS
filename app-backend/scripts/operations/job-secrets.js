// Only maintenance commands load these files. Hosted jobs inject their own secrets.
const fs = require('node:fs');
const path = require('node:path');
const { backendRoot } = require('../../src/config/paths');
const fields = {
  migration: ['MIGRATION_DB_USER', 'MIGRATION_DB_PASSWORD'],
  backup: ['BACKUP_ENCRYPTION_KEY'],
};
function location(job) {
  if (!Object.hasOwn(fields, job)) throw new Error('Unknown maintenance job');
  return path.join(backendRoot, '.private', job + '.env');
}
function load(job) {
  if (process.env.NODE_ENV === 'production') return;
  const file = location(job);
  if (!fs.existsSync(file)) return;
  const values = require('dotenv').parse(fs.readFileSync(file));
  for (const field of fields[job]) process.env[field] ??= values[field] || '';
}
module.exports = { fields, location, load };
