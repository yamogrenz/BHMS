export type Role = 'guest' | 'tenant' | 'owner' | 'admin';

export interface User {
  public_id?: string;
  id: number;
  full_name: string;
  email: string;
  role: Role;
  account_type?: Role | 'manager';
  is_active?: boolean;
  owner_verification_status?: string;
  owner_onboarding_required?:boolean;email_verified_at?:string;owner_application_status?:string;owner_application_version?:number;
  owner_review_reason?:string;owner_submitted_at?:string;owner_reviewed_at?:string;
  onboarding_profile?:{applicantType?:'owner'|'manager'};
  application_documents?:{id:number;kind:string;url:string;created_at:string}[];
  application_history?:{status:string;reason:string;created_at:string}[];
  permit_image?: string;
  mfa_enabled?: boolean;
  profile_image?: string;
  government_id_image?: string;
  business_documents?: string[];
  document_count?:number;
  phone_number?: string;
  created_at?: string;
}
