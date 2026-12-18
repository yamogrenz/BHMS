export interface OwnerMessageRequest { record?: MessageRecord; ownerId: number; tenantId?: never; context: string; publicUserId?: string; }
export interface TenantMessageRequest { record?: never; tenantId: number; ownerId?: never; context: string; publicUserId?: string; }
export type RecordMessageRequest = OwnerMessageRequest | TenantMessageRequest;

export function tenantMessageFor(record: { tenant_id?: number; tenant_public_id?: string; boarding_house_name?: string; room_number?: string }): TenantMessageRequest {
  return { ...(record.tenant_public_id ? {publicUserId:record.tenant_public_id} : {}), tenantId: Number(record.tenant_id), context: ownerMessageFor(record).context };
}

export function ownerMessageFor(record: { owner_id?: number; owner_public_id?: string; boarding_house_name?: string; room_number?: string }, propertyOnly = false): OwnerMessageRequest {
  const property = record.boarding_house_name?.trim();
  const number = record.room_number?.trim();
  const room = number ? /^(room|bedspace)\b/i.test(number) ? number : 'Room ' + number : '';
  return { ...(record.owner_public_id ? {publicUserId:record.owner_public_id} : {}), ownerId: Number(record.owner_id), context: [property, propertyOnly ? '' : room].filter(Boolean).join(' · ') || 'Your tenancy' };
}

export interface MessageRecord {
  kind: 'visit' | 'booking' | 'lease';
  id: number;
  propertyId?: number;
  property: string;
  room: string;
  roomType?: string;
  reference?: string;
  status: string;
  date?: string;
  endDate?: string | null;
  time?: string | null;
  confirmed?: boolean;
}

type Source = {
  id: number; owner_id?: number; owner_public_id?: string; boarding_house_name: string;
  room_number: string; room_type?: string; status: string; public_reference?: string;
  preferred_visit_date?: string; preferred_visit_time?: string;
  confirmed_visit_date?: string | null; confirmed_visit_time?: string | null;
  booking_reference?: string; move_in_date?: string; move_out_date?: string | null;
  start_date?: string; end_date?: string | null;
};

export function recordMessageFor(row: Source, kind: MessageRecord['kind']): OwnerMessageRequest {
  const visit = kind === 'visit';
  return {
    ...ownerMessageFor(row),
    record: {
      kind, id:Number(row.id), property:row.boarding_house_name, room:row.room_number,
      roomType:row.room_type, status:row.status,
      reference:kind === 'booking' ? row.booking_reference : row.public_reference,
      date:visit ? row.confirmed_visit_date || row.preferred_visit_date :
        kind === 'booking' ? row.move_in_date : row.start_date,
      endDate:kind === 'booking' ? row.move_out_date : row.end_date,
      time:row.confirmed_visit_time || row.preferred_visit_time,
      confirmed:!!row.confirmed_visit_date,
    },
  };
}
