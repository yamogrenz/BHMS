import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from './dashboard.component';
import { MessagingService } from '../../services/messaging.service';

describe('Owner room details',() => {
  const room = { id:10,boarding_house_id:1,boarding_house_name:'Cozy House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,available_slots:1,leased_occupants:1,status:'available',description:'Furnished room.\nA complete description with all important room information.',image_urls:['/uploads/one.jpg','/uploads/two.jpg'] };
  beforeEach(() => {
    vi.useFakeTimers(); TestBed.configureTestingModule({ imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{ queryParamMap:of(convertToParamMap({ tab:'rooms' })) } },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),inboxError:signal('') } }] });
  });
  beforeEach(async () => { await TestBed.compileComponents(); });
  afterEach(() => { TestBed.inject(HttpTestingController).verify(); vi.useRealTimers(); });
  const create = () => {
    const fixture = TestBed.createComponent(DashboardComponent); fixture.componentRef.setInput('user',{ id:1,role:'owner',full_name:'Owner',email:'owner@example.com' }); fixture.detectChanges(); fixture.componentInstance.rooms.set([room]); fixture.detectChanges(); return fixture;
  };
  it('opens a labelled dialog with every room fact, full description and contained content region',() => {
    const fixture = create(),root = fixture.nativeElement as HTMLElement; root.querySelector<HTMLElement>('.owner-room-card')!.click(); fixture.detectChanges(); vi.runOnlyPendingTimers();
    const dialog = root.querySelector('.owner-room-details')!; expect(dialog.getAttribute('role')).toBe('dialog'); expect(dialog.getAttribute('aria-labelledby')).toBe('room-details-title'); expect(dialog.textContent).toContain('Single · 101'); expect(dialog.textContent).toContain('Cozy House'); expect(dialog.textContent).toContain('1,500'); expect(dialog.textContent).toContain('1 / 2'); expect(dialog.textContent).toContain('Available'); expect(dialog.textContent).toContain(room.description); expect(dialog.querySelector('.room-detail-content')?.getAttribute('role')).toBe('region'); expect(root.querySelector('.app-shell')?.hasAttribute('inert')).toBe(true); fixture.destroy();
  });
  it('cycles all photos without losing room information',() => {
    const fixture = create(),dashboard = fixture.componentInstance; dashboard.viewRoom(room); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.room-gallery .next')!.click(); fixture.detectChanges(); expect(dashboard.roomPhotoIndex()).toBe(1); expect(root.querySelector('.room-gallery img')?.getAttribute('src')).toContain('two.jpg'); root.querySelector<HTMLButtonElement>('.room-gallery .next')!.click(); fixture.detectChanges(); expect(dashboard.roomPhotoIndex()).toBe(0); fixture.destroy();
  });
  it('keeps the owner card and open details in sync when lease occupancy refreshes',() => {
    const fixture = create(),dashboard = fixture.componentInstance,root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.owner-room-card .room-capacity-value')?.textContent).toContain('1 / 2');
    dashboard.viewRoom(room); fixture.detectChanges();
    dashboard['setData']('rooms',[{ ...room,available_slots:0,leased_occupants:2 }]); fixture.detectChanges();
    expect(root.querySelector('.owner-room-card .room-capacity-value')?.textContent).toContain('0 / 2');
    expect(root.querySelector('.owner-room-details .room-capacity-value')?.textContent).toContain('0 / 2');
    expect(root.querySelector('.owner-room-details .room-capacity-caption')?.textContent).toBe('0 slots available');
    fixture.destroy();
  });
  it('provides an honest empty photo state and description fallback',() => {
    const fixture = create(); fixture.componentInstance.viewRoom({ ...room,image_urls:[],description:'' }); fixture.detectChanges(); const root = fixture.nativeElement as HTMLElement; expect(root.querySelector('.room-gallery-empty')?.textContent).toContain('No room photos'); expect(root.querySelector('.room-detail-description')?.textContent).toContain('No room description added yet.'); expect(root.querySelector('.gallery-arrow')).toBeNull(); fixture.destroy();
  });
  it('opens the existing editor and delete confirmation without issuing writes',() => {
    const fixture = create(),dashboard = fixture.componentInstance,root = fixture.nativeElement as HTMLElement;
    dashboard.viewRoom(room); fixture.detectChanges(); root.querySelector<HTMLButtonElement>('.room-detail-actions .room-edit')!.click(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect(dashboard.editingRoom()?.id).toBe(room.id); dashboard.closeRoomEditor(); dashboard.viewRoom(room); fixture.detectChanges(); root.querySelector<HTMLButtonElement>('.room-detail-actions .reject')!.click(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect(dashboard.roomPendingDelete()?.id).toBe(room.id); expect(TestBed.inject(HttpTestingController).match(() => true)).toHaveLength(0); fixture.destroy();
  });
  it('closes on Escape and clears the selected room when the session changes',() => {
    const fixture = create(),dashboard = fixture.componentInstance; dashboard.viewRoom(room); fixture.detectChanges(); dashboard.onNavigationEscape(); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); expect((fixture.nativeElement as HTMLElement).querySelector('.app-shell')?.hasAttribute('inert')).toBe(false);
    dashboard.viewRoom(room); fixture.componentRef.setInput('user',{ id:2,role:'owner',full_name:'Other owner',email:'other@example.com' }); fixture.detectChanges(); expect(dashboard.selectedRoom()).toBeNull(); fixture.destroy();
  });
});
