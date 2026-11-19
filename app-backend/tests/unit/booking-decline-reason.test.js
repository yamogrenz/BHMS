const {test}=require('node:test');
const assert=require('node:assert/strict');
const single=require('../../src/features/bookings/booking-review');
const bulk=require('../../src/features/bookings/owner-record-actions');
for(const declineReason of [undefined,null,4,true,'','bad','    ','x'.repeat(501)]) {
  for(const mode of ['single','bulk'])test(`${mode} decline refuses invalid reasons before touching inventory: ${String(declineReason).slice(0,20)}`,async()=>{
    const db={connect(){throw Error('Invalid decline must not connect');}};
    const req={params:{id:'1'},user:{sub:7,role:'owner'},body:{status:'rejected',declineReason,confirmAction:true,bookings:[{id:1,expectedStatus:'pending'}]}};
    const res={status(code){this.code=code;return this;},json(body){this.body=body;return this;}};
    await (mode==='single'?single(db):bulk(db,'review'))(req,res);
    assert.equal(res.code,400);assert.match(res.body.message,/5–500/);
  });
}
