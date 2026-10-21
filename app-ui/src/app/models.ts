export type Role = 'guest' | 'tenant' | 'owner' | 'admin';

export interface User {
  id: number;
  full_name: string;
  email: string;
  role: Role;
  is_active?: boolean;
  owner_verification_status?: string;
  permit_image?: string;
  profile_image?: string;
  government_id_image?: string;
  business_documents?: string[];
  phone_number?: string;
  created_at?: string;
}
