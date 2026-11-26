const path = require('node:path');
const fs = require('node:fs/promises');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { uploadsDirectory } = require('../../config/paths');
const execute = promisify(execFile);
const directory = path.join(uploadsDirectory, 'private-message-videos');
const maxVideoBytes = 20 * 1024 * 1024;
const uuid = (value) =>
  typeof value === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const field = (scope) => (scope === 'chat' ? 'chat_message_id' : 'support_message_id');
const metadata = (row) => ({
  id: row.id,
  name: row.original_name,
  mimeType: row.mime_type,
  sizeBytes: row.size_bytes,
  duration: row.duration_seconds,
});

async function inspectVideo(filename, claimedType) {
  const handle = await fs.open(filename, 'r');
  const header = Buffer.alloc(4096);
  let bytesRead;
  try {
    ({ bytesRead } = await handle.read(header, 0, header.length, 0));
  } finally {
    await handle.close();
  }
  const mp4 = header.toString('ascii', 4, 8) === 'ftyp';
  const webm =
    header.subarray(0, 4).equals(Buffer.from('1a45dfa3', 'hex')) &&
    header.subarray(0, bytesRead).includes(Buffer.from('webm'));
  if ((claimedType === 'video/mp4' && !mp4) || (claimedType === 'video/webm' && !webm))
    throw fail('Choose a valid MP4 or WebM video.');
  let info;
  try {
    const { stdout } = await execute(
      process.env.FFPROBE_PATH || 'ffprobe',
      [
        '-v',
        'error',
        '-protocol_whitelist',
        'file',
        '-show_entries',
        'format=format_name,duration:stream=codec_type,codec_name,duration,width,height',
        '-of',
        'json',
        filename,
      ],
      { timeout: 15000, maxBuffer: 1024 * 1024, windowsHide: true },
    );
    info = JSON.parse(stdout);
  } catch (error) {
    if (error.code === 'ENOENT')
      throw fail('Video uploads are temporarily unavailable. Please try again later.', 503);
    throw fail('This video could not be read. Choose a valid MP4 or WebM video.');
  }
  const stream = info.streams?.find((s) => s.codec_type === 'video');
  const formats = String(info.format?.format_name || '').split(',');
  const type = formats.includes('mp4')
    ? 'video/mp4'
    : formats.includes('webm')
      ? 'video/webm'
      : null;
  const durations = [info.format?.duration, ...(info.streams || []).map((s) => s.duration)]
    .map(Number)
    .filter(Number.isFinite);
  const duration = Math.max(...durations);
  if (
    !stream ||
    !type ||
    type !== claimedType ||
    !(duration > 0) ||
    !(stream.width > 0) ||
    !(stream.height > 0) ||
    stream.width > 4096 ||
    stream.height > 4096 ||
    !['h264', 'vp8', 'vp9', 'av1'].includes(stream.codec_name) ||
    info.streams.some((s) => !['video', 'audio'].includes(s.codec_type))
  )
    throw fail('Choose a playable MP4 (H.264) or WebM video, up to 4K.');
  if (duration > 30) throw fail('Videos must be 30 seconds or shorter.');
  return { mimeType: type, duration };
}

async function attachVideo(client, videoId, userId, scope, messageId, inserted) {
  if (videoId != null && !uuid(videoId)) throw fail('Choose one valid video attachment.');
  const column = field(scope);
  if (!inserted) {
    const old = (
      await client.query(`SELECT id FROM message_video_uploads WHERE ${column}=$1`, [messageId])
    ).rows[0];
    if ((old?.id || null) !== (videoId || null))
      throw fail('This message identifier was already used with different attachments.', 409);
    return;
  }
  if (!videoId) return;
  const row = (
    await client.query('SELECT * FROM message_video_uploads WHERE id=$1 FOR UPDATE', [videoId])
  ).rows[0];
  if (
    !row ||
    Number(row.owner_id) !== Number(userId) ||
    row.scope !== scope ||
    row.chat_message_id ||
    row.support_message_id ||
    Date.now() - new Date(row.created_at).getTime() > 86400000
  )
    throw fail('This video is unavailable. Please upload it again.');
  await client.query(`UPDATE message_video_uploads SET ${column}=$2 WHERE id=$1`, [
    videoId,
    messageId,
  ]);
}
async function withVideos(client, messages, scope) {
  if (!messages.length) return messages;
  const available = messages.filter(message => !message.unsent_at);
  if (!available.length) return messages.map(message => ({ ...message, video: null }));
  const column = field(scope);
  const rows = (
    await client.query(`SELECT * FROM message_video_uploads WHERE ${column}=ANY($1::bigint[])`, [
      available.map((m) => m.id),
    ])
  ).rows;
  const videos = new Map(rows.map((row) => [String(row[column]), metadata(row)]));
  return messages.map((message) => ({ ...message, video: videos.get(String(message.id)) || null }));
}
async function cleanPending(db) {
  const rows = (
    await db.query(
      "DELETE FROM message_video_uploads WHERE chat_message_id IS NULL AND support_message_id IS NULL AND created_at < NOW()-INTERVAL '24 hours' RETURNING storage_key",
    )
  ).rows;
  await Promise.all(
    rows.map((row) =>
      fs.unlink(path.join(directory, path.basename(row.storage_key))).catch(() => {}),
    ),
  );
}
module.exports = {
  directory,
  maxVideoBytes,
  uuid,
  fail,
  metadata,
  inspectVideo,
  attachVideo,
  withVideos,
  cleanPending,
};
