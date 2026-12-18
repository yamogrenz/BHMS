export interface VisitRequest {
  manager_activity?: import('../../shared/manager-activity.component').ManagerActivity[] | null;
  tenant_archived_at?: string | null;
  tenant_archive_eligible?: boolean;
  public_reference?: string;
  owner_public_id?: string; tenant_public_id?: string;
  tenant_profile_image?: string | null;
  owner_profile_image?: string | null;
  id: number; tenant_id?: number; room_number: string; room_type?: string;
  boarding_house_id?: number; boarding_house_name: string; tenant_name?: string; tenant_email?: string;
  owner_id?: number; owner_name?: string; owner_email?: string; status: string; created_at: string;
  preferred_visit_date?: string; preferred_visit_time?: string; message?: string;
  confirmed_visit_date?: string | null; confirmed_visit_time?: string | null;
  proposed_visit_date?: string | null; proposed_visit_time?: string | null;
  visit_proposal_id?: string | null; schedule_conflict?: boolean;
  room_image_urls?: string[];
}
