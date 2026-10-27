const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const postcss = require('../../../app-ui/node_modules/postcss');

const source = path.resolve(__dirname, '../../../app-ui/src');
const entry = path.join(source, 'styles.css');
const parse = file => postcss.parse(fs.readFileSync(file, 'utf8'), {from:file});
const localImport = node => node.type === 'atrule' && node.name === 'import' && node.params.match(/^(['"])([^'"]+)\1$/);

function styles(file = entry, active = new Set(), files = []) {
  assert.ok(file.startsWith(source + path.sep), 'Styles must remain inside the frontend source tree');
  assert.ok(!active.has(file), 'Circular stylesheet import: ' + file);
  active.add(file); files.push(file);
  const rules = [];
  const canonical = node => {
    const result = {};
    for (const key of ['type','name','params','selector','prop','value','important']) {
      if (node[key] !== undefined) result[key] = node[key];
    }
    if (node.nodes) result.nodes = node.nodes.filter(child => child.type !== 'comment').map(canonical);
    return result;
  };
  for (const node of parse(file).nodes) {
    if (node.type === 'comment') continue;
    const imported = localImport(node);
    if (imported) rules.push(...styles(path.resolve(path.dirname(file), imported[2]), active, files).rules);
    else rules.push(canonical(node));
  }
  active.delete(file);
  return {rules, files};
}

if (process.argv.includes('--fingerprint')) {
  const {rules,files} = styles();
  const duplicateDeclarations = [];
  for (const file of files) parse(file).walkRules(rule => {
    let previous;
    for (const node of rule.nodes) {
      if (node.type === 'comment') continue;
      if (node.type === 'decl' && previous?.type === 'decl' && node.prop === previous.prop && node.value === previous.value && !!node.important === !!previous.important) duplicateDeclarations.push({file:path.relative(source,file),selector:rule.selector,property:node.prop});
      previous = node;
    }
  });
  process.stdout.write(JSON.stringify({files:files.length,rules:rules.length,fingerprint:crypto.createHash('sha256').update(JSON.stringify(rules)).digest('hex'),duplicateDeclarations}));
} else {
  test('the global style entry contains only ordered imports and comments', () => {
    const nodes = parse(entry).nodes.filter(node => node.type !== 'comment');
    assert.ok(nodes.length > 0);
    assert.ok(nodes.every(localImport), 'Keep CSS rules in their owning files, not in the global import entry');
  });

  test('global styles resolve without missing files, duplicate imports or import cycles', () => {
    const {files,rules} = styles();
    assert.ok(rules.length > 0);
    assert.equal(new Set(files).size, files.length, 'Import each global stylesheet once');
  });

  test('only the global stylesheet entry remains directly under src', () => {
    assert.deepEqual(fs.readdirSync(source).filter(file => file.endsWith('.css')), ['styles.css']);
  });
}
