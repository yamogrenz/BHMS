export interface Room {
  id: number;
  boarding_house_id?: number;
  room_number: string;
  boarding_house_name?: string;
  monthly_rate: number;
  capacity: number;
  available_slots?: number;
  leased_occupants?: number;
  status: string;
  description?: string;
  room_type?: string;
  image_urls?: string[];
  property_amenities?: string[];
}
