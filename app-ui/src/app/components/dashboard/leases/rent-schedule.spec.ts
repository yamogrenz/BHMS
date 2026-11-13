import { firstRentDue, rentDueLabel, scheduledDueDate } from './rent-schedule';
import { rentMilestones } from '../overview/tenant/tenant-overview.data';
describe('Lease rent schedules',()=>{
  const lease={id:1,room_number:'101',boarding_house_name:'House',start_date:'2026-10-14',monthly_rate:1500,status:'active'};
  it('keeps calendar schedules in sync with backend billing, including leap years',()=>{
    expect(firstRentDue({...lease,rent_due_timing:'month_start'})).toBe('2026-11-01');
    expect(firstRentDue({...lease,rent_due_timing:'month_end'})).toBe('2026-10-31');
    expect(firstRentDue({...lease,rent_due_timing:'lease_start'})).toBe('2026-10-14');
    expect(scheduledDueDate({...lease,rent_due_timing:'month_end'},'2028-02')).toBe('2028-02-29');
    expect(scheduledDueDate({...lease,rent_due_timing:'month_end'},'2026-02')).toBe('2026-02-28');
    expect(firstRentDue({...lease,start_date:'2026-12-14',rent_due_timing:'month_start'})).toBe('2027-01-01');
    expect(firstRentDue({...lease,start_date:'2026-10-01',rent_due_timing:'month_start'})).toBe('2026-10-01');
  });
  it('labels calendar schedules explicitly and preserves legacy labels',()=>{
    expect(rentDueLabel({...lease,rent_due_timing:'month_start'})).toBe('Start of month (1st)');
    expect(rentDueLabel({...lease,rent_due_timing:'month_end'})).toBe('End of month (last day)');
    expect(rentDueLabel(lease)).toBe('Day 14 monthly');
  });
  it('shows the next selected calendar milestone without inventing a move-in-day charge',()=>{
    expect(rentMilestones([{...lease,rent_due_timing:'month_start'}],[],'2026-10-20')[0].date).toBe('2026-11-01');
    expect(rentMilestones([{...lease,rent_due_timing:'month_end'}],[],'2026-10-20')[0].date).toBe('2026-10-31');
    expect(rentMilestones([{...lease,start_date:'2027-02-14',rent_due_timing:'month_start'}],[],'2026-10-20')[0].date).toBe('2027-03-01');
    expect(rentMilestones([{...lease,rent_due_timing:'month_start',end_date:'2026-11-01'}],[],'2026-10-20')).toHaveLength(0);
    expect(rentMilestones([{...lease,rent_due_timing:'month_end',billing_month:'2026-10',current_payment_status:'paid'}],[],'2026-10-20')[0].date).toBe('2026-11-30');
  });
});

describe('Deferred and custom first dues',()=>{
  const lease={id:2,room_number:'101',boarding_house_name:'House',start_date:'2026-11-14',monthly_rate:1500,status:'active'};
  it('begins after exactly one calendar month and preserves the original day after February',()=>{
    expect(firstRentDue({...lease,rent_due_timing:'after_first_month'})).toBe('2026-12-14');
    expect(firstRentDue({...lease,start_date:'2026-01-31',rent_due_timing:'after_first_month'})).toBe('2026-02-28');
    expect(scheduledDueDate({...lease,start_date:'2026-01-31',rent_due_timing:'after_first_month'},'2026-03')).toBe('2026-03-31');
    expect(rentMilestones([{...lease,rent_due_timing:'after_first_month'}],[],'2026-11-14')[0].date).toBe('2026-12-14');
  });
  it('custom dates anchor later dues without creating earlier milestones',()=>{
    const custom={...lease,rent_due_timing:'custom' as const,rent_due_date:'2027-01-31'};
    expect(firstRentDue(custom)).toBe('2027-01-31');
    expect(rentDueLabel(custom)).toBe('Day 31 monthly');
    expect(rentMilestones([custom],[],'2026-11-14')[0].date).toBe('2027-01-31');
    expect(rentMilestones([custom],[],'2027-02-01')[0].date).toBe('2027-02-28');
    expect(firstRentDue({...custom,rent_due_date:'2026-11-13'})).toBe('');
    expect(firstRentDue({...custom,rent_due_date:'2027-02-30'})).toBe('');
    expect(rentMilestones([{...custom,rent_due_date:null}],[],'2026-11-14')).toHaveLength(0);
  });
});
