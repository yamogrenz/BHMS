export interface RentReminder {
  id: string; reminder_key: string; booking_id: number; lease_id: number; rent_month: string; due_date: string;
  room_number: string; boarding_house_name: string; booking_reference?: string; amount: number; remaining_amount: number;
  days_until_due: number; status:'unpaid' | 'pending' | 'partial'; can_pay:boolean; message:string;
  payment_id:number | null; payment_provider:string | null; has_unallocated_payments:boolean;
}
