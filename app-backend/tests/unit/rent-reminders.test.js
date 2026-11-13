const assert = require('node:assert/strict');
const { test,before,after } = require('node:test');
const express = require('express');
const jwt = require('jsonwebtoken');
const { buildReminders,manilaToday } = require('../../src/features/payments/rent-reminders');
const base = { lease_id:1,booking_id:11,booking_reference:'BK-11',room_number:'101',boarding_house_name:'Cozy House',monthly_rate:'1500.00',start_date:'2026-08-20',end_date:null,rent_payments:[] };
const payment = { id:22,rent_month:'2026-10',payment_status:'paid',amount:1500,payment_provider:'paymongo',gateway_livemode:true };

test('owner-selected start and end schedules drive reminders across months and years', () => {
  const start={...base,rent_due_timing:'month_start'};
  assert.equal(buildReminders([start],'2026-10-25')[0].due_date,'2026-11-01');
  assert.equal(buildReminders([start],'2026-12-31')[0].due_date,'2027-01-01');
  const end={...base,start_date:'2023-01-14',rent_due_timing:'month_end'};
  assert.equal(buildReminders([end],'2026-02-21')[0].due_date,'2026-02-28');
  assert.equal(buildReminders([end],'2024-02-22')[0].due_date,'2024-02-29');
  assert.equal(buildReminders([end],'2026-04-23')[0].due_date,'2026-04-30');
  assert.equal(buildReminders([{...start,start_date:'2026-10-14'}],'2026-10-01').length,0);
  assert.equal(buildReminders([{...start,end_date:'2026-11-01'}],'2026-10-25').length,0);
});

test('reminds seven days before due date and not eight days before', () => {
  const result = buildReminders([base],'2026-10-13'); assert.equal(result.length,1); assert.equal(result[0].due_date,'2026-10-20'); assert.equal(result[0].days_until_due,7); assert.equal(result[0].rent_month,'2026-10'); assert.equal(result[0].can_pay,true); assert.match(result[0].message,/Upload your rent receipt/);
  assert.equal(buildReminders([base],'2026-10-12').length,0);
});
test('distinguishes tomorrow and due-today messages and suppresses passed due dates', () => {
  assert.match(buildReminders([base],'2026-10-19')[0].message,/due tomorrow/); assert.match(buildReminders([base],'2026-10-20')[0].message,/due today/); assert.equal(buildReminders([base],'2026-10-21').length,0);
});
test('advances to next month and handles year rollover', () => {
  const next = buildReminders([{ ...base,start_date:'2026-08-03' }],'2026-10-30')[0]; assert.equal(next.rent_month,'2026-11'); assert.equal(next.due_date,'2026-11-03');
  const year = buildReminders([{ ...base,start_date:'2026-08-03' }],'2026-12-30')[0]; assert.equal(year.rent_month,'2027-01'); assert.equal(year.days_until_due,4);
});
test('clamps 31st-day billing for shorter months and leap years without timezone drift', () => {
  assert.equal(buildReminders([{ ...base,start_date:'2026-01-31' }],'2026-02-22')[0].due_date,'2026-02-28');
  assert.equal(buildReminders([{ ...base,start_date:'2028-01-31' }],'2028-02-22')[0].due_date,'2028-02-29');
  assert.equal(buildReminders([{ ...base,start_date:'2026-01-31' }],'2026-04-23')[0].due_date,'2026-04-30');
});
test('uses Asia/Manila day boundaries rather than UTC day boundaries', () => {
  assert.equal(manilaToday(new Date('2026-10-13T15:59:59Z')),'2026-10-13'); assert.equal(manilaToday(new Date('2026-10-13T16:00:00Z')),'2026-10-14');
});
test('does not bill before move-in or on/after the move-out date', () => {
  assert.equal(buildReminders([{ ...base,start_date:'2026-11-20' }],'2026-10-13').length,0);
  assert.equal(buildReminders([{ ...base,end_date:'2026-10-20' }],'2026-10-13').length,0);
  assert.equal(buildReminders([{ ...base,end_date:'2026-10-21' }],'2026-10-13').length,1);
});
test('suppresses fully paid rent for this month, but not payments for other months or sandbox payments', () => {
  assert.equal(buildReminders([{ ...base,rent_payments:[payment] }],'2026-10-13').length,0);
  assert.equal(buildReminders([{ ...base,rent_payments:[{ ...payment,rent_month:'2026-09' }] }],'2026-10-13').length,1);
  assert.equal(buildReminders([{ ...base,rent_payments:[{ ...payment,gateway_livemode:false }] }],'2026-10-13').length,1);
});
test('sums dated verified rent payments without offering a full duplicate payment for a partial balance', () => {
  const row = buildReminders([{ ...base,rent_payments:[{ ...payment,amount:500 }] }],'2026-10-13')[0]; assert.equal(row.status,'partial'); assert.equal(row.remaining_amount,1000); assert.equal(row.can_pay,false);
  assert.equal(buildReminders([{ ...base,rent_payments:[{ ...payment,amount:500 },{ ...payment,id:23,amount:1000 }] }],'2026-10-13').length,0);
});
test('pending GCash payments show confirmation status, not another-payment action', () => {
  const row = buildReminders([{ ...base,rent_payments:[{ ...payment,payment_status:'pending' }] }],'2026-10-13')[0]; assert.equal(row.status,'pending'); assert.equal(row.payment_id,22); assert.equal(row.can_pay,false); assert.match(row.message,/Do not submit another transfer/);
});
test('manual pending transfers require owner verification and failed attempts remain payable', () => {
  assert.match(buildReminders([{ ...base,rent_payments:[{ ...payment,payment_status:'pending',payment_provider:null }] }],'2026-10-13')[0].message,/owner verification/);
  assert.equal(buildReminders([{ ...base,rent_payments:[{ ...payment,payment_status:'failed' }] }],'2026-10-13')[0].can_pay,true);
});
test('flags unallocated legacy rent instead of guessing which month it paid', () => {
  const row = buildReminders([{ ...base,has_unallocated_payments:true }],'2026-10-13')[0]; assert.equal(row.has_unallocated_payments,true); assert.equal(row.amount,1500);
});
test('skips invalid lease dates and invalid fees rather than inventing a payable amount', () => {
  for (const value of [{ start_date:'2026-02-30' },{ end_date:'bad' },{ monthly_rate:0 },{ monthly_rate:'1500.001' }]) assert.equal(buildReminders([{ ...base,...value }],'2026-10-13').length,0);
});
test('dedupe keys stay stable within a reminder stage but change near the due date or a fee change', () => {
  const week = buildReminders([base],'2026-10-13')[0],again = buildReminders([base],'2026-10-14')[0],soon = buildReminders([base],'2026-10-17')[0],changed = buildReminders([{ ...base,monthly_rate:1600 }],'2026-10-14')[0];
  assert.equal(week.reminder_key,again.reminder_key); assert.notEqual(week.reminder_key,soon.reminder_key); assert.notEqual(week.reminder_key,changed.reminder_key);
});
test('sorts multiple room fees chronologically', () => {
  const rows = buildReminders([base,{ ...base,booking_id:12,start_date:'2026-08-17' }],'2026-10-13'); assert.deepEqual(rows.map(row => row.booking_id),[12,11]);
});

