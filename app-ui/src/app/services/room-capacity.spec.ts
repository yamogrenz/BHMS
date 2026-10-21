import { roomCapacityDescription, roomCapacityLabel } from './room-capacity';

describe('Available room slots', () => {
  it.each([[0, '5 / 5'], [1, '4 / 5'], [4, '1 / 5'], [5, '0 / 5'], [7, '0 / 5']])(
    'subtracts %s active occupants, without returning negative slots', (leased, label) => {
      expect(roomCapacityLabel({ capacity: 5, leased_occupants: leased })).toBe(label);
    },
  );
  it('preserves an explicit zero instead of falling back to total capacity', () => {
    expect(roomCapacityLabel({ capacity: 5, available_slots: 0 })).toBe('0 / 5');
    expect(roomCapacityLabel({ capacity: '5', available_slots: '4', leased_occupants: '1' })).toBe('4 / 5');
  });
  it('does not claim that stale cached rooms have all slots available', () => {
    expect(roomCapacityLabel({ capacity: 5 })).toBe('— / 5');
    expect(roomCapacityLabel({ capacity: 5, available_slots: null })).toBe('— / 5');
    expect(roomCapacityLabel({ capacity: 5, available_slots: -1 })).toBe('— / 5');
    expect(roomCapacityLabel({ capacity: 5, available_slots: 10 })).toBe('5 / 5');
  });
  it('explains the ratio and preserves the existing date-availability rules', () => {
    expect(roomCapacityDescription({ capacity: 5, leased_occupants: 1 })).toContain('4 of 5 slots available, based on active lease occupants');
    expect(roomCapacityDescription({ capacity: 5, available_slots: 0 })).toContain('Booking approval and date availability still apply');
    expect(roomCapacityDescription({ capacity: 5 })).toBe('Room availability is being refreshed.');
  });
});
