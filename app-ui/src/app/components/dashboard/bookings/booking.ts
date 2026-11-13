export interface Booking {
  available_slots?:number|null; room_status?:string;
  reservation_fee_cents?: number;reservation_refund_policy?: string;reservation_policy_note?: string;reservation_hold_hours?: number;reservation_state?:string;reservation_credit_cents?:number;reservation_credit_month?:string;

  owner_public_id?: string; tenant_public_id?: string;
  deposit_months?: number | null; security_deposit?: number; deposit_amount?: number;
  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  id: number;
  tenant_id?: number;
  owner_id?: number;
  room_id?: number;
  booking_reference: string;
  room_number: string;
  boarding_house_name: string;
  move_in_date: string;
  move_out_date?: string;
  monthly_rate: number;
  status: string;
  tenant_name?: string;
  tenant_email?: string;
  tenant_phone?: string;
  number_of_occupants?: number;
  length_of_stay_months?: number;
  primary_purpose?: string;
  notes?: string;
  house_rules_accepted?: boolean;
  created_at?: string;
}
