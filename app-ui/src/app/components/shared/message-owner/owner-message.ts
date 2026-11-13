export interface OwnerMessageRequest { ownerId: number; tenantId?: never; context: string; publicUserId?: string; }
export interface TenantMessageRequest { tenantId: number; ownerId?: never; context: string; publicUserId?: string; }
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
