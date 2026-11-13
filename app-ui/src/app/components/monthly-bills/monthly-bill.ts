export interface MonthlyBillItem {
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
export interface MonthlyInvoice {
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
}
