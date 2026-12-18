const { readFileSync } = require('node:fs');
const { join } = require('node:path');

module.exports = async function addMessageRevisions(client, ...tables) {
  for (const table of tables) {
    if (table === 'chat_messages' || table === 'property_team_messages')
      await client.query('ALTER TABLE ' + table + ' ADD COLUMN IF NOT EXISTS record_context JSONB');
  }
  for (const file of ['20261126-message-revisions.sql', '20261126-z-message-interactions.sql']) {
    const migration = readFileSync(join(__dirname, '../../database/migrations', file), 'utf8').replace(/\r\n/g, '\n');
    for (const table of tables) {
      const statement = migration.split(';').map(sql => sql.trim()).find(sql => sql.startsWith('ALTER TABLE ' + table + '\n'));
      if (!statement) throw new Error('Missing message columns for ' + table);
      await client.query(statement);
    }
  }
};
