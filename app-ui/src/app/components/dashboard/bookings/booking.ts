export interface Booking {
  id: number;
  tenant_id?: number;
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
