import {RoomPricePipe} from './room-price.pipe';
describe('Room price units',()=>{
 const pipe=new RoomPricePipe();
 it('shows the explicit nightly whole-room price for new transient stays',()=>{
  expect(pipe.transform({room_type:'transient',nightly_rate_cents:125025,monthly_rate:0})).toBe(1250.25);
  expect(pipe.transform({stay_type:'transient'},'unit')).toBe('/ night');
 });
 it('preserves monthly prices on historical agreements even when the room listing is transient',()=>{
  expect(pipe.transform({room_type:'transient',stay_type:'monthly',monthly_rate:2000})).toBe(2000);
  expect(pipe.transform({room_type:'transient',stay_type:'monthly'},'label')).toBe('Monthly rent');
 });
});
