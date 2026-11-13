export interface BookingCapacityRecord {
  id:number; room_id?:number; room_status?:string; available_slots?:number|null;
  number_of_occupants?:number; reservation_fee_cents?:number;
}

// UI snapshots explain blocked actions; the API always rechecks under a room lock.
export function bookingApprovalIssue(records:readonly BookingCapacityRecord[]):string {
  if(records.length>1 && records.some(record=>Number(record.reservation_fee_cents)>0))
    return 'Accept reservations with a payment one at a time to review their terms.';
  const rooms=new Map<number,BookingCapacityRecord[]>();
  for(const record of records){const key=record.room_id??record.id;rooms.set(key,[...(rooms.get(key)||[]),record]);}
  for(const group of rooms.values()){
    if(group.some(record=>record.room_status && record.room_status!=='available'))return 'This room is unavailable. Requests stay pending.';
    const known=group.filter(record=>record.available_slots!==undefined);
    if(!known.length)continue;
    if(known.some(record=>record.available_slots===null || !Number.isSafeInteger(Number(record.available_slots)) || Number(record.available_slots)<0))
      return 'Availability is unknown. Refresh before accepting.';
    const available=Math.min(...known.map(record=>Number(record.available_slots)));
    if(available===0)return 'No spots available. Requests stay pending until a spot opens or they are declined or cancelled.';
    const occupants=group.reduce((sum,record)=>sum+Number(record.number_of_occupants??1),0);
    if(!Number.isSafeInteger(occupants) || occupants<1 || occupants>available)return 'Not enough available spots for this selection. Requests stay pending.';
  }
  return '';
}
