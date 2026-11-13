import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { AuthSessionService } from './auth-session.service';
import { User } from '../models';
import { routes } from '../app.routes';

const url = (path: string) => 'http://localhost:5000/api/auth/' + path;
const account = (role: User['role']) => ({ id: 1, role, full_name: 'Test user' }) as User;
const jwt = (idle = 1800, absolute = 28800, lifetime = 900, sid = 'session-one') => 'h.' + btoa(JSON.stringify({
  iat: Date.now() / 1000, exp: Date.now() / 1000 + lifetime, sid,
  idle_exp: Date.now() / 1000 + idle, session_exp: Date.now() / 1000 + absolute,
})).replace(/=/g, '') + '.s';
const settled = async () => { for (let i=0;i<8;i++) await Promise.resolve(); };

describe('Session renewal and inactivity', () => {
  let service: AuthSessionService, http: HttpTestingController;
  const navigate = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-11-10T02:00:00Z'));
    localStorage.clear(); sessionStorage.clear(); navigate.mockReset();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { url: '/dashboard?tab=payments', navigateByUrl: navigate } }] });
    service = TestBed.inject(AuthSessionService); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { http.verify(); TestBed.resetTestingModule(); vi.useRealTimers(); localStorage.clear(); sessionStorage.clear(); });
  const start = (role: User['role'] = 'tenant', token = jwt()) => { service.startSession(account(role), token); return token; };
  const flush = (path: string, role: User['role'] = 'tenant', token = jwt()) => http.expectOne(url(path)).flush({ user: account(role), accessToken: token });
  const flushLogout = () => http.expectOne(url('logout')).flush(null, { status: 204, statusText: 'No Content' });

  it.each(['tenant', 'owner', 'admin'] as const)('silently renews an active %s without navigation or losing context', async role => {
    const old = start(role);
    vi.advanceTimersByTime(14 * 60000);
    const req = http.expectOne(url('session'));
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({ user: account(role), accessToken: jwt(1800, 20000) }); await settled();
    expect(service.token()).not.toBe(old); expect(service.user()?.role).toBe(role);
    expect(navigate).not.toHaveBeenCalled(); expect(localStorage.getItem('bhms_token')).toBeNull();
    http.expectNone(url('activity'));
  });
  it('shares a single renewal between simultaneous requests', async () => {
    start(); const first = service.refreshSession(), second = service.refreshSession();
    expect(first).toBe(second); flush('session'); await Promise.all([first, second]);
  });
  it('warns two minutes before inactivity and only extends after Stay signed in', async () => {
    start('tenant', jwt(180)); vi.advanceTimersByTime(60000);
    expect(service.warning()?.seconds).toBe(120); http.expectNone(url('activity'));
    const staying = service.staySignedIn(); flush('activity'); await staying;
    expect(service.warning()).toBeNull(); expect(navigate).not.toHaveBeenCalled();
  });
  it('does not treat synthetic events, focus, or background renewal as activity', async () => {
    start(); document.dispatchEvent(new Event('pointerdown')); window.dispatchEvent(new Event('focus'));
    vi.advanceTimersByTime(60000); http.expectNone(url('activity'));
    const pending = service.refreshSession(); flush('session', 'tenant', jwt(1740, 28740)); await pending;
    http.expectNone(url('activity'));
  });
  it('throttles genuine interaction reports and sends the trailing interaction', async () => {
    start();
    const activity = service as unknown as { noteActivity(): void };
    for (let i=0;i<10;i++) activity.noteActivity();
    vi.advanceTimersByTime(29999); http.expectNone(url('activity'));
    vi.advanceTimersByTime(1); flush('activity'); await settled();
    vi.advanceTimersByTime(10000); activity.noteActivity();
    vi.advanceTimersByTime(20000); flush('activity'); await settled();
  });
  it.each(['tenant', 'owner', 'admin'] as const)('revokes an expired %s session and returns to login', async role => {
    start(role, jwt(5)); vi.advanceTimersByTime(5000);
    http.expectOne(url('session')).flush({}, { status: 401, statusText: 'Unauthorized' }); await settled();
    flushLogout(); await settled();
    expect(service.token()).toBe(''); expect(service.user()).toBeNull();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/auth/login', { replaceUrl: true });
    expect(service.returnAfterLogin('/dashboard')).toBe('/dashboard?tab=payments');
  });
  it('keeps a shared browser session alive if a different tab has been active', async () => {
    start('tenant', jwt(5)); vi.advanceTimersByTime(5000); flush('session'); await settled();
    expect(service.token()).not.toBe(''); expect(navigate).not.toHaveBeenCalled();
  });
  it('cannot extend the absolute session limit with activity', async () => {
    start('admin', jwt(1800, 120)); vi.advanceTimersByTime(1000);
    expect(service.warning()?.absolute).toBe(true);
    const pending = service.staySignedIn(); flush('activity', 'admin', jwt(1800, 28800)); await pending;
    vi.advanceTimersByTime(119000); flushLogout(); await settled();
    expect(service.token()).toBe(''); expect(navigate).toHaveBeenCalledTimes(1);
  });
  it('ignores a late renewal result from a previous sign-in', async () => {
    start(); const pending = service.refreshSession(); const rejected = expect(pending).rejects.toThrow('Session changed');
    const token = start('owner', jwt(1800, 28800, 900, 'different-session'));
    flush('session'); await rejected;
    expect(service.token()).toBe(token); expect(service.user()?.role).toBe('owner');
  });
  it('does not restore access from an in-flight renewal after logout', async () => {
    start(); const pending = service.refreshSession(); const rejected = expect(pending).rejects.toThrow('Session changed');
    const out = service.logout(); flushLogout(); await out;
    flush('session'); await rejected; expect(service.token()).toBe('');
  });
  it('does not sign out a user on a temporary network error', async () => {
    const token = start(); const pending = service.refreshSession(); const rejected = expect(pending).rejects.toBeTruthy();
    http.expectOne(url('session')).flush({}, { status: 503, statusText: 'Unavailable' }); await rejected;
    expect(service.token()).toBe(token); expect(navigate).not.toHaveBeenCalled();
    expect(service.sessionError()).toContain('Connection interrupted');
  });
  it('retains the warning and allows retry when Stay signed in fails', async () => {
    start('tenant', jwt(120)); vi.advanceTimersByTime(1000);
    const pending = service.staySignedIn();
    http.expectOne(url('activity')).error(new ProgressEvent('error')); await pending;
    expect(service.warning()).not.toBeNull(); expect(service.sessionError()).toContain('Could not extend');
    expect(service.continuing()).toBe(false);
  });
  it('handles sleeping tabs using the server session before resuming', async () => {
    start(); vi.setSystemTime(Date.now() + 31 * 60000); window.dispatchEvent(new Event('focus'));
    http.expectOne(url('session')).flush({}, { status: 401, statusText: 'Unauthorized' }); await settled(); flushLogout();
    expect(service.token()).toBe('');
  });
  it('synchronizes sign-out across browser tabs', () => {
    start(); window.dispatchEvent(new StorageEvent('storage', { key: 'kalirent_signed_out', newValue: 'signed-out' }));
    expect(service.token()).toBe(''); expect(navigate).toHaveBeenCalledTimes(1);
  });
  it('rejects external return URLs and prioritizes required owner onboarding', () => {
    sessionStorage.setItem('kalirent_return_page', '//attacker.example');
    expect(service.returnAfterLogin('/dashboard')).toBe('/dashboard');
    sessionStorage.setItem('kalirent_return_page', '/dashboard?tab=rooms');
    expect(service.returnAfterLogin('/owner-onboarding')).toBe('/owner-onboarding');
  });
  it('removes timers and activity listeners on teardown', () => {
    start(); TestBed.resetTestingModule(); vi.advanceTimersByTime(31 * 60000);
    expect(navigate).not.toHaveBeenCalled();
  });
});

describe('Expired route protection', () => {
  afterEach(() => { TestBed.resetTestingModule(); localStorage.clear(); });
  it.each(['tenant', 'owner', 'admin'] as const)('does not trust a stored %s token', role => {
    localStorage.setItem('bhms_user', JSON.stringify(account(role))); localStorage.setItem('bhms_token', 'expired');
    TestBed.configureTestingModule({ providers: [provideRouter([])] });
    const guard = routes.find(route => route.path === 'dashboard')!.canActivate![0] as Function;
    expect(TestBed.inject(Router).serializeUrl(TestBed.runInInjectionContext(() => guard()))).toBe('/auth/login');
  });
});
