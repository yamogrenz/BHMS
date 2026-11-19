const { test } = require('node:test');
const assert = require('node:assert/strict');
const { notifyLeaseEdit } = require('../../src/features/leases/lease-edit-notification');

const before = { id: 10, tenant_id: 2, monthly_rate: '1500.00', deposit_amount: '1500.00', deposit_months: 1, number_of_occupants: 1, end_day: null, rent_due_day: null, rent_due_timing: 'lease_start', notes: 'Agreed terms' };
const after = { ...before, end_date: null, rent_due_date: null, room_number: 'Room 101', boarding_house_name: 'Garden House' };
function setup(){const writes=[];return {writes,client:{query:async(...args)=>{writes.push(args);}}};}

test('unchanged terms and equivalent numeric representations do not notify',async()=>{
  const {client,writes}=setup();await notifyLeaseEdit(client,before,{...after,monthly_rate:1500,deposit_amount:1500,deposit_months:'1',number_of_occupants:'1',notes:' Agreed terms '});assert.equal(writes.length,0);
});
test('one durable notification identifies the changed terms and opens the correct tenant lease',async()=>{
  const {client,writes}=setup();await notifyLeaseEdit(client,before,{...after,monthly_rate:'1800.00',deposit_amount:1800,notes:'Sensitive private contract text'});
  assert.equal(writes.length,1);const [sql,values]=writes[0];assert.match(sql,/INSERT INTO account_notifications/);assert.equal(values[0],2);assert.match(values[1],/^lease-updated:10:/);assert.equal(values[2],10);assert.match(values[3],/Room 101 · Garden House/);assert.match(values[3],/monthly rent, required deposit, lease notes/);assert(!values[3].includes('Sensitive private contract text'));assert(!values[3].includes('Room Room'));assert.deepEqual(JSON.parse(values[4]),{type:'lease',recordId:10});
});
test('date, billing schedule, occupancy and deposit rule edits are included',async()=>{
  const {client,writes}=setup();await notifyLeaseEdit(client,before,{...after,end_date:'2030-12-01',rent_due_timing:'custom',rent_due_date:'2030-01-01',number_of_occupants:2,deposit_months:0});
  for(const label of ['deposit rule','end date','first due date','rent due schedule','occupant count'])assert(writes[0][1][3].includes(label));
});
test('separate edits including returns to previous terms get distinct event keys',async()=>{
  const {client,writes}=setup();await notifyLeaseEdit(client,before,{...after,notes:'New agreement'});await notifyLeaseEdit(client,{...before,notes:'New agreement'},after);await notifyLeaseEdit(client,before,{...after,notes:'New agreement'});assert.equal(new Set(writes.map(([,values])=>values[1])).size,3);
});
test('notification persistence failure propagates to the lease transaction',async()=>{
  await assert.rejects(notifyLeaseEdit({query:async()=>{throw Error('Database failed');}},before,{...after,notes:'Changed'}),/Database failed/);
});
