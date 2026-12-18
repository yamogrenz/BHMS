export interface DepositRecord {
  nightly_rate_cents?:number;stay_type?:string;tenant_scheduled?:boolean;stay_nights?:number;stay_total_cents?:number;check_in_time?:string;check_out_time?:string;
  whole_room_capacity?: number | null;
  room_type?:string; reservation_fee_cents?:number; monthly_rate?:number|string|null; deposit_months?:number|null; deposit_amount?:number|string|null; security_deposit?:number|string|null; }
export function depositMonthsFor(record:DepositRecord):number|null {
  if ([0,1,2].includes(record.deposit_months as number)) return record.deposit_months!;
  if (record.deposit_months === null) return null;
  const amount=Number(record.deposit_amount ?? record.security_deposit ?? 0),rent=Number(record.monthly_rate || 0);
  if (amount===0) return 0;
  if (rent>0) for(const months of [1,2]) if(Math.round(amount*100)===Math.round(rent*100)*months) return months;
  return null;
}
export function requiredDeposit(record:DepositRecord):number {
  const months=depositMonthsFor(record);
  return months===null ? Number(record.deposit_amount ?? record.security_deposit ?? 0) : Math.round(Number(record.monthly_rate || 0)*100)*months/100;
}
export function depositRuleLabel(record:DepositRecord):string {
  const months=depositMonthsFor(record);
  return months===null?'Previous agreement':months===0?'None':months===1?'1 Month':'2 Months';
}
export function depositDescription(record:DepositRecord):string {
  const label=depositRuleLabel(record),amount=requiredDeposit(record);
  return label+(amount ? ' · '+new Intl.NumberFormat('en-PH',{style:'currency',currency:'PHP'}).format(amount) : '');
}
