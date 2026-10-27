const assert = require('node:assert/strict');
const { test } = require('node:test');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const paths = require('../../src/config/paths');
const root = path.resolve(__dirname, '../..');

function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const filename = path.join(directory, entry.name);
    return entry.isDirectory() ? files(filename) : [filename];
  });
}

test('backend source, scripts and tests parse and resolve all literal local imports', () => {
  const source = ['src', 'scripts', 'tests'].flatMap((name) => files(path.join(root, name)));
  for (const filename of source.filter((name) => /\.(js|cjs)$/.test(name))) {
    const text = fs.readFileSync(filename, 'utf8');
    new vm.Script(text, { filename });
    const localRequire = createRequire(filename);
    for (const match of text.matchAll(/require(?:\.resolve)?\(\s*(['"])(\.[^'"]+)\1/g)) {
      assert.ok(fs.existsSync(localRequire.resolve(match[2])), `${filename}: ${match[2]}`);
    }
  }
});

test('persistent storage paths retain the existing backend root and SQL paths exist', () => {
  assert.equal(paths.backendRoot, root);
  assert.equal(paths.envFile, path.join(root, '.env'));
  assert.equal(paths.uploadsDirectory, path.join(root, 'uploads'));
  assert.equal(paths.paymentCredentialKey, path.join(root, '.private', 'payment-credentials.key'));
  assert.equal(paths.schemaFile, path.join(root, 'database', 'schema.sql'));
  assert.ok(fs.existsSync(paths.schemaFile));
  assert.ok(fs.statSync(paths.migrationsDirectory).isDirectory());
});

test('environment loading uses the root .env without overriding deployed values', () => {
  let configuration;
  vm.runInNewContext(fs.readFileSync(path.join(root, 'src/config/environment.js'), 'utf8'), {
    require(specifier) {
      if (specifier === './paths') return paths;
      if (specifier === 'dotenv')
        return {
          config(options) {
            configuration = options;
          },
        };
      throw new Error(`Unexpected dependency: ${specifier}`);
    },
  });
  assert.equal(configuration.path, path.join(root, '.env'));
  assert.equal(configuration.override, undefined);
});

test('npm entry points and maintenance commands point to existing files', () => {
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.ok(fs.existsSync(path.join(root, manifest.main)));
  for (const name of [
    'start',
    'db:setup',
    'db:migrate-payments',
    'db:migrate-notifications',
    'db:migrate-waitlist',
    'db:seed-admin',
    'waitlist:retry',
    'test:browser',
  ]) {
    const match = manifest.scripts[name].match(/^node (\S+)$/);
    assert.ok(match, name);
    assert.ok(fs.existsSync(path.join(root, match[1])), name);
  }
  assert.equal(manifest.scripts.test, 'node --test tests/unit/*.test.js');
  assert.equal(manifest.scripts['test:integration'], 'node --test tests/integration/*.test.js');
});
