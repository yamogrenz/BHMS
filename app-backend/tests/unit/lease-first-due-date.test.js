const assert=require('node:assert/strict');
const {test}=require('node:test');
const {firstRentDueDate,monthlyDueDate,validRentSchedule}=require('../../src/features/leases/rent-schedule');
const {withBilling}=require('../../src/features/leases/lease-billing');
const {buildReminders}=require('../../src/features/payments/rent-reminders');
const base={lease_id:1,booking_id:11,start_date:'2026-11-14',monthly_rate:1500,status:'active',booking_status:'confirmed',room_number:'101',boarding_house_name:'House'};

test('start-day and after-first-month have different first dues but retain the same monthly anchor',()=>{
  assert.equal(firstRentDueDate({...base,rent_due_timing:'lease_start'}),'2026-11-14');
  const lease={...base,rent_due_timing:'after_first_month'};
  assert.equal(firstRentDueDate(lease),'2026-12-14');
  assert.equal(withBilling(lease,'2026-11-30').current_payment_status,'not_due');
  assert.equal(withBilling(lease,'2026-12-01').current_due_date,'2026-12-14');
  assert.equal(withBilling(lease,'2026-12-15').current_payment_status,'overdue');
  assert.equal(buildReminders([lease],'2026-11-14').length,0);
  assert.equal(buildReminders([lease],'2026-12-07')[0].due_date,'2026-12-14');
});
test('after-first-month clamps once without losing the original day in later months',()=>{
  for(const [start,first,march]of[['2026-01-31','2026-02-28','2026-03-31'],['2028-01-31','2028-02-29','2028-03-31'],['2026-12-31','2027-01-31','2027-03-31']]){
    const lease={...base,start_date:start,rent_due_timing:'after_first_month'};
    assert.equal(firstRentDueDate(lease),first);assert.equal(monthlyDueDate(lease,march.slice(0,7)),march);
  }
});
test('custom dates define the first allowed charge and monthly day, including delayed first charges',()=>{
  const lease={...base,rent_due_timing:'custom',rent_due_date:'2027-01-31'};
  assert.equal(firstRentDueDate(lease),'2027-01-31');
  assert.equal(withBilling(lease,'2026-12-31').current_payment_status,'not_due');
  assert.equal(buildReminders([lease],'2026-12-24').length,0);
  assert.equal(buildReminders([lease],'2027-01-24')[0].due_date,'2027-01-31');
  assert.equal(withBilling(lease,'2027-02-28').current_due_date,'2027-02-28');
  assert.equal(withBilling(lease,'2027-03-31').current_due_date,'2027-03-31');
  assert.equal(withBilling({...lease,end_date:'2027-01-31'},'2027-01-31').current_payment_status,'not_due');
});
test('custom schedules validate real dates, start/end boundaries and malformed input',()=>{
  for(const due of [null,'','invalid','2026-02-30','2026-11-13',true,{}])assert.equal(validRentSchedule('custom',due,base.start_date,null),false);
  assert(validRentSchedule('custom','2026-11-14',base.start_date,null));
  assert(!validRentSchedule('custom','2026-12-14',base.start_date,'2026-12-14'));
  assert(validRentSchedule('custom','2026-12-14',base.start_date,'2026-12-15'));
  assert(!validRentSchedule('lease_start','2026-12-14',base.start_date,null));
  assert.equal(firstRentDueDate({...base,rent_due_timing:'custom',rent_due_date:null}),null);
  assert.equal(withBilling({...base,rent_due_timing:'custom',rent_due_date:null},'2026-12-20').current_payment_status,'not_due');
});
