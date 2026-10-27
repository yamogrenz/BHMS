export interface Property {
  id: number;
  name: string;
  description?: string;
  address_line?: string;
  barangay: string;
  municipality: string;
  province: string;
  status: string;
  owner_name?: string;
  owner_email?: string;
  owner_phone_number?: string;
  room_count?: number | string;
  available_room_count?: number | string;
  pending_booking_count?: number | string;
  created_at?: string;
  permit_images?: string[];
  contact_number?: string;
  email?: string;
  rules?: string;
  latitude?: number;
  longitude?: number;
}

export type AdminPropertyActionKind = 'approve' | 'reject' | 'activate' | 'deactivate' | 'delete';

export interface AdminPropertyDeletionCheck { property:Property;canDelete:boolean;linkedRecordCounts:Record<string,number|string>; }
