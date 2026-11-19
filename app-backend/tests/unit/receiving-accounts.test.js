const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validate, methods, groupKey } = require('../../src/features/payments/receiving-accounts');
const bank = { bankName:'Test Bank', bankAccountName:'Test Owner', bankAccountNumber:'0012 3456 7890', cashEnabled:false, preferredMethod:'bank_transfer' };
test('a bank-only setup preserves leading zeros and makes GCash optional', () => {
  const { value, error } = validate(bank);
  assert.equal(error,undefined);assert.equal(value.bank_account_number,'001234567890');
  assert.equal(value.gcash_number,null);assert.deepEqual(methods(value),['bank_transfer']);
});
test('partial accounts, card-like input and unavailable preferred methods are rejected', () => {
  for(const body of [{...bank,bankName:''},{...bank,bankAccountNumber:'invalid'},{...bank,preferredMethod:'gcash'},{cashEnabled:false},{accountName:'Owner',accountNumber:'12345'}])assert.ok(validate(body).error);
});
test('GCash normalization and explicit cash preference remain supported', () => {
  const {value}=validate({accountName:' Test Owner ',accountNumber:'+63 917 123-4567',preferredMethod:'cash'});
  assert.equal(value.gcash_number,'09171234567');assert.deepEqual(methods(value),['gcash','cash']);
});
test('monthly invoice grouping separates bank destinations without including account numbers in the key', () => {
 const a={owner_id:7,...validate(bank).value}, b={...a,bank_account_number:'009999999999'};
 assert.notEqual(groupKey(a),groupKey(b));assert.equal(groupKey(a),groupKey({...a}));assert.ok(!groupKey(a).includes(a.bank_account_number));
});
