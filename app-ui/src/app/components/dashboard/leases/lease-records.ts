import type { RentDueTiming } from './rent-schedule';
export interface LeaseSettlement {
  rent_cents: number;
  utility_cents: number;
  verified_cents: number;
  pending_cents: number;
  balance_cents: number;
  rent_lines?: { due: string; amount_cents: number }[];
}

export function settlementLabel(lease: LeaseRecord): string {
  if (!lease.settlement || lease.has_unallocated_payments) return 'Check payments';
  if (lease.settlement.balance_cents) return 'Balance due';
  return lease.settlement.pending_cents ? 'Pending verification' : 'Settled';
}

export interface LeaseRecord {
  settlement?: LeaseSettlement;
  manager_activity?: import('../../shared/manager-activity.component').ManagerActivity[] | null;
  owner_archived_at?: string | null;
  owner_lifecycle_history?: { id: number; action: string; created_at: string; actor_id: number; actor_name?: string | null }[];
  public_reference?: string;
  owner_public_id?: string; tenant_public_id?: string;
  deposit_months?: number | null; security_deposit?: number;
  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  id: number; booking_id?: number; tenant_id?: number; owner_id?: number; room_id?: number;
  room_number: string; boarding_house_name: string; room_type?: string;
  start_date: string; end_date?: string | null; monthly_rate: number; status: string;
  tenant_name?: string; tenant_email?: string; tenant_phone?: string;
  booking_reference?: string; booking_status?: string; created_at?: string;
  address_line?: string; barangay?: string; municipality?: string; province?: string;
  whole_room_capacity?: number | null;
  capacity?: number; number_of_occupants?: number; length_of_stay_months?: number;
  primary_purpose?: string; house_rules_accepted?: boolean; deposit_amount?: number;
  notes?: string; property_rules?: string;
  rent_due_timing?: RentDueTiming;
  rent_due_date?: string | null; first_rent_due_date?: string | null;
  due_day?: number; billing_month?: string; current_due_date?: string | null;
  current_payment_status?: string; current_paid_amount?: number; current_remaining_amount?: number;
  has_unallocated_payments?: boolean;
  edit_version?: string;
  tenant_account_status?: string;
  invitation_delivery_status?: string;
  invitation?: { delivery_status: string; expires_at?: string };
}
