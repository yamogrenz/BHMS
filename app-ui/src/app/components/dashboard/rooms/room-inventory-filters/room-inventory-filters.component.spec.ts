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
  it('provides labelled search, availability, property, type and sort controls', () => {
    const fixture = create(), root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.filter-search-button')!.click();fixture.detectChanges();
    for (const name of ['inventorySearch','inventoryAvailability','inventoryProperty','inventoryType','inventorySort']) expect(root.querySelector(`[name="${name}"]`)).not.toBeNull();
    expect(root.textContent).toContain('Single Room'); expect(root.textContent).toContain('Bedspace'); expect(root.textContent).toContain('Double Room'); expect(root.textContent).toContain('Cozy House');
    expect(root.querySelector('.room-filter-count')?.textContent).toContain('1 of 1 rooms'); expect(root.querySelector('.room-filter-clear,.filter-reset')).toBeNull(); fixture.destroy();
  });
  it('filters immediately and resets all controls together', () => {
    const fixture = create(), component = fixture.componentInstance;
    component.set('availability','full'); fixture.detectChanges(); expect(component.resultCount()).toBe(0);
    component.set('property','2'); fixture.detectChanges(); expect(component.activeCount()).toBe(2);
    component.set('sort','price-desc'); fixture.detectChanges(); component.reset(); fixture.detectChanges();
    expect(component.filters()).toEqual(defaultRoomInventoryFilters()); expect(component.resultCount()).toBe(1); fixture.destroy();
  });
  it('keeps user-selected property options stable when records refresh', () => {
    const fixture = create(), component = fixture.componentInstance;
    component.set('property','1'); fixture.detectChanges();
    fixture.componentRef.setInput('rooms',[]); fixture.detectChanges();
    expect(component.filters().property).toBe('1');
    fixture.componentRef.setInput('properties',[{ id:1,name:'Cozy House' }]); fixture.detectChanges(); expect(component.propertyOptions()).toEqual([{ id:'1',name:'Cozy House' }]); fixture.destroy();
  });
});
