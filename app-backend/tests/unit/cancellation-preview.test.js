const {test}=require('node:test');
const assert=require('node:assert/strict');
const {preview,validate}=require('../../src/features/bookings/cancellation-preview');
const booking={id:1,room_id:1,owner_id:7,status:'awaiting_payment',reservation_state:'unpaid',booking_reference:'BK-CANCEL',move_in_date:'2099-12-01',reservation_refund_policy:'non_refundable',property_status:'approved',permit_current:true};
function db(payments=[],linked=false,roomStatus='available'){return {query:async sql=>sql.includes('SELECT * FROM payments')?{rows:payments}:sql.includes('SELECT r.room_number')?{rows:[{room_number:'101',status:roomStatus,property_name:'Test house'}]}:{rowCount:linked?1:0}};}
const tenant={sub:1,role:'tenant'},owner={sub:7,role:'owner'};
test('unpaid cancellation needs no owner approval and never promises a refund',async()=>{
 const {quote}=await preview(db(),booking,tenant);assert.equal(quote.allowed,true);assert.equal(quote.paid_cents,0);assert.equal(quote.refund_cents,0);assert.equal(quote.payment_status,'unpaid');assert.match(quote.consequence,/no owner approval/);assert.match(quote.consequence,/already transferred/);validate(quote,quote.quote_token);
});
test('proof under review is never counted as verified funds',async()=>{
 const {quote}=await preview(db([{id:4,amount:500,payment_for:'reservation',payment_status:'pending'}]),{...booking,status:'payment_review'},tenant);assert.equal(quote.paid_cents,0);assert.equal(quote.refund_cents,0);assert.equal(quote.has_pending_payment,true);assert.match(quote.consequence,/stays under review/);
});
test('refund and retained amounts follow the saved monthly policy and actor',async()=>{
 const database=db([{id:4,amount:500,payment_for:'reservation',payment_status:'paid'}]);
 const nonref=(await preview(database,{...booking,status:'confirmed'},tenant)).quote;assert.equal(nonref.refund_cents,0);assert.equal(nonref.retained_cents,50000);
 const refundable=(await preview(database,{...booking,status:'confirmed',reservation_refund_policy:'refundable'},tenant)).quote;assert.equal(refundable.refund_cents,50000);
 const manager=(await preview(database,{...booking,status:'confirmed'},owner)).quote;assert.equal(manager.refund_cents,50000);
});
test('transient cancellation retains only its deposit; balance is refunded and unavailable rooms require all funds back',async()=>{
 const payments=[{id:4,amount:500,payment_for:'reservation',payment_status:'paid'},{id:5,amount:1000,payment_for:'transient_balance',payment_status:'paid'}];
 const b={...booking,status:'confirmed',stay_type:'transient'};
 const quote=(await preview(db(payments),b,tenant)).quote;assert.equal(quote.retained_cents,50000);assert.equal(quote.refund_cents,100000);
 const unavailable=(await preview(db(payments,false,'maintenance'),b,tenant)).quote;assert.equal(unavailable.retained_cents,0);assert.equal(unavailable.refund_cents,150000);
});
test('started stays and unresolved monthly rent prevent cancellation',async()=>{
 for(const b of [{...booking,status:'checked_in',stay_type:'transient'},{...booking,status:'confirmed',move_in_date:'2000-01-01'}]){const q=(await preview(db(),b,tenant)).quote;assert.equal(q.allowed,false);assert.throws(()=>validate(q,q.quote_token),/stay has started/);}
 const q=(await preview(db([],true),booking,tenant)).quote;assert.equal(q.allowed,false);assert.match(q.blocked_reason,/rent or deposit/);
});
test('payment or policy changes invalidate the reviewed cancellation quote',async()=>{
 const old=(await preview(db(),booking,tenant)).quote;
 const changed=(await preview(db([{id:9,amount:500,payment_for:'reservation',payment_status:'paid'}]),booking,tenant)).quote;
 assert.notEqual(old.quote_token,changed.quote_token);assert.throws(()=>validate(changed,old.quote_token),{status:409});
});
