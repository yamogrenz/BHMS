import { defaultRoomInventoryFilters, filterRoomInventory, InventoryRoom, RoomInventoryFilters } from './room-inventory-filters';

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
  it('combines property, classification and availability filters', () => {
    expect(select({property:'1',type:'bedspace',availability:'vacant'})).toEqual([1]);
    expect(select({property:'2',type:'single'})).toEqual([]);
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

 it('sorts transient listings by their nightly price and keeps unpriced listings last',()=>{const rows=[{id:10,capacity:4,room_number:'T1',room_type:'transient',monthly_rate:0,nightly_rate_cents:200000},{id:11,capacity:1,room_number:'M1',monthly_rate:1500},{id:12,capacity:4,room_number:'T2',room_type:'transient',monthly_rate:0}];expect(filterRoomInventory(rows,{...defaultRoomInventoryFilters(),sort:'price-asc'}).map(r=>r.id)).toEqual([11,10,12]);});
