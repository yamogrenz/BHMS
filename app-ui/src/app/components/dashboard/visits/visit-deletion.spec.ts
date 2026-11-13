import { ownerCanDeleteVisit } from './visit-deletion';
import type { VisitRequest } from './visit-request';

describe('Owner visit deletion eligibility', () => {
  const visit: VisitRequest = {id:1,room_number:'101',boarding_house_name:'Main',status:'approved',created_at:'2026-11-01T00:00:00Z',preferred_visit_date:'2026-11-10',preferred_visit_time:'14:30:00'};
  const boundary = Date.parse('2026-11-11T06:30:00Z');
  it('interprets Kalibo dates in Manila time and unlocks exactly 24 hours after the scheduled visit', () => {
    expect(ownerCanDeleteVisit(visit,boundary-1)).toBe(false);
    expect(ownerCanDeleteVisit(visit,boundary)).toBe(true);
    expect(ownerCanDeleteVisit(visit,boundary+1)).toBe(true);
  });
  it.each(['declined','cancelled'])('allows %s without requiring a schedule', status => {
    expect(ownerCanDeleteVisit({...visit,status,preferred_visit_date:undefined,preferred_visit_time:undefined},0)).toBe(true);
  });
  it.each(['pending','unknown',''])('protects %s even after an old schedule', status => {
    expect(ownerCanDeleteVisit({...visit,status},boundary+86400000)).toBe(false);
  });
  it.each([
    {preferred_visit_date:undefined}, {preferred_visit_time:undefined},
    {preferred_visit_date:'2026-02-30'}, {preferred_visit_date:'bad-date'},
    {preferred_visit_time:'24:00'}, {preferred_visit_time:'14:99'},
    {preferred_visit_time:'14:30:00Z'},
  ])('protects incomplete or invalid approved schedules %o', change => {
    expect(ownerCanDeleteVisit({...visit,...change},boundary+86400000)).toBe(false);
  });
  it('handles minute-only and PostgreSQL fractional-second times', () => {
    expect(ownerCanDeleteVisit({...visit,preferred_visit_time:'14:30'},boundary)).toBe(true);
    expect(ownerCanDeleteVisit({...visit,preferred_visit_time:'14:30:00.500000'},boundary+499)).toBe(false);
    expect(ownerCanDeleteVisit({...visit,preferred_visit_time:'14:30:00.500000'},boundary+500)).toBe(true);
  });
});
