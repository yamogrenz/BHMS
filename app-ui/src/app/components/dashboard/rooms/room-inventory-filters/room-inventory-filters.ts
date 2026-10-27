import { RoomCapacity, roomCapacityState } from '../../../../services/room-capacity';

export interface InventoryRoom extends RoomCapacity {
  id: number;
  boarding_house_id?: number;
  boarding_house_name?: string;
  room_number: string;
  room_type?: string;
  description?: string;
  monthly_rate: number | string;
  property_amenities?: string[];
}
export interface InventoryProperty { id: number; name: string; }
export interface RoomInventoryFilters {
  search: string;
  availability: 'all' | 'vacant' | 'partial' | 'full';
  minSlots: number;
  property: string;
  type: string;
  minRate: number | null;
  maxRate: number | null;
  freeWifi: boolean;
  utilitiesIncluded: boolean;
  sort: 'default' | 'name' | 'price-asc' | 'price-desc' | 'occupancy-asc' | 'occupancy-desc';
}
export const defaultRoomInventoryFilters = (): RoomInventoryFilters => ({
  search: '', availability: 'all', minSlots: 0, property: 'all', type: 'all',
  minRate: null, maxRate: null, freeWifi: false, utilitiesIncluded: false, sort: 'default',
});
const collator = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });
const normalized = (value: string) => value.trim().toLowerCase();

export function roomInclusion(room: InventoryRoom, inclusion: 'wifi' | 'utilities'): boolean {
  // "Wi-Fi" alone does not mean it is free or included in rent. Do not infer
  // payment terms from descriptions (e.g. "Wi-Fi not included").
  const names = (room.property_amenities ?? []).map(name => normalized(name).replace(/[^a-z0-9]/g, ''));
  const accepted = inclusion === 'wifi'
    ? ['freewifi', 'wifiincluded', 'freeinternet', 'internetincluded']
    : ['utilitiesincluded', 'includedutilities', 'allutilitiesincluded', 'freeutilities'];
  return names.some(name => accepted.includes(name));
}

export function filterRoomInventory<T extends InventoryRoom>(rooms: readonly T[], filters: RoomInventoryFilters): T[] {
  const terms = normalized(filters.search).split(/\s+/).filter(Boolean);
  const visible = rooms.filter(room => {
    const haystack = normalized(`${room.room_number} ${room.boarding_house_name ?? ''} ${room.room_type ?? ''} ${room.description ?? ''}`);
    if (terms.some(term => !haystack.includes(term))) return false;
    if (filters.property !== 'all' && String(room.boarding_house_id) !== filters.property) return false;
    if (filters.type !== 'all' && normalized(room.room_type ?? 'standard') !== filters.type) return false;
    const { available, total } = roomCapacityState(room);
    if (filters.availability !== 'all') {
      if (available === null || total === null || total <= 0) return false;
      if (filters.availability === 'vacant' && available !== total) return false;
      if (filters.availability === 'partial' && !(available > 0 && available < total)) return false;
      if (filters.availability === 'full' && available !== 0) return false;
    }
    if (filters.minSlots > 0 && (available === null || available < filters.minSlots)) return false;
    const price = Number(room.monthly_rate);
    if ((filters.minRate !== null || filters.maxRate !== null) && (!Number.isFinite(price) || price < 0)) return false;
    if (filters.minRate !== null && price < filters.minRate) return false;
    if (filters.maxRate !== null && price > filters.maxRate) return false;
    return (!filters.freeWifi || roomInclusion(room, 'wifi')) && (!filters.utilitiesIncluded || roomInclusion(room, 'utilities'));
  });
  if (filters.sort === 'default') return visible;
  const nameOrder = (a: T, b: T) => collator.compare(a.room_number, b.room_number)
    || collator.compare(a.boarding_house_name ?? '', b.boarding_house_name ?? '') || Number(a.id) - Number(b.id);
  const occupancy = (room: T): number | null => {
    const { available, total } = roomCapacityState(room);
    return available !== null && total !== null && total > 0 ? (total - available) / total : null;
  };
  return visible.sort((a, b) => {
    if (filters.sort === 'name') return nameOrder(a, b);
    const metric = filters.sort.startsWith('price') ? (room: T) => {
      const price = Number(room.monthly_rate); return Number.isFinite(price) && price >= 0 ? price : null;
    } : occupancy;
    const left = metric(a), right = metric(b);
    // Unknown values stay last in either direction.
    if (left === null || right === null) return left === right ? nameOrder(a, b) : left === null ? 1 : -1;
    const descending = filters.sort.endsWith('desc');
    return (descending ? right - left : left - right) || nameOrder(a, b);
  });
}
