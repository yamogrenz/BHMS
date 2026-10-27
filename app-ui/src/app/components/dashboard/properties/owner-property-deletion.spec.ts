import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Owner property deletion confirmation',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const property = { id:1,name:'Cozy House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved' };
  const room = { id:1,boarding_house_id:1,room_number:'101',room_type:'single',monthly_rate:1500,capacity:2,status:'available' };
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),inboxError:signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:7,role:'owner',full_name:'Owner',email:'owner@example.com' }; dashboard.token = 'test-token'; http = TestBed.inject(HttpTestingController);
    dashboard.properties.set([property,{ ...property,id:2 }]); dashboard.rooms.set([room,{ ...room,id:2,boarding_house_id:2 }]);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.restoreAllMocks(); vi.useRealTimers(); });
  it('opens an in-app confirmation without browser prompts or HTTP writes',() => {
    const confirm = vi.spyOn(window,'confirm'); dashboard.deleteProperty(property);
    expect(dashboard.propertyPendingDelete()).toEqual(property); expect(dashboard.propertyPendingDelete()).not.toBe(property); expect(confirm).not.toHaveBeenCalled(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('cancels without deleting or changing records',() => {
    dashboard.deleteProperty(property); dashboard.cancelPropertyDelete(); dashboard.confirmPropertyDelete();
    expect(dashboard.propertyPendingDelete()).toBeNull(); expect(dashboard.properties()).toHaveLength(2); expect(http.match(() => true)).toHaveLength(0);
  });
  it('only sends one deletion after confirmation and prevents dismissing during the request',() => {
    vi.spyOn(dashboard,'load').mockImplementation(() => {}); dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); dashboard.confirmPropertyDelete(); dashboard.cancelPropertyDelete();
    expect(dashboard.deletingProperty()).toBe(true); expect(dashboard.propertyPendingDelete()).not.toBeNull();
    const request = http.expectOne('http://localhost:5000/api/boarding-houses/1'); expect(request.request.method).toBe('DELETE'); expect(request.request.headers.get('Authorization')).toBe('Bearer test-token'); request.flush(null,{ status:204,statusText:'No Content' });
    expect(dashboard.propertyPendingDelete()).toBeNull(); expect(dashboard.deletingProperty()).toBe(false); expect(dashboard.properties().map(p => p.id)).toEqual([2]); expect(dashboard.rooms().map(r => r.id)).toEqual([2]); expect(dashboard.notice()).toContain('Cozy House'); expect(dashboard.dashboardAlerts()).toEqual([]);
  });
  it('preserves linked records and shows a safe inline error after a failed deletion',() => {
    dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); http.expectOne('http://localhost:5000/api/boarding-houses/1').flush({ message:'update or delete violates foreign key constraint bookings_room_id_fkey' },{ status:500,statusText:'Server error' });
    expect(dashboard.propertyDeleteError()).toContain('linked to existing records'); expect(dashboard.propertyDeleteError()).not.toContain('fkey'); expect(dashboard.deletingProperty()).toBe(false); expect(dashboard.propertyPendingDelete()).not.toBeNull(); expect(dashboard.properties()).toHaveLength(2); expect(dashboard.rooms()).toHaveLength(2);
  });
  it('supports retrying a failed request and clearing the error on cancel',() => {
    dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); http.expectOne('http://localhost:5000/api/boarding-houses/1').flush({ message:'Service details' },{ status:503,statusText:'Unavailable' }); expect(dashboard.propertyDeleteError()).toBe('Could not delete this property. Please try again.');
    dashboard.confirmPropertyDelete(); expect(dashboard.propertyDeleteError()).toBe(''); http.expectOne('http://localhost:5000/api/boarding-houses/1').flush({ message:'Not your property.' },{ status:403,statusText:'Forbidden' }); expect(dashboard.propertyDeleteError()).toBe('Not your property.'); dashboard.cancelPropertyDelete(); expect(dashboard.propertyDeleteError()).toBe('');
  });
  it('closes with Escape without issuing a delete',() => { dashboard.deleteProperty(property); dashboard.onNavigationEscape(); expect(dashboard.propertyPendingDelete()).toBeNull(); expect(http.match(() => true)).toHaveLength(0); });
  it('does not offer the owner deletion flow to tenants or guests',() => {
    for (const role of ['tenant','guest'] as const) { dashboard.user = { ...dashboard.user,role }; dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); expect(dashboard.propertyPendingDelete()).toBeNull(); } expect(http.match(() => true)).toHaveLength(0);
  });
  it('ignores a late success after the session changes',() => {
    dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); const request = http.expectOne('http://localhost:5000/api/boarding-houses/1'); dashboard.token = ''; dashboard.ngOnChanges({ token:{ previousValue:'test-token',currentValue:'',firstChange:false,isFirstChange:() => false } }); request.flush(null,{ status:204,statusText:'No Content' });
    expect(dashboard.propertyPendingDelete()).toBeNull(); expect(dashboard.deletingProperty()).toBe(false); expect(dashboard.properties()).toHaveLength(2); expect(dashboard.notice()).toBe('');
  });
  it('does not restore deleted properties or rooms from an older polling response',() => {
    dashboard.load(); const oldRequests = http.match(() => true); vi.spyOn(dashboard,'load').mockImplementation(() => {}); dashboard.deleteProperty(property); dashboard.confirmPropertyDelete(); http.expectOne('http://localhost:5000/api/boarding-houses/1').flush(null,{ status:204,statusText:'No Content' });
    for (const request of oldRequests) request.flush(request.request.url.includes('/boarding-houses') ? [property] : request.request.url.includes('/rooms') ? [room] : []);
    expect(dashboard.properties().map(p => p.id)).toEqual([2]); expect(dashboard.rooms().map(r => r.id)).toEqual([2]);
  });
});
