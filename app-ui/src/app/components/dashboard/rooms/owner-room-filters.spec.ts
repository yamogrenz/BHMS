import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';
import { defaultRoomInventoryFilters } from './room-inventory-filters/room-inventory-filters';

describe('Owner room filters integration', () => {
  const owner = { id: 1, role: 'owner' as const, full_name: 'Owner', email: 'owner@example.com' };
  const rooms = [
    { id: 1, boarding_house_id: 1, boarding_house_name: 'Main', room_number: '101', room_type: 'single', monthly_rate: 1500, capacity: 2, available_slots: 0, leased_occupants: 2, status: 'available' },
    { id: 2, boarding_house_id: 2, boarding_house_name: 'Branch', room_number: '202', room_type: 'bedspace', monthly_rate: 1000, capacity: 5, available_slots: 5, leased_occupants: 0, status: 'available' },
  ];
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ tab: 'rooms' })) } },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), inboxError: signal('') } },
    ] });
  });
  beforeEach(async () => { await TestBed.compileComponents(); });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });
  const create = async () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user', owner); fixture.detectChanges();
    fixture.componentInstance.rooms.set(rooms); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges(); return fixture;
  };

  it('places owner-only filters above records and preserves record details/actions in either view', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('app-room-inventory-filters')?.compareDocumentPosition(root.querySelector('.owner-room-grid')!)! & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    dashboard.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), search: '202' }); fixture.detectChanges();
    expect(root.querySelectorAll('.owner-room-card')).toHaveLength(1);
    dashboard.setOwnerRecordView('rooms','list'); fixture.detectChanges(); expect(root.querySelector('.owner-room-card .room-edit')).not.toBeNull();
    root.querySelector<HTMLElement>('.owner-room-card')!.click(); fixture.detectChanges(); expect(dashboard.selectedRoom()?.id).toBe(2);
    expect(TestBed.inject(HttpTestingController).match(() => true)).toHaveLength(0); fixture.destroy();
  });
  it('keeps the selected filters while occupancy and results refresh', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance;
    dashboard.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), availability: 'vacant' }); fixture.detectChanges(); expect(dashboard.filteredOwnerRooms().map(room => room.id)).toEqual([2]);
    dashboard.rooms.set(rooms.map(room => ({ ...room, available_slots: room.capacity, leased_occupants: 0 }))); fixture.detectChanges();
    expect(dashboard.filteredOwnerRooms()).toHaveLength(2); expect(dashboard.ownerRoomFilters().availability).toBe('vacant'); fixture.destroy();
  });
  it('offers a one-click reset for no matches, without confusing it with no inventory', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    dashboard.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), search: 'not a room' }); fixture.detectChanges();
    expect(root.querySelector('.owner-room-empty')?.textContent).toContain('No matching rooms');
    root.querySelector<HTMLButtonElement>('.owner-room-empty button')!.click(); fixture.detectChanges(); expect(root.querySelectorAll('.owner-room-card')).toHaveLength(2);
    dashboard.rooms.set([]); fixture.detectChanges(); expect(root.querySelector('.owner-room-empty')?.textContent).toContain('No rooms yet'); fixture.destroy();
  });
  it('clears filters when the signed-in owner changes', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance;
    dashboard.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), property: '1', freeWifi: true });
    fixture.componentRef.setInput('user', { ...owner, id: 2 }); fixture.detectChanges(); expect(dashboard.ownerRoomFilters()).toEqual(defaultRoomInventoryFilters()); fixture.destroy();
  });
  it('opens Manage rooms with only the clicked property selected and clears unrelated filters', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    const properties = [1,2].map(id => ({ id, name: id === 1 ? 'Main' : 'Branch', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'approved' }));
    dashboard.properties.set(properties); dashboard.page.set('properties');
    dashboard.setOwnerRoomFilters({ ...defaultRoomInventoryFilters(), search: 'old search', availability: 'full', minSlots: 3, freeWifi: true }); fixture.detectChanges();
    root.querySelectorAll<HTMLButtonElement>('.manage-rooms-button')[1].click(); fixture.detectChanges();
    expect(dashboard.ownerRoomFilters()).toEqual({ ...defaultRoomInventoryFilters(), property: '2' });
    expect(TestBed.inject(Router).navigate).toHaveBeenCalledWith([], expect.objectContaining({ queryParams: { tab: 'rooms' } }));
    expect(dashboard.selectedProperty()).toBeNull();
    dashboard.page.set('rooms'); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
    expect(root.querySelectorAll('.owner-room-card')).toHaveLength(1);
    expect(root.querySelector('.owner-room-card h4')?.textContent).toContain('202');
    await Promise.resolve(); fixture.detectChanges();
    expect(root.querySelector<HTMLSelectElement>('[name="inventoryProperty"]')?.value).toBe('2');
    fixture.destroy();
  });
  it('does not show another property’s rooms when the selected property has none', async () => {
    const fixture = await create(), dashboard = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    dashboard.managePropertyRooms({ id: 3, name: 'Empty property', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', status: 'approved' }); fixture.detectChanges();
    expect(root.querySelectorAll('.owner-room-card')).toHaveLength(0);
    expect(dashboard.ownerRoomFilters().property).toBe('3');
    dashboard.setOwnerRoomFilters(defaultRoomInventoryFilters()); fixture.detectChanges(); expect(root.querySelectorAll('.owner-room-card')).toHaveLength(2); fixture.destroy();
  });
});
