import { TestBed } from '@angular/core/testing';
import { RoomInventoryFiltersComponent } from './room-inventory-filters.component';
import { defaultRoomInventoryFilters } from './room-inventory-filters';

describe('Room filter controls', () => {
  const create = () => {
    const fixture = TestBed.createComponent(RoomInventoryFiltersComponent);
    fixture.componentRef.setInput('rooms', [{ id: 1, boarding_house_id: 1, boarding_house_name: 'Cozy House', room_number: '101', room_type: 'single', capacity: 5, available_slots: 2, monthly_rate: 5000 }]);
    fixture.componentRef.setInput('filters', defaultRoomInventoryFilters());
    fixture.componentInstance.filtersChange.subscribe(filters => fixture.componentRef.setInput('filters', filters));
    fixture.detectChanges(); return fixture;
  };
  it('provides labelled search, availability, property, type, slot and sort controls', () => {
    const fixture = create(), root = fixture.nativeElement as HTMLElement;
    for (const name of ['inventorySearch','inventoryAvailability','inventoryProperty','inventoryType','inventoryMinSlots','inventorySort']) expect(root.querySelector(`[name="${name}"]`)).not.toBeNull();
    expect(root.textContent).toContain('Single Room'); expect(root.textContent).toContain('Bedspace'); expect(root.textContent).toContain('Double Room'); expect(root.textContent).toContain('Cozy House');
    expect(root.querySelector('.room-filter-count')?.textContent).toContain('1 of 1 rooms'); fixture.destroy();
  });
  it('keeps price handles from crossing and permits resetting the numeric bounds', () => {
    const fixture = create(), component = fixture.componentInstance;
    component.setPrice('minRate', 1000); fixture.detectChanges();
    component.setPrice('maxRate', 500); fixture.detectChanges(); expect(component.filters().maxRate).toBe(1000);
    component.setPrice('minRate', 4000); fixture.detectChanges(); expect(component.filters().minRate).toBe(1000);
    component.setPrice('minRate', ''); fixture.detectChanges(); expect(component.filters().minRate).toBeNull();
    component.setPrice('maxRate', ''); fixture.detectChanges(); expect(component.filters().maxRate).toBeNull();
    expect(component.lowerPercent()).toBe(0); expect(component.upperPercent()).toBe(100); fixture.destroy();
  });
  it('filters immediately and resets all controls together', () => {
    const fixture = create(), component = fixture.componentInstance;
    component.set('availability','full'); fixture.detectChanges(); expect(component.resultCount()).toBe(0);
    component.set('freeWifi',true); fixture.detectChanges(); expect(component.activeCount()).toBe(2);
    component.set('sort','price-desc'); fixture.detectChanges(); component.reset(); fixture.detectChanges();
    expect(component.filters()).toEqual(defaultRoomInventoryFilters()); expect(component.resultCount()).toBe(1); fixture.destroy();
  });
  it('keeps user-selected bounds and property options stable when records refresh', () => {
    const fixture = create(), component = fixture.componentInstance;
    component.setPrice('maxRate',4000); fixture.detectChanges();
    fixture.componentRef.setInput('rooms',[]); fixture.detectChanges();
    expect(component.priceCeiling()).toBe(4000); expect(component.upperPrice()).toBe(4000);
    fixture.componentRef.setInput('properties',[{ id:1,name:'Cozy House' }]); fixture.detectChanges(); expect(component.propertyOptions()).toEqual([{ id:'1',name:'Cozy House' }]); fixture.destroy();
  });
});
