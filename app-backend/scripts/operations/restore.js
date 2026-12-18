const fs = require('node:fs/promises');
const path = require('node:path');
const { hash, pgTool, copyFiles } = require('./backup');
const { open } = require('../../src/shared/secret-box');
function inside(root, name) {
  const result = path.resolve(root, name);
  if (!result.startsWith(root + path.sep)) throw new Error('Invalid backup path.');
  return result;
}
async function verify(source) {
  source = path.resolve(source);
  try {
    await fs.access(path.join(source, 'INCOMPLETE'));
    throw new Error('The backup is incomplete.');
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  const envelope = JSON.parse(await fs.readFile(path.join(source, 'manifest.json'), 'utf8'));
  const encrypted = envelope.version === 2;
  const manifest = encrypted
    ? JSON.parse(open(envelope.encrypted, 'backup-manifest', 'BACKUP_ENCRYPTION_KEY').toString())
    : envelope;
  if (
    ![1, 2].includes(manifest.version) ||
    !Array.isArray(manifest.files) ||
    manifest.database?.file !== 'database.dump'
  )
    throw new Error('Invalid backup manifest.');
  for (const record of [
    { ...manifest.database, path: 'database.dump' },
    ...manifest.files.map((record) => ({ ...record, path: 'uploads/' + record.path })),
  ]) {
    const filename = inside(source, record.path + (encrypted ? '.enc' : '')),
      real = await fs.realpath(filename),
      root = await fs.realpath(source);
    if (!real.startsWith(root + path.sep)) throw new Error('Backup file escapes the archive.');
    const stored = await fs.readFile(filename);
    const data = encrypted ? open(stored.toString(), record.path, 'BACKUP_ENCRYPTION_KEY') : stored;
    if (hash(data) !== record.sha256 || data.length !== record.size)
      throw new Error('Backup verification failed: ' + record.path);
  }
  return manifest;
}
async function restore() {
  const args = process.argv.slice(2),
    arg = (name) => args[args.indexOf(name) + 1];
  if (!args.includes('--source')) throw new Error('Specify --source <backup folder>.');
  const source = path.resolve(arg('--source')),
    manifest = await verify(source);
  if (args.includes('--verify-only')) {
    console.log('Verified backup and ' + manifest.files.length + ' uploaded files.');
    return;
  }
  const target = arg('--target-db'),
    uploadTarget = args.includes('--upload-dir') ? path.resolve(arg('--upload-dir')) : null;
  if (manifest.version === 1 && !args.includes('--allow-legacy-unencrypted'))
    throw new Error(
      'Legacy unencrypted backups require --allow-legacy-unencrypted. Keep the source storage private.',
    );
  if (
    !args.includes('--confirm-restore') ||
    !args.includes('--target-db') ||
    !uploadTarget ||
    !/^[a-zA-Z0-9_]+$/.test(target) ||
    target === process.env.DB_DATABASE
  )
    throw new Error(
      'Restore into a separate, pre-created database using --target-db, --upload-dir and --confirm-restore. The active application database is protected.',
    );
  if (uploadTarget === source || uploadTarget.startsWith(source + path.sep))
    throw new Error('Use a separate upload restore folder.');
  if (
    (
      await fs
        .readdir(uploadTarget)
        .catch((error) => (error.code === 'ENOENT' ? [] : Promise.reject(error)))
    ).length
  )
    throw new Error('The upload restore folder must be empty.');
  let dump = path.join(source, 'database.dump'),
    temporary;
  try {
    if (manifest.version === 2) {
      temporary = await fs.mkdtemp(path.join(require('node:os').tmpdir(), 'kalirent-restore-'));
      await fs.chmod(temporary, 0o700);
      dump = path.join(temporary, 'database.dump');
      await fs.writeFile(
        dump,
        open(
          await fs.readFile(path.join(source, 'database.dump.enc'), 'utf8'),
          'database.dump',
          'BACKUP_ENCRYPTION_KEY',
        ),
        { mode: 0o600 },
      );
    }
    await pgTool('pg_restore', [
      '--single-transaction',
      '--clean',
      '--if-exists',
      '--no-owner',
      '--no-privileges',
      '--dbname',
      target,
      dump,
    ]);
    await fs.mkdir(uploadTarget, { recursive: true });
    if (manifest.version === 2) {
      for (const file of manifest.files) {
        const targetFile = inside(uploadTarget, file.path);
        await fs.mkdir(path.dirname(targetFile), { recursive: true, mode: 0o700 });
        await fs.writeFile(
          targetFile,
          open(
            await fs.readFile(inside(source, 'uploads/' + file.path + '.enc'), 'utf8'),
            'uploads/' + file.path,
            'BACKUP_ENCRYPTION_KEY',
          ),
          { flag: 'wx', mode: 0o600 },
        );
      }
    } else await copyFiles(path.join(source, 'uploads'), uploadTarget);
  } finally {
    if (temporary) {
      await fs.unlink(path.join(temporary, 'database.dump')).catch(() => {});
      await fs.rmdir(temporary).catch(() => {});
    }
  }
  console.log(
    'Restore completed in the separate database and upload directory. Verify before switching application configuration.',
  );
}
if (require.main === module)
  restore().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
module.exports = { inside, verify };
