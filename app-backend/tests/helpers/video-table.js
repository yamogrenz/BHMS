const fs = require('node:fs'),
  path = require('node:path');
module.exports = async (client) => {
  // Existing route suites exercise only one messaging domain; FK stubs stay temporary.
  const chat = (await client.query("SELECT to_regclass('pg_temp.chat_messages') AS name")).rows[0]
    .name;
  const support = (await client.query("SELECT to_regclass('pg_temp.support_messages') AS name"))
    .rows[0].name;
  if (!chat) await client.query('CREATE TEMP TABLE chat_messages(id BIGINT PRIMARY KEY)');
  if (!support) await client.query('CREATE TEMP TABLE support_messages(id BIGINT PRIMARY KEY)');
  const sql = fs
    .readFileSync(
      path.join(__dirname, '../../database/migrations/20261112-message-videos.sql'),
      'utf8',
    )
    .replace(
      'CREATE TABLE IF NOT EXISTS message_video_uploads',
      'CREATE TEMP TABLE IF NOT EXISTS message_video_uploads',
    );
  await client.query(sql);
  await client.query(sql);
};
