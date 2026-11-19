import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SimpleChange, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

for(const role of ['owner','tenant','admin'] as const)describe(role+' dashboard automatic fetching',()=>{
  let dashboard:DashboardComponent,http:HttpTestingController;
  beforeEach(()=>{
    vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{queryParamMap:of({get:()=>null})}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:1,role,full_name:'Example',email:'example@test.invalid'};dashboard.token='token';http=TestBed.inject(HttpTestingController);dashboard.ngOnInit();
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();});
  const count=role==='owner'?7:role==='tenant'?6:2;
  const revision=(suffix='1')=>Object.fromEntries(['users','properties','rooms','leases','bookings','visits','payments','maintenance','rentReminders','billingDay'].map(key=>[key,suffix]));
  it('checks lightweight revisions, refreshes changed records and skips unchanged polls',()=>{
    vi.advanceTimersByTime(5000);const fingerprint=http.expectOne(req=>req.url.endsWith('/revision'));vi.advanceTimersByTime(5000);http.expectNone(()=>true);fingerprint.flush(revision());
    const first=http.match(()=>true);expect(first).toHaveLength(count);first.forEach(request=>request.flush([]));
    window.dispatchEvent(new Event('online'));http.expectOne(req=>req.url.endsWith('/revision')).flush(revision());http.expectNone(()=>true);
    window.dispatchEvent(new Event('online'));http.expectOne(req=>req.url.endsWith('/revision')).flush(revision('2'));const changed=http.match(()=>true);expect(changed).toHaveLength(count);changed.forEach(request=>request.flush([]));
    dashboard.ngOnDestroy();vi.advanceTimersByTime(10000);window.dispatchEvent(new Event('online'));http.expectNone(()=>true);
  });
  it('keeps an open editor and its pending response during silent renewal',()=>{
    const jwt=(exp:number)=>'h.'+btoa(JSON.stringify({sid:'current-session',sub:1,role,exp}))+'.s';
    dashboard.token=jwt(1);
    dashboard.showAddRoomCard.set(true); dashboard.roomForm.roomNumber='Draft room';
    const previous=dashboard.token; dashboard.token=jwt(2);
    dashboard.ngOnChanges({token:new SimpleChange(previous,dashboard.token,false)});
    expect(dashboard.showAddRoomCard()).toBe(true); expect(dashboard.roomForm.roomNumber).toBe('Draft room');
    http.expectNone(()=>true);
  });
  it('retries a lightweight revision check after a timeout',()=>{
    vi.advanceTimersByTime(5000);const stalled=http.expectOne(req=>req.url.endsWith('/revision'));vi.advanceTimersByTime(15000);expect(stalled.cancelled).toBe(true);
    http.expectOne(req=>req.url.endsWith('/revision')).flush(revision());http.match(()=>true).forEach(request=>request.flush([]));
    vi.advanceTimersByTime(5000);http.expectOne(req=>req.url.endsWith('/revision')).flush(revision());http.expectNone(()=>true);
  });
});
