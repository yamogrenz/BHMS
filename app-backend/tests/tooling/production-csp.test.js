const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ui = path.resolve(__dirname, '../../../app-ui');

test('production stylesheet loading works with the strict script policy', () => {
  const html = fs.readFileSync(path.join(ui, 'src/index.html'), 'utf8');
  assert.match(html, /script-src 'self'/);
  const config = JSON.parse(fs.readFileSync(path.join(ui, 'angular.json'), 'utf8'));
  assert.equal(
    config.projects['app-ui'].architect.build.configurations.production.optimization.styles.inlineCritical,
    false,
    'Critical CSS optimization adds an inline onload handler blocked by script-src self',
  );
  const built = path.join(ui, 'dist/app-ui/browser/index.html');
  if (fs.existsSync(built)) {
    const output = fs.readFileSync(built, 'utf8');
    assert.doesNotMatch(output, /<link\b[^>]*\bonload\s*=/i);
    assert.match(output, /<link\b[^>]*rel="stylesheet"[^>]*>/i);
    assert.doesNotMatch(output, /<link\b[^>]*media="print"/i);
  }
});
