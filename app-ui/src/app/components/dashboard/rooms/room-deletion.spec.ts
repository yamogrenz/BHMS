import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Protected owner room deletion',()=>{
  let dashboard:DashboardComponent,http:HttpTestingController;
  const room={id:10,boarding_house_id:1,boarding_house_name:'Garden House',room_number:'101',room_type:'single',monthly_rate:1500,capacity:1,available_slots:1,leased_occupants:0,status:'available'};
  const allowed={canDelete:true,occupants:0,linkedRecordCounts:{bookings:0,leases:0}};
  beforeEach(()=>{
    vi.useFakeTimers();
    TestBed.configureTestingModule({imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{queryParamMap:of(convertToParamMap({tab:'rooms'}))}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:7,role:'owner',full_name:'Owner',email:'owner@example.com'};dashboard.token='test-token';dashboard.rooms.set([room]);http=TestBed.inject(HttpTestingController);
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();});
  function open(check=allowed){dashboard.requestRoomDelete(room);const request=http.expectOne('http://localhost:5000/api/rooms/10/deletion-check');expect(request.request.method).toBe('GET');request.flush(check);}
  it('checks the server before allowing deletion, without modifying records',()=>{
    dashboard.requestRoomDelete(room);dashboard.confirmRoomDelete();expect(dashboard.checkingRoomDelete()).toBe(true);expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
    http.expectOne('http://localhost:5000/api/rooms/10/deletion-check').flush(allowed);expect(dashboard.roomDeleteCheck()?.canDelete).toBe(true);expect(dashboard.rooms()).toHaveLength(1);
  });
  it('blocks vacant rooms that still have linked history',()=>{
    open({canDelete:false,occupants:0,linkedRecordCounts:{bookings:3,leases:1}});dashboard.confirmRoomDelete();
    expect(dashboard.roomDeleteLinks()).toEqual([{label:'bookings',count:3},{label:'leases',count:1}]);expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);expect(dashboard.rooms()).toHaveLength(1);
  });
  it('does not delete occupied rooms, even if an inconsistent check claims deletion is allowed',()=>{
    open({...allowed,occupants:1});dashboard.confirmRoomDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
  });
  it('sends one confirmed deletion and updates the list only after success',()=>{
    vi.spyOn(dashboard,'load').mockImplementation(()=>{});open();dashboard.confirmRoomDelete();dashboard.confirmRoomDelete();dashboard.cancelRoomDelete();
    expect(dashboard.deletingRoom()).toBe(true);expect(dashboard.roomPendingDelete()).not.toBeNull();expect(dashboard.rooms()).toHaveLength(1);
    const request=http.expectOne('http://localhost:5000/api/rooms/10');expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');request.flush(null,{status:204,statusText:'No Content'});
    expect(dashboard.roomPendingDelete()).toBeNull();expect(dashboard.rooms()).toHaveLength(0);expect(dashboard.roomSuccessMessage()).toContain('deleted');
  });
  it('presents newly linked records when the final server check blocks deletion',()=>{
    open();dashboard.confirmRoomDelete();http.expectOne('http://localhost:5000/api/rooms/10').flush({code:'ROOM_HAS_LINKED_RECORDS',occupants:0,linkedRecordCounts:{'visit requests':1}},{status:409,statusText:'Conflict'});
    expect(dashboard.roomDeleteCheck()?.canDelete).toBe(false);expect(dashboard.roomDeleteLinks()).toEqual([{label:'visit requests',count:1}]);expect(dashboard.roomDeleteError()).toContain('cannot be deleted');expect(dashboard.rooms()).toHaveLength(1);dashboard.confirmRoomDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
  });
  it('fails closed on check errors and can retry the check',()=>{
    dashboard.requestRoomDelete(room);http.expectOne('http://localhost:5000/api/rooms/10/deletion-check').flush({message:'SQL details'},{status:503,statusText:'Unavailable'});
    expect(dashboard.roomDeleteError()).not.toContain('SQL');dashboard.confirmRoomDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
    dashboard.checkRoomDeletion();http.expectOne('http://localhost:5000/api/rooms/10/deletion-check').flush(allowed);expect(dashboard.roomDeleteCheck()?.canDelete).toBe(true);expect(dashboard.roomDeleteError()).toBe('');
  });
  it('ignores late preflight results after Escape closes the card',()=>{
    dashboard.requestRoomDelete(room);const request=http.expectOne('http://localhost:5000/api/rooms/10/deletion-check');dashboard.onNavigationEscape();request.flush(allowed);
    expect(dashboard.roomPendingDelete()).toBeNull();expect(dashboard.roomDeleteCheck()).toBeNull();expect(dashboard.checkingRoomDelete()).toBe(false);
  });
  it('ignores late deletion results after changing accounts',()=>{
    open();dashboard.confirmRoomDelete();const request=http.expectOne('http://localhost:5000/api/rooms/10');dashboard.token='';dashboard.ngOnChanges({token:{previousValue:'test-token',currentValue:'',firstChange:false,isFirstChange:()=>false}});request.flush(null,{status:204,statusText:'No Content'});
    expect(dashboard.roomPendingDelete()).toBeNull();expect(dashboard.deletingRoom()).toBe(false);expect(dashboard.rooms()).toHaveLength(1);expect(dashboard.roomSuccessMessage()).toBe('');
  });
  it('does not restore a deleted room from an older polling response',()=>{
    dashboard.load();const old=http.match(()=>true);vi.spyOn(dashboard,'load').mockImplementation(()=>{});open();dashboard.confirmRoomDelete();http.expectOne('http://localhost:5000/api/rooms/10').flush(null,{status:204,statusText:'No Content'});
    for(const request of old)request.flush(request.request.url.includes('/rooms') ? [room] : []);expect(dashboard.rooms()).toHaveLength(0);
  });
  it('does not offer the owner flow to tenants',()=>{
    dashboard.user={...dashboard.user,role:'tenant'};dashboard.requestRoomDelete(room);expect(dashboard.roomPendingDelete()).toBeNull();expect(http.match(()=>true)).toHaveLength(0);
  });
  it('renders a compact message card with linked counts and no delete action',async()=>{
    await TestBed.compileComponents();const fixture=TestBed.createComponent(DashboardComponent);fixture.componentRef.setInput('user',{id:7,role:'owner',full_name:'Owner',email:'owner@example.com'});fixture.detectChanges();
    const component=fixture.componentInstance;component.token='test-token';component.requestRoomDelete(room);http.expectOne('http://localhost:5000/api/rooms/10/deletion-check').flush({canDelete:false,occupants:0,linkedRecordCounts:{bookings:2,'maintenance requests':1}});fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement;expect(root.querySelector('#delete-room-title')?.textContent).toBe('Room cannot be deleted');expect(root.querySelector('.room-delete-blocked')?.textContent).toContain('vacant');expect(root.querySelector('.room-delete-links')?.textContent).toContain('Bookings');expect(root.querySelector('.room-delete-confirm')).toBeNull();expect(root.querySelector('.app-shell')?.hasAttribute('inert')).toBe(true);
    expect(root.querySelector('.delete-room-close')).toBeNull();expect(root.querySelector('.room-delete-footer')).toBeNull();root.querySelector<HTMLButtonElement>('.room-delete-blocked-close')!.click();fixture.detectChanges();expect(root.querySelector('.delete-room-confirmation')).toBeNull();fixture.destroy();
  });
});
