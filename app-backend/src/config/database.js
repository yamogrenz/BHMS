const { Pool } = require('pg');
require('./environment');
if (process.env.KALIRENT_DATABASE_ADMIN === '1')
  require('../../scripts/operations/job-secrets').load('migration');

// Create a new pool instance using environment variables
const pool = new Pool({
  user:
    process.env.KALIRENT_DATABASE_ADMIN === '1'
      ? process.env.MIGRATION_DB_USER || process.env.DB_USER
      : process.env.DB_USER,
  host: process.env.DB_HOST,
  database: process.env.DB_DATABASE,
  password:
    process.env.KALIRENT_DATABASE_ADMIN === '1'
      ? process.env.MIGRATION_DB_PASSWORD || process.env.DB_PASSWORD
      : process.env.DB_PASSWORD,
  port: process.env.DB_PORT,
  ssl:
    process.env.DB_SSL === 'true'
      ? {
          rejectUnauthorized: true,
          ...(process.env.DB_SSL_CA_FILE
            ? { ca: require('node:fs').readFileSync(process.env.DB_SSL_CA_FILE, 'utf8') }
            : {}),
        }
      : undefined,
});

// Test the connection setup
pool.query('SELECT NOW()', (err, res) => {
  if (err) {
    console.error('❌ Database connection error:', err.stack);
  } else {
    console.log('✅ PostgreSQL connected successfully at:', res.rows[0].now);
  }
});

module.exports = pool;