const oldSecret = process.env.JWT_SECRET; process.env.JWT_SECRET = 'rent-reminder-test-jwt';
let queries = [],failQuery = false;
require.cache[require.resolve('../../src/shared/http-helpers')] = { id:require.resolve('../../src/shared/http-helpers'),filename:require.resolve('../../src/shared/http-helpers'),loaded:true,exports:{ db:{ query:async (sql,values) => { queries.push({ sql,values }); if (failQuery) throw new Error('Private database failure'); return { rows:[] }; } } } };
let server,url;
before(async () => { const app = express(); app.use('/payments',require('../../src/features/payments/rent-reminders.routes.js').router); server = await new Promise(resolve => { const listening = app.listen(0,'127.0.0.1',() => resolve(listening)); }); url = `http://127.0.0.1:${server.address().port}/payments/reminders`; });
after(async () => { await new Promise(resolve => server.close(resolve)); oldSecret === undefined ? delete process.env.JWT_SECRET : process.env.JWT_SECRET = oldSecret; });
const request = (role = 'tenant',sub = 2,suffix = '') => fetch(url+suffix,{ headers:{ Authorization:`Bearer ${jwt.sign({ role,sub },process.env.JWT_SECRET)}` } });
test('reminder endpoint requires authentication and is tenant-only', async () => {
  queries = []; assert.equal((await fetch(url)).status,401); for (const role of ['owner','admin','guest']) assert.equal((await request(role)).status,403); assert.equal(queries.length,0);
});
test('uses JWT tenant scope for both lease and booking, current Manila date, active leases, and real rent only', async () => {
  queries = []; const response = await request('tenant',2,'?tenantId=99&today=2050-01-01&days=999'); assert.equal(response.status,200); assert.deepEqual(await response.json(),[]); assert.equal(response.headers.get('Cache-Control'),'no-store');
  assert.deepEqual(queries[0].values,[2,manilaToday()]); assert.match(queries[0].sql,/l.tenant_id=\$1 AND b.tenant_id=\$1/); assert.match(queries[0].sql,/l.status='active'/); assert.match(queries[0].sql,/p.gateway_livemode IS DISTINCT FROM FALSE/); assert(!queries[0].sql.includes('encrypted_credentials')); assert(!queries[0].sql.includes('proof_image'));
});
test('only performs a read query, never creates checkouts, writes reminders, or charges users', async () => { queries = []; await request(); assert.equal(queries.length,1); assert(queries.every(query => query.sql.startsWith('SELECT'))); });
test('returns a safe error when reminders cannot be loaded', async () => { failQuery = true; const response = await request(); assert.equal(response.status,503); assert(!((await response.text()).includes('Private database failure'))); failQuery = false; });
