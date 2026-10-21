import { defaultRoomInventoryFilters, filterRoomInventory, InventoryRoom, RoomInventoryFilters, roomInclusion } from './room-inventory-filters';

const rooms: InventoryRoom[] = [
  { id: 1, boarding_house_id: 1, boarding_house_name: 'BHMS Main', room_number: 'A10', room_type: 'bedspace', capacity: 5, available_slots: 5, monthly_rate: '1500', description: 'Bright corner room', property_amenities: ['Free Wi-Fi', 'Utilities Included'] },
  { id: 2, boarding_house_id: 2, boarding_house_name: 'ABL Sports Complex', room_number: 'A2', room_type: 'double', capacity: 4, available_slots: 2, monthly_rate: 3000, property_amenities: ['Free Wi-Fi'] },
  { id: 3, boarding_house_id: 1, boarding_house_name: 'BHMS Main', room_number: 'B1', room_type: 'single', capacity: 1, available_slots: 0, monthly_rate: 5000, property_amenities: ['Free Wi-Fi', 'Utilities Included'] },
  { id: 4, boarding_house_id: 3, boarding_house_name: 'North', room_number: 'C1', room_type: 'shared', capacity: 5, monthly_rate: 2000, description: 'Utilities included? Ask owner. Wi-Fi not included.' },
];
const select = (filters: Partial<RoomInventoryFilters>) => filterRoomInventory(rooms, { ...defaultRoomInventoryFilters(), ...filters }).map(room => room.id);

describe('Owner room inventory filtering', () => {
  it('defaults to all rooms and does not mutate the original array', () => {
    expect(select({})).toEqual([1, 2, 3, 4]);
    select({ sort: 'price-desc' }); expect(rooms.map(room => room.id)).toEqual([1, 2, 3, 4]);
  });
  it('matches room names, property names, classification and descriptions case-insensitively', () => {
    expect(select({ search: '  BHMS bright  ' })).toEqual([1]);
    expect(select({ search: 'a2' })).toEqual([2]);
    expect(select({ search: 'SINGLE' })).toEqual([3]);
    expect(select({ search: 'unknown room' })).toEqual([]);
  });
  it.each([['vacant', [1]], ['partial', [2]], ['full', [3]]] as const)('filters %s by actual remaining slots and excludes unknown counts', (availability, ids) => {
    expect(select({ availability })).toEqual(ids);
  });
  it('filters at least the requested number of openings, including exact boundaries', () => {
    expect(select({ minSlots: 2 })).toEqual([1, 2]);
    expect(select({ minSlots: 5 })).toEqual([1]);
    expect(select({ minSlots: 6 })).toEqual([]);
  });
  it('combines property, classification, price, availability and inclusion filters', () => {
    expect(select({ property: '1', type: 'bedspace', minRate: 1500, maxRate: 1500, availability: 'vacant', minSlots: 2, freeWifi: true, utilitiesIncluded: true })).toEqual([1]);
    expect(select({ property: '2', type: 'single' })).toEqual([]);
    expect(select({ minRate: 1500, maxRate: 3000 })).toEqual([1, 2, 4]);
  });
  it('uses saved inclusion names, never description keywords or plain Wi-Fi', () => {
    expect(select({ freeWifi: true, utilitiesIncluded: true })).toEqual([1, 3]);
    expect(roomInclusion({ ...rooms[0], property_amenities: ['Wi-Fi', 'Paid Utilities'] }, 'wifi')).toBe(false);
    expect(roomInclusion(rooms[3], 'utilities')).toBe(false);
  });
  it.each([
    ['price-asc', [1, 4, 2, 3]], ['price-desc', [3, 2, 4, 1]],
    ['occupancy-asc', [1, 2, 3, 4]], ['occupancy-desc', [3, 2, 1, 4]], ['name', [2, 1, 3, 4]],
  ] as const)('sorts by %s with unknown occupancy last', (sort, ids) => {
    expect(select({ sort })).toEqual(ids);
  });
  it('uses occupancy percentage rather than a raw occupant count', () => {
    const fixtures = [{ ...rooms[0], id: 1, capacity: 10, available_slots: 5 }, { ...rooms[0], id: 2, capacity: 2, available_slots: 0 }];
    expect(filterRoomInventory(fixtures, { ...defaultRoomInventoryFilters(), sort: 'occupancy-desc' }).map(room => room.id)).toEqual([2, 1]);
  });
});
