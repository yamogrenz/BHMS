import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

for(const role of ['owner','tenant','admin'] as const)describe(role+' dashboard automatic fetching',()=>{
  let dashboard:DashboardComponent,http:HttpTestingController;
  beforeEach(()=>{
    vi.useFakeTimers();vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{queryParamMap:of({get:()=>null})}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),inboxError:signal('')}}]});
    dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:1,role,full_name:'Example',email:'example@test.invalid'};dashboard.token='token';http=TestBed.inject(HttpTestingController);dashboard.ngOnInit();
  });
  afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();});
  const count=role==='owner'?7:role==='tenant'?5:2;
  it('fetches on a timer, waits for pending data and refreshes again on reconnect',()=>{
    vi.advanceTimersByTime(5000);const first=http.match(()=>true);expect(first).toHaveLength(count);
    vi.advanceTimersByTime(5000);http.expectNone(()=>true);first.forEach(request=>request.flush([]));
    window.dispatchEvent(new Event('online'));const second=http.match(()=>true);expect(second).toHaveLength(count);second.forEach(request=>request.flush([]));
    dashboard.ngOnDestroy();vi.advanceTimersByTime(10000);window.dispatchEvent(new Event('online'));http.expectNone(()=>true);
  });
  it('automatically retries after a stalled API request times out',()=>{
    vi.advanceTimersByTime(5000);const first=http.match(()=>true);expect(first).toHaveLength(count);
    vi.advanceTimersByTime(20000);expect(first.every(request=>request.cancelled)).toBe(true);
    const retry=http.match(()=>true);expect(retry).toHaveLength(count);retry.forEach(request=>request.flush([]));
    vi.advanceTimersByTime(5000);const next=http.match(()=>true);expect(next).toHaveLength(count);next.forEach(request=>request.flush([]));
  });
});
