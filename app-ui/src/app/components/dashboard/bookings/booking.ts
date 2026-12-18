export interface Booking {
  rent_due_timing?: import('../leases/rent-schedule').RentDueTiming;
  rent_due_date?: string | null;
  whole_room_capacity?: number | null;
  decline_reason?: string | null; reservation_expires_at?: string;
  nightly_rate_cents?:number;stay_type?:string;tenant_scheduled?:boolean;stay_nights?:number;stay_total_cents?:number;check_in_time?:string;check_out_time?:string;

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
  room_type?: string;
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
