const {test}=require('node:test');
const assert=require('node:assert/strict');
const {groupedDetails}=require('../../src/features/payments/monthly-bills');

test('grouped payment details keep the canonical payment ID and public reference together',async()=>{
  const first={id:11,public_reference:'PAY-1234567890ABCDEF12345678',amount:'100.00',rent_month:'2026-11'};
  const second={id:12,public_reference:'PAY-ABCDEF1234567890ABCDEF12',amount:'200.00',rent_month:'2026-11'};
  const grouped=await groupedDetails({query:async()=>({rows:[first,second]})},{...second,receipt_group_id:'group'});
  assert.equal(grouped.id,first.id);
  assert.equal(grouped.public_reference,first.public_reference);
  assert.equal(grouped.amount,'300.00');
  assert.deepEqual(grouped.allocations.map(row=>row.public_reference),[first.public_reference,second.public_reference]);
});

test('an ungrouped payment retains its original public reference without another query',async()=>{
  const record={id:11,public_reference:'PAY-1234567890ABCDEF12345678'};
  assert.equal(await groupedDetails({query:()=>{throw new Error('Unexpected query');}},record),record);
});
