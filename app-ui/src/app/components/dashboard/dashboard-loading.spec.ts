import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { DashboardComponent } from './dashboard.component';
import { MessagingService } from '../../services/messaging.service';
describe('Dashboard initial skeleton lifecycle', () => {
  let dashboard: DashboardComponent, http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: vi.fn() } },
        { provide: ActivatedRoute, useValue: {} },
        {
          provide: MessagingService,
          useValue: {
            conversations: signal([]),
            unreadCount: signal(0),
            loading: signal(false),
            inboxError: signal(''),
          },
        },
      ],
    });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent());
    dashboard.user = { id: 1, role: 'owner', full_name: 'Owner', email: 'owner@example.test' };
    dashboard.token = 'test';
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    dashboard.ngOnDestroy();
    http.verify();
    vi.useRealTimers();
  });
  it('keeps a slow initial request visible beyond the old 350ms delay, then settles on success', () => {
    vi.useFakeTimers();
    dashboard.page.set('rooms');
    dashboard.load();
    const requests = http.match(() => true);
    for (const r of requests.filter((r) => !r.request.url.endsWith('/rooms/mine'))) r.flush([]);
    vi.advanceTimersByTime(1000);
    expect(dashboard.initialPageLoading()).toBe(true);
    requests.find((r) => r.request.url.endsWith('/rooms/mine'))!.flush([]);
    expect(dashboard.initialPageLoading()).toBe(false);
  });
  it('releases initial skeletons on failure and on timeout', () => {
    vi.useFakeTimers();
    dashboard.page.set('rooms');
    dashboard.load();
    const requests = http.match(() => true);
    for (const r of requests.filter((r) => !r.request.url.endsWith('/rooms/mine'))) r.flush([]);
    vi.advanceTimersByTime(15001);
    expect(dashboard.initialPageLoading()).toBe(false);
    expect(dashboard.notice()).toContain('Could not load');
  });
  it('preserves the loaded page during refresh and waits for overlapping first requests', () => {
    dashboard.page.set('rooms');
    dashboard.load();
    const older = http.match(() => true);
    dashboard.load();
    const current = http.match(() => true);
    for (const r of older) r.flush([]);
    expect(dashboard.initialPageLoading()).toBe(true);
    for (const r of current) r.flush([]);
    expect(dashboard.initialPageLoading()).toBe(false);
    dashboard.load(new Set(['rooms']));
    expect(dashboard.initialPageLoading()).toBe(false);
    http.expectOne((r) => r.url.endsWith('/rooms/mine')).flush([]);
  });
  it('waits for every initial overview source and does not wait for unrelated pages', () => {
    dashboard.page.set('overview');
    dashboard.load();
    const requests = http.match(() => true),
      room = requests.find((r) => r.request.url.endsWith('/rooms/mine'))!;
    for (const r of requests.filter((r) => r !== room)) r.flush([]);
    expect(dashboard.initialPageLoading()).toBe(true);
    dashboard.page.set('bookings');
    expect(dashboard.initialPageLoading()).toBe(false);
    room.flush({ message: 'Unavailable' }, { status: 503, statusText: 'Unavailable' });
    dashboard.page.set('overview');
    expect(dashboard.initialPageLoading()).toBe(false);
  });
});
