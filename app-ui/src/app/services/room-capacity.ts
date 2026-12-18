export interface RoomCapacity {
  whole_room_capacity?: number | null;
  capacity: number | string;
  available_slots?: number | string | null;
  leased_occupants?: number | string | null;
}

function count(value: unknown): number | null {
  if ((typeof value !== 'number' && typeof value !== 'string') || String(value).trim() === '') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function roomCapacityState(room: RoomCapacity): { total: number | null; available: number | null } {
  const total = count(room.capacity);
  const leased = count(room.leased_occupants);
  let available = count(room.available_slots);
  if (available === null && total !== null && leased !== null) available = Math.max(total - leased, 0);
  if (available !== null && total !== null) available = Math.min(available, total);
  return { total, available };
}

export function roomCapacityLabel(room: RoomCapacity): string {
  const { total, available } = roomCapacityState(room);
  return `${available ?? '—'} / ${total ?? '—'}`;
}

export function roomCapacityDescription(room: RoomCapacity): string {
  const { total, available } = roomCapacityState(room);
  if (available === null || total === null) return 'Room availability is being refreshed.';
  return `${available} of ${total} slots available, based on active lease occupants. Booking approval and date availability still apply.`;
}
