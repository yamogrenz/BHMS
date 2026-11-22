const {test}=require('node:test'),assert=require('node:assert/strict');
const {recordLeaseChange}=require('../../src/features/leases/lease-change-audit');
test('lease change audit captures selected before/after values but never notes text',async()=>{
 const queries=[],client={query:async(...args)=>queries.push(args)};
 const before={public_reference:'LSE-TEST',monthly_rate:1500,deposit_amount:0,number_of_occupants:1,end_day:null,rent_due_timing:'lease_start',rent_due_day:null,status:'active',notes:'SECRET BEFORE'};
 await recordLeaseChange(client,before,{...before,end_date:null,rent_due_date:null,monthly_rate:1700,notes:'SECRET AFTER'},3);
 assert.equal(queries.length,1);const detail=JSON.parse(queries[0][1][3]);assert.deepEqual(detail['Monthly rent (PHP)'],{from:1500,to:1700});assert.deepEqual(detail['Lease notes'],{changed:true});assert(!queries[0][1][3].includes('SECRET'));
 queries.length=0;await recordLeaseChange(client,before,{...before,end_date:null,rent_due_date:null},3);assert.equal(queries.length,0);
 await recordLeaseChange(client,before,{status:'ended',end_date:'2026-11-22'},3,'lease_ended');assert.deepEqual(Object.keys(JSON.parse(queries[0][1][3])),['End date','Status']);
});
