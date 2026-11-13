import { TestBed } from '@angular/core/testing';
import { provideHttpClient, HttpHeaders } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { DashboardRefreshService } from './dashboard-refresh.service';
import { UserDirectoryService } from './user-directory.service';
import { ServerNotificationsService } from './server-notifications.service';
import { AuthSessionService } from './auth-session.service';
import { RecordActivityService } from './record-activity.service';
import { printAcknowledgment } from '../components/room-payments/payment-acknowledgment';

describe('System improvements', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });
  it('acknowledges sidebar arrivals separately from bell read state', () => {
    const activity = TestBed.inject(RecordActivityService),
      read = vi.fn();
    activity.restore('owner:7');
    activity.applyRemote(
      [
        {
          id: 42,
          message: 'New request',
          tab: 'bookings',
          createdAt: new Date().toISOString(),
          read: false,
          target: { type: 'booking', recordId: 4 },
        },
      ],
      read,
    );
    expect(activity.sidebarCount('bookings')).toBe(1);
    activity.seeTab('bookings');
    expect(activity.sidebarCount('bookings')).toBe(0);
    expect(activity.isNew('booking', 4)).toBe(true);
    expect(read).not.toHaveBeenCalled();
    activity.open('booking', 4);
    expect(read).toHaveBeenCalledWith([42]);
  });
  it('refreshes changed resources and skips unchanged payloads', () => {
    const service = TestBed.inject(DashboardRefreshService),
      refresh = vi.fn();
    service.poll('token', refresh);
    service.poll('token', refresh);
    http
      .expectOne((req) => req.url.endsWith('/revision'))
      .flush({ payments: 'a', billingDay: '2026-10-30' });
    expect([...refresh.mock.calls[0][0]]).toEqual([
      'payments',
      'billingDay',
      'rentReminders',
      'leases',
      'rooms',
    ]);
    refresh.mockClear();
    service.poll('token', refresh);
    http
      .expectOne((req) => req.url.endsWith('/revision'))
      .flush({ payments: 'a', billingDay: '2026-10-30' });
    expect(refresh).not.toHaveBeenCalled();
    service.poll('token', refresh);
    http
      .expectOne((req) => req.url.endsWith('/revision'))
      .flush({ payments: 'b', billingDay: '2026-10-30' });
    expect([...refresh.mock.calls[0][0]]).toEqual(['payments']);
  });
  it('loads bounded user directory pages without losing overview totals', () => {
    const service = TestBed.inject(UserDirectoryService),
      result = vi.fn();
    service.load('/directory', new HttpHeaders()).subscribe(result);
    http
      .expectOne((req) => req.params.get('page') === '1' && req.params.get('pageSize') === '100')
      .flush({ records: [{ id: 1 }], total: 101, page: 1, pageSize: 100 });
    expect(result).not.toHaveBeenCalled();
    http
      .expectOne((req) => req.params.get('page') === '2')
      .flush({ records: [{ id: 101 }], total: 101, page: 2, pageSize: 100 });
    expect(result).toHaveBeenCalledWith([{ id: 1 }, { id: 101 }]);
  });
  it('shares notification read state through the authenticated API and ignores old-account responses', () => {
    const token = signal('test-token'),
      user = signal({ id: 7, role: 'owner' }),
      applyRemote = vi.fn(),
      disconnectRemote = vi.fn();
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    TestBed.overrideProvider(AuthSessionService, { useValue: { token, user, ownerOnboarding: () => false } });
    TestBed.overrideProvider(RecordActivityService, {
      useValue: { restore: vi.fn(), applyRemote, disconnectRemote },
    });
    http = TestBed.inject(HttpTestingController);
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    TestBed.inject(ServerNotificationsService);
    TestBed.tick();
    const request = http.expectOne((req) => req.url.endsWith('/notifications'));
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    request.flush([{ id: 'server-1', read: false }]);
    applyRemote.mock.calls[0][1](['server-1']);
    http.expectOne((req) => req.url.endsWith('/notifications/read')).flush({ ok: true });
    window.dispatchEvent(new Event('online'));
    const stale = http.expectOne((req) => req.url.endsWith('/notifications'));
    token.set('');
    TestBed.tick();
    stale.flush([{ id: 'wrong-account' }]);
    expect(applyRemote).toHaveBeenCalledTimes(1);
    expect(disconnectRemote).toHaveBeenCalled();
  });
  it('prints owner-confirmed payment information as text, never untrusted markup', () => {
    const doc = document.implementation.createHTMLDocument(''),
      print = vi.fn();
    vi.spyOn(window, 'open').mockReturnValue({
      document: doc,
      focus: vi.fn(),
      print,
    } as unknown as Window);
    expect(
      printAcknowledgment({
        id: 1,
        amount: 1500,
        payment_for: 'rent',
        payment_status: 'paid',
        created_at: '2026-10-01',
        tenant_name: '<img src=x onerror=alert(1)>',
        boarding_house_name: 'Example Home',
      }),
    ).toBe(true);
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.body.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(doc.body.textContent).toContain('not a tax invoice');
    expect(print).toHaveBeenCalledOnce();
  });
});
