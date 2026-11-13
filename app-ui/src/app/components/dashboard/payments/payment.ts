export interface Payment {
  public_reference?: string;
  receipt_group_id?:string|null; allocations?:Payment[];
  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  payment_provider?: string;
  gateway_livemode?: boolean | null;
  id: number;
  booking_id?: number | string;
  amount: number;
  payment_for: string;
  payment_method?: string;
  payment_status: string;
  created_at: string;
  paid_at?: string;
  room_number?: string;
  boarding_house_name?: string;
  tenant_name?: string;
  tenant_email?: string;
  submitted_by_role?: 'tenant' | 'owner' | 'admin' | null;
  rent_month?: string; reference_number?: string; booking_reference?: string;
  gcash_account_name?: string; gcash_number?: string; review_note?: string; reviewed_at?: string;
}
