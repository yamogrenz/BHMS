const assert = require('node:assert/strict');
const {test} = require('node:test');
const {validDepositMonths,depositAmount} = require('../../src/features/rooms/deposit-rules');
test('deposit rules calculate None, one and two months in exact centavos',()=>{
  assert.equal(depositAmount(2000,0),0);
  assert.equal(depositAmount(2000,1),2000);
  assert.equal(depositAmount(2000,2),4000);
  assert.equal(depositAmount('1234.57','2'),2469.14);
});
test('invalid months, rent precision and numeric overflow cannot create requirements',()=>{
  for(const months of [null,true,[],{},-1,3,1.5,'','1 month']){
    assert.equal(validDepositMonths(months),false);
    assert(Number.isNaN(depositAmount(2000,months)));
  }
  for(const rate of [-1,'abc',null,'1.001','9999999999.99'])
    assert(Number.isNaN(depositAmount(rate,2)));
});
