const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises'),
  path = require('node:path'),
  os = require('node:os');
const { seal } = require('../../src/shared/secret-box');
const { copyEncrypted, hash } = require('../../scripts/operations/backup');
const { verify } = require('../../scripts/operations/restore');
test('encrypted backup payloads verify and reject image or manifest tampering', async () => {
  const previous = process.env.BACKUP_ENCRYPTION_KEY;
  process.env.BACKUP_ENCRYPTION_KEY = '61'.repeat(32);
  const scratch = await fs.mkdtemp(path.join(os.tmpdir(), 'kalirent-encryption-test-'));
  try {
    const input = path.join(scratch, 'input'),
      archive = path.join(scratch, 'archive');
    await fs.mkdir(input);
    await fs.mkdir(path.join(archive, 'uploads'), { recursive: true });
    await fs.writeFile(path.join(input, 'photo.webp'), 'synthetic private image');
    const files = await copyEncrypted(input, path.join(archive, 'uploads')),
      dump = Buffer.from('synthetic database dump');
    await fs.writeFile(
      path.join(archive, 'database.dump.enc'),
      seal(dump, 'database.dump', 'BACKUP_ENCRYPTION_KEY'),
    );
    const manifest = {
      version: 2,
      database: { file: 'database.dump', size: dump.length, sha256: hash(dump) },
      files,
    };
    await fs.writeFile(
      path.join(archive, 'manifest.json'),
      JSON.stringify({
        version: 2,
        encrypted: seal(
          Buffer.from(JSON.stringify(manifest)),
          'backup-manifest',
          'BACKUP_ENCRYPTION_KEY',
        ),
      }),
    );
    assert.equal((await verify(archive)).files.length, 1);
    assert(
      !(await fs.readFile(path.join(archive, 'uploads', 'photo.webp.enc'), 'utf8')).includes(
        'synthetic private image',
      ),
    );
    await fs.writeFile(path.join(archive, 'uploads', 'photo.webp.enc'), 'tampered');
    await assert.rejects(verify(archive));
  } finally {
    // Only the explicitly created, resolved temporary test directory is removed.
    assert(
      path
        .resolve(scratch)
        .startsWith(path.join(path.resolve(os.tmpdir()), 'kalirent-encryption-test-')),
    );
    await fs.rm(scratch, { recursive: true, force: true });
    if (previous === undefined) delete process.env.BACKUP_ENCRYPTION_KEY;
    else process.env.BACKUP_ENCRYPTION_KEY = previous;
  }
});
