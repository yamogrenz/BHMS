// Run once on a local installation. Keep keys byte-for-byte equivalent and
// verify the new files before removing any maintenance values from .env.
const fs = require('node:fs');
const path = require('node:path');
const dotenv = require('dotenv');
const { envFile } = require('../../src/config/paths');
const { location, fields } = require('./job-secrets');

function splitLocalSecrets() {
  const original = fs.readFileSync(envFile, 'utf8');
  const current = dotenv.parse(original);
  if (process.env.NODE_ENV === 'production' || current.NODE_ENV === 'production' ||
      !['localhost','127.0.0.1','::1'].includes(current.DB_HOST)) throw Error('Local setup only.');
  for (const [job, names] of Object.entries(fields)) {
    if (!names.some(name => Object.hasOwn(current, name))) continue;
    const target = location(job);
    fs.mkdirSync(path.dirname(target), {recursive:true, mode:0o700});
    if (!fs.existsSync(target)) {
      if (names.some(name => !current[name])) throw Error('Incomplete job configuration.');
      const lines = original.split(/\r?\n/).filter(line => names.some(name =>
        new RegExp('^\\s*(?:export\\s+)?' + name + '\\s*=').test(line)));
      fs.writeFileSync(target, lines.join('\n') + '\n', {mode:0o600, flag:'wx'});
    }
    const saved = dotenv.parse(fs.readFileSync(target));
    if (names.some(name => !saved[name] || saved[name] !== current[name]))
      throw Error('Existing job configuration differs. Original configuration retained.');
  }
  const keys = Object.values(fields).flat();
  const updated = original.replace(new RegExp('^[ \\t]*(?:export[ \\t]+)?(?:' + keys.join('|') + ')[ \\t]*=.*(?:\\r?\\n|$)', 'gm'), '');
  if (updated === original) return;
  const next = dotenv.parse(updated);
  if (keys.some(k => k in next) || Object.keys(current).some(k => !keys.includes(k) && next[k] !== current[k]))
    throw Error('Refusing an unexpected environment change.');
  fs.writeFileSync(envFile + '.split-tmp', updated, {mode:0o600, flag:'wx'});
  if (fs.readFileSync(envFile, 'utf8') !== original) throw Error('Configuration changed during split.');
  fs.renameSync(envFile + '.split-tmp', envFile);
}
if (require.main === module) splitLocalSecrets();
module.exports = { splitLocalSecrets };
