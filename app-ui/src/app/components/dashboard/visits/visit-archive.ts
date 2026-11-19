import type {VisitRequest} from './visit-request';
export function visitIsArchived(visit:VisitRequest):boolean{return !!visit.tenant_archived_at && visit.tenant_archive_eligible===true;}
export function visitCanArchive(visit:VisitRequest):boolean{return !visit.tenant_archived_at && visit.tenant_archive_eligible===true && ['declined','cancelled','approved'].includes(visit.status);}
