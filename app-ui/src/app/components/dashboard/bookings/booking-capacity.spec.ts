import { bookingApprovalIssue } from './booking-capacity';
describe('Booking capacity guidance',()=>{
  const row={id:1,room_id:7,available_slots:5,number_of_occupants:1,room_status:'available'};
  it('allows a five-spot room to approve three requests together',()=>{expect(bookingApprovalIssue([row,{...row,id:2},{...row,id:3}])).toBe('');});
  it('counts requested occupants instead of booking records',()=>{expect(bookingApprovalIssue([{...row,number_of_occupants:3},{...row,id:2,number_of_occupants:3}])).toContain('Not enough');});
  it('counts different rooms separately',()=>{expect(bookingApprovalIssue([{...row,available_slots:1},{...row,id:2,room_id:8,available_slots:1}])).toBe('');});
  it('blocks a full room and unknown reported availability',()=>{expect(bookingApprovalIssue([{...row,available_slots:0}])).toContain('No spots');expect(bookingApprovalIssue([{...row,available_slots:null}])).toContain('unknown');});
  it('blocks unavailable rooms',()=>{expect(bookingApprovalIssue([{...row,room_status:'maintenance'}])).toContain('unavailable');});
  it('requires accepting fee-enabled requests individually',()=>{expect(bookingApprovalIssue([{...row,reservation_fee_cents:100},{...row,id:2}])).toContain('one at a time');expect(bookingApprovalIssue([{...row,reservation_fee_cents:100}])).toBe('');});
  it('defers missing legacy availability to the server recheck',()=>{expect(bookingApprovalIssue([{id:1}])).toBe('');});
});
