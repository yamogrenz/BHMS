export interface Room {
  manager_activity?: import('../../shared/manager-activity.component').ManagerActivity[] | null;
  nightly_rate_cents?:number;stay_type?:string;stay_nights?:number;stay_total_cents?:number;check_in_time?:string;check_out_time?:string;

  public_reference?: string;
 reservation_fee_cents?:number;reservation_refund_policy?:string;reservation_hold_hours?:number;reservation_policy_note?:string;
  deposit_months?: number | null; security_deposit?: number; deposit_amount?: number;
  id: number;
  boarding_house_id?: number;
  room_number: string;
  boarding_house_name?: string;
  monthly_rate: number;
  whole_room_capacity?: number | null;
  capacity: number;
  available_slots?: number;
  leased_occupants?: number;
  status: string;
  is_public?: boolean;
  description?: string;
  room_type?: string;
  image_urls?: string[];
  property_amenities?: string[];
}
