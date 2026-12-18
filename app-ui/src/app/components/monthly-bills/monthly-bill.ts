import {ReceivingDetails} from '../../services/receiving-accounts';
export interface MonthlyBillItem {
  ended?: boolean;
  id: string;
  type: 'rent' | 'utility';
  booking_id: number;
  utility_charge_id?: number;
  room_number: string;
  boarding_house_name: string;
  month: string;
  due_date?: string;
  amount: string;
  status: string;
  can_pay: boolean;
  payment_id?: number;
  electricity_cents?: number;
  water_cents?: number;
  tenant_count?: number;
}
export interface MonthlyInvoice extends ReceivingDetails {
  key: string;
  owner_id: number;
  gcash_account_name?: string;
  gcash_number?: string;
  items: MonthlyBillItem[];
  total: string;
}
export interface MonthlyPaymentRequest {
  requestId: number;
  invoice: MonthlyInvoice;
  itemIds?: readonly string[];
}

/** Revalidate a scoped payment without silently including other room or utility bills. */
export function requestedInvoice(groups:readonly MonthlyInvoice[],request:MonthlyPaymentRequest):MonthlyInvoice|null {
 const invoice=groups.find(group=>group.key===request.invoice.key);
 if(!invoice)return null;
 if(!request.itemIds)return Number(invoice.total)>0&&invoice.items.some(item=>item.can_pay)?invoice:null;
 const ids=request.itemIds;
 if(!ids.length||new Set(ids).size!==ids.length||!ids.every(id=>invoice.items.some(item=>item.id===id&&item.can_pay)))return null;
 const items=invoice.items.filter(item=>ids.includes(item.id));
 const cents=items.reduce((sum,item)=>sum+Math.round(Number(item.amount)*100),0);
 return Number.isFinite(cents)&&cents>0?{...invoice,items,total:(cents/100).toFixed(2)}:null;
}
