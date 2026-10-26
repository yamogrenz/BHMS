export interface BrowseRoom {
  id: number;
  owner_id?: number;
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

export function browseRoomLocation(room: BrowseRoom): string {
  return [room.address_line, room.barangay, room.municipality, room.province]
    .map(part => part?.trim()).filter(Boolean).join(', ') || 'Location not provided';
}
