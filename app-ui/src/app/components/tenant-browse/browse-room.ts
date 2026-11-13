export interface BrowseRoom {
  reservation_fee_cents?: number;reservation_refund_policy?: string;reservation_policy_note?: string;reservation_hold_hours?: number;reservation_state?:string;reservation_credit_cents?:number;reservation_credit_month?:string;

  owner_public_id?: string; tenant_public_id?: string;
  deposit_months?: number | null; security_deposit?: number; deposit_amount?: number;
  id: number;
  owner_id?: number;
  boarding_house_id?: number | string;
  room_number: string;
  room_type: string;
  monthly_rate: number;
  capacity: number;
  status: string;
  boarding_house_name?: string;
  address_line?: string | null;
  barangay?: string | null;
  municipality?: string | null;
  province?: string | null;
  gender_restriction?: string;
  amenities?: string[];
  available_slots?: number;
  leased_occupants?: number;
  description?: string;
  image_urls?: string[];
  property_rules?: string;
}

export function browseRoomLocation(room: Pick<BrowseRoom, 'address_line' | 'barangay' | 'municipality' | 'province'>): string {
  return [room.address_line, room.barangay, room.municipality, room.province]
    .map(part => part?.trim()).filter(Boolean).join(', ') || 'Location not provided';
}
