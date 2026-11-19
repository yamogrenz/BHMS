import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { of } from 'rxjs';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Owner overview source loading', () => {
  let dashboard: DashboardComponent, http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), {provide: Router, useValue: {navigate: vi.fn()}}, {provide: ActivatedRoute, useValue: {queryParamMap: of({get: () => null})}}, {provide: MessagingService, useValue: {unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('')}}] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = {id: 1, role: 'owner', full_name: 'Owner', email: 'owner@example.com'}; dashboard.token = 'test'; http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); });
  it('tracks actual request completion, empty successes, and errors independently', () => {
    dashboard.load(); const requests = http.match(() => true); expect(requests).toHaveLength(7);
    expect(requests.some(request => request.request.url.endsWith('/maintenance'))).toBe(true);
    expect(Object.values(dashboard.ownerOverviewSources()).every(state => state === 'loading')).toBe(true);
    for (const request of requests) { if (request.request.url.endsWith('/payments')) request.flush({message: 'Unavailable'}, {status: 503, statusText: 'Unavailable'}); else request.flush([]); }
    expect(dashboard.ownerOverviewSources()['payments']).toBe('error'); expect(dashboard.ownerOverviewSources()['leases']).toBe('ready'); expect(dashboard.notice()).toBe('');
  });
  it('never lets an older refresh overwrite newer financial records or ready states', () => {
    dashboard.load(); const old = http.match(() => true); dashboard.load(); const current = http.match(() => true);
    for (const request of current) request.flush(request.request.url.endsWith('/payments') ? [{id: 2, amount: 700}] : []);
    for (const request of old) request.flush(request.request.url.endsWith('/payments') ? [{id: 1, amount: 99999}] : []);
    expect(dashboard.payments().map(p => p.id)).toEqual([2]); expect(dashboard.ownerOverviewSources()['payments']).toBe('ready');
  });
  it('polls every five seconds, skips hidden pages and pending requests, and clears the timer on destroy', () => {
    vi.useFakeTimers();
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    try {
      dashboard.ngOnInit();
      vi.advanceTimersByTime(4999); expect(http.match(() => true)).toHaveLength(0);
      vi.advanceTimersByTime(1); const first = http.match(() => true); expect(first).toHaveLength(1); expect(first[0].request.url).toContain('/dashboard/revision');
      vi.advanceTimersByTime(5000); expect(http.match(() => true)).toHaveLength(0);
      first[0].flush({payments:'1'}); http.expectOne(request=>request.url.endsWith('/payments')).flush([]);
      visibility.mockReturnValue('hidden'); vi.advanceTimersByTime(5000); expect(http.match(() => true)).toHaveLength(0);
      visibility.mockReturnValue('visible'); vi.advanceTimersByTime(5000); const second = http.match(() => true); expect(second).toHaveLength(1); second[0].flush({payments:'1'}); http.expectNone(()=>true);
      dashboard.ngOnDestroy(); vi.advanceTimersByTime(10000); expect(http.match(() => true)).toHaveLength(0);
    } finally { visibility.mockRestore(); vi.useRealTimers(); }
  });
});
