const { test } = require('node:test');
const assert = require('node:assert/strict');
const { permitDetails } = require('../../src/features/properties/mayors-permit');
const valid = { issuedDate:'2026-01-05',expiryDate:'2026-12-31',permitNumber:' BP-2026-123 ',plateNumber:'0042',permitYear:'2026',classification:' NEW ' };
test('normalizes metadata without removing leading zeros from permit identifiers', () => {
  assert.deepEqual(permitDetails(valid), {...valid,permitNumber:'BP-2026-123',permitYear:2026,classification:'NEW'});
});
for (const [name, value] of [
  ['missing metadata', null], ['missing field', {...valid,plateNumber:''}],
  ['impossible date', {...valid,issuedDate:'2026-02-30'}],
  ['inverted dates', {...valid,expiryDate:'2025-12-31'}],
  ['invalid year', {...valid,permitYear:'2e3'}],
  ['oversized identifier', {...valid,permitNumber:'x'.repeat(101)}],
  ['object instead of text', {...valid,classification:{}}],
]) test('rejects '+name,()=>assert.throws(()=>permitDetails(value),e=>e.status===400));
