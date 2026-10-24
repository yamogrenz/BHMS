import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { HomeComponent } from '../components/home/home.component';
import { TenantBrowseComponent } from '../components/tenant-browse/tenant-browse.component';
import { MessagingService } from './messaging.service';

const room = { id: 10, boarding_house_id: 1, room_number: '101', room_type: 'shared', monthly_rate: 1500,
  capacity: 5, available_slots: 4, leased_occupants: 1, is_furnished: true, status: 'available', image_urls: [] };
const fullRoom = { ...room, id: 11, room_number: '102', available_slots: 0, leased_occupants: 5 };

describe('Room capacity across public and tenant views', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.removeItem('bhms_rooms_cache');
    localStorage.removeItem('bhms_properties_cache');
    TestBed.configureTestingModule({ imports: [HomeComponent, TenantBrowseComponent], providers: [
      provideHttpClient(), provideHttpClientTesting(), { provide: Router, useValue: { navigate: vi.fn() } },
      { provide: MessagingService, useValue: {} },
    ] });
  });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });

  it('shows remaining slots on home cards and room details, including zero', () => {
    const fixture = TestBed.createComponent(HomeComponent), http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:5000/api/boarding-houses').flush([]);
    http.expectOne('http://localhost:5000/api/rooms').flush([room, fullRoom]);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const cards = root.querySelectorAll('.home-room-card');
    expect(cards[0].querySelector('.room-capacity-value')?.textContent).toContain('4 / 5');
    expect(cards[1].querySelector('.room-capacity-value')?.textContent).toContain('0 / 5');
    (cards[0] as HTMLElement).click(); fixture.detectChanges();
    expect(root.querySelector('.public-room-modal .room-capacity-value')?.textContent).toContain('4 / 5');
    expect(root.querySelector('.public-room-modal .room-capacity-caption')?.textContent).toBe('4 of 5 slots available');
    fixture.destroy();
  });

  it('shows tenant card and detail ratios and refreshes the open detail snapshot', () => {
    const fixture = TestBed.createComponent(TenantBrowseComponent), http = TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:5000/api/rooms').flush([room, fullRoom]); fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelectorAll('.room-card .room-capacity-value')[0].textContent).toContain('4 / 5');
    expect(root.querySelectorAll('.room-card .room-capacity-value')[1].textContent).toContain('0 / 5');
    root.querySelector<HTMLElement>('.room-card')!.click(); fixture.detectChanges();
    expect(root.querySelector('.detail-stats .room-capacity-value')?.textContent).toContain('4 / 5');
    fixture.componentInstance.load();
    http.expectOne('http://localhost:5000/api/rooms').flush([{ ...room, available_slots: 1, leased_occupants: 4 }]);
    fixture.detectChanges();
    expect(root.querySelector('.detail-stats .room-capacity-value')?.textContent).toContain('1 / 5');
    expect(fixture.componentInstance.selected()?.leased_occupants).toBe(4);
    fixture.destroy();
  });
  it('books for exactly one tenant without an occupant input',()=>{
    const fixture=TestBed.createComponent(TenantBrowseComponent),http=TestBed.inject(HttpTestingController);
    http.expectOne('http://localhost:5000/api/rooms').flush([room]);
    const component=fixture.componentInstance;component.book(room);fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[name="occupants"]')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('1 tenant');
    component.moveInDate='2026-11-01';component.leaseDurationType='open_ended';component.houseRulesAccepted=true;component.submitBooking();
    const request=http.expectOne('http://localhost:5000/api/bookings');expect(request.request.body.numberOfOccupants).toBe(1);request.flush({id:22});
    expect(component.bookingRoom()).toBeNull();fixture.destroy();
  });
});
