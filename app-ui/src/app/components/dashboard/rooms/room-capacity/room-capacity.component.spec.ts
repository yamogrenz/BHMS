import { TestBed } from '@angular/core/testing';
import { RoomCapacityComponent } from './room-capacity.component';
import { RoomCapacity } from '../../../../services/room-capacity';

describe('Room capacity indicator', () => {
  const create = (room: RoomCapacity) => {
    const fixture = TestBed.createComponent(RoomCapacityComponent);
    fixture.componentRef.setInput('room', room); fixture.detectChanges();
    return fixture;
  };

  it.each([
    [5, 'Vacant', 'vacant', '5 / 5', '5 of 5 slots available', '0%'],
    [4, 'Partial', 'partial', '4 / 5', '4 of 5 slots available', '20%'],
    [1, 'Partial', 'partial', '1 / 5', '1 of 5 slots available', '80%'],
    [0, 'Full', 'full', '0 / 5', '0 slots available', '100%'],
  ])('shows %s available slots with the right badge, bar and caption', (available, status, state, label, caption, width) => {
    const fixture = create({ capacity: 5, available_slots: available }), root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.capacity-pill')?.textContent).toBe(status);
    expect(root.querySelector('.capacity-summary')?.getAttribute('data-capacity-state')).toBe(state);
    expect(root.querySelector('.room-capacity-value')?.textContent).toBe(label);
    expect(root.querySelector('.room-capacity-caption')?.textContent).toBe(caption);
    expect(root.querySelector<HTMLElement>('.capacity-fill')?.style.width).toBe(width);
    expect(root.querySelector('[role="meter"]')?.getAttribute('aria-valuenow')).toBe(String(5 - available));
    expect(root.querySelector('[role="meter"]')?.getAttribute('aria-label')).toBe('Occupied room slots');
    expect(root.querySelector('[role="meter"]')?.getAttribute('aria-valuemax')).toBe('5');
    fixture.destroy();
  });

  it('fills halfway for two active occupants in a four-slot room', () => {
    const fixture = create({ capacity: 4, leased_occupants: 2 }), root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLElement>('.capacity-fill')?.style.width).toBe('50%');
    expect(root.querySelector('[role="meter"]')?.getAttribute('aria-valuetext')).toBe('2 of 4 slots occupied on active leases; 2 slots available.');
    expect(root.querySelector('.room-capacity-value')?.textContent).toBe('2 / 4');
    fixture.destroy();
  });

  it('updates as active lease occupants change', () => {
    const fixture = create({ capacity: 5, leased_occupants: 0 });
    fixture.componentRef.setInput('room', { capacity: 5, leased_occupants: 5 }); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.capacity-pill').textContent).toBe('Full');
    expect(fixture.nativeElement.querySelector('.room-capacity-value').textContent).toBe('0 / 5');
    fixture.destroy();
  });

  it('does not show a vacant status or a misleading meter for missing capacity data', () => {
    const fixture = create({ capacity: 5 }), root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.capacity-pill')?.textContent).toBe('Updating');
    expect(root.querySelector('[role="meter"]')).toBeNull();
    expect(root.querySelector('.room-capacity-caption')?.textContent).toBe('Checking availability');
    fixture.destroy();
  });
});
