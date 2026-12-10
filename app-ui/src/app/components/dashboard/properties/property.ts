export interface Property {
  public_reference?: string;
  owner_deactivated?:boolean;owner_deactivated_at?:string|null;
 permit_workflow_enabled?:boolean;permit_verified_year?:number|null;permit_previous_verified_year?:number|null;permit_status?:string;permit_renewal_pending?:boolean;permit_correction_needed?:boolean;permit_can_accept_new_requests?:boolean;
  id: number;
  name: string;
  description?: string;
  address_line?: string;
  barangay: string;
  municipality: string;
  province: string;
  status: string;
  rejection_reason?: string | null;
  review_revision?: number;
  owner_name?: string;
  owner_profile_image?: string | null;
  owner_email?: string;
  owner_phone_number?: string;
  room_count?: number | string;
  available_room_count?: number | string;
  pending_booking_count?: number | string;
  created_at?: string;
  property_images?: string[];
  permit_images?: string[];
  permit_details?: { issuedDate:string; expiryDate:string; permitNumber:string; plateNumber:string; permitYear:number; classification:string } | null;
  contact_number?: string;
  email?: string;
  rules?: string;
  latitude?: number;
  longitude?: number;
}

export type AdminPropertyActionKind = 'approve' | 'reject' | 'activate' | 'deactivate' | 'delete';

export interface AdminPropertyDeletionCheck { property:Property;canDelete:boolean;linkedRecordCounts:Record<string,number|string>; }
