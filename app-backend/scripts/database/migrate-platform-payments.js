process.env.KALIRENT_DATABASE_ADMIN='1';
const fs = require('node:fs');
const path = require('node:path');
const { migrationsDirectory } = require('../../src/config/paths');
const db = require('../../src/config/database');

async function migrate() {
  try {
    await db.query(
      fs.readFileSync(path.join(migrationsDirectory, 'platform-linked-payments.sql'), 'utf8'),
    );
    console.log(
      'Linked-owner payment tables are ready. Existing payment recipients were preserved.',
    );
  } catch (error) {
    console.error('Linked-owner payment migration failed:', error.message);
    process.exitCode = 1;
  } finally {
    await db.end();
  }
}
migrate();
