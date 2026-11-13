const fs = require('node:fs/promises');
const path = require('node:path');
const db = require('../../src/config/database');
const { directory, cleanPending } = require('../../src/features/messages/message-videos');
async function cleanup() {
  await cleanPending(db);
  const tracked = new Set(
    (await db.query('SELECT storage_key FROM message_video_uploads')).rows.map(
      (row) => row.storage_key,
    ),
  );
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw error;
  }
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isFile() || !/^[a-f\d-]{36}\.upload$/i.test(entry.name) || tracked.has(entry.name))
      continue;
    const file = path.join(directory, entry.name),
      stat = await fs.stat(file);
    // Allow active uploads and failed processes a full day before removing orphan files.
    if (Date.now() - stat.mtimeMs < 86400000) continue;
    await fs.unlink(file);
    removed++;
  }
  console.log(`Private video cleanup complete. Removed ${removed} orphan files.`);
}
cleanup()
  .catch((error) => {
    console.error('Video cleanup failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => db.end());
