import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthSessionService } from './auth-session.service';

describe('Shared sign-out lifecycle', () => {
  let s: AuthSessionService, http: HttpTestingController;
  const navigate = vi.fn(), api = 'http://localhost:5000/api/auth/';
  const user = { id: 1, role: 'tenant' as const, full_name: 'Test tenant', email: 'tenant@example.test' };
  beforeEach(() => {
    vi.useFakeTimers(); navigate.mockReset().mockResolvedValue(true);
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigateByUrl: navigate } }] });
    s = TestBed.inject(AuthSessionService); http = TestBed.inject(HttpTestingController); s.startSession(user, 'test-token');
  });
  afterEach(() => { http.verify(); TestBed.resetTestingModule(); vi.useRealTimers(); });
  it('covers all roles immediately, deduplicates requests and waits for navigation before uncovering', async () => {
    let resolve!: (value: boolean) => void; navigate.mockReturnValue(new Promise<boolean>(done => resolve = done));
    const done = s.logout('/'); expect(s.signingOut()).toBe(true); expect(s.token()).toBe('test-token');
    expect(s.logout()).toBe(done);
    http.expectOne(api + 'logout').flush(null, { status: 204, statusText: 'No Content' });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(s.user()).toBeNull(); expect(s.token()).toBe(''); expect(s.signingOut()).toBe(true);
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/', { replaceUrl: true });
    resolve(true); await done; expect(s.signingOut()).toBe(false);
  });
  it('keeps failure visible, pauses activity/renewal, and retries the original destination', async () => {
    const failed = s.logout('/auth/signup#invitation=test'); const rejected = expect(failed).rejects.toThrow('Could not sign out');
    http.expectOne(api + 'logout').flush({}, { status: 503, statusText: 'Unavailable' }); await rejected;
    expect(s.signingOut()).toBe(true); expect(s.signOutError()).toContain('Check your connection');
    expect(s.token()).toBe('test-token'); expect(navigate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(30000); http.expectNone(api + 'activity'); http.expectNone(api + 'session');
    await expect(s.refreshSession()).rejects.toThrow('Sign-out in progress');
    const done = s.retryLogout(); http.expectOne(api + 'logout').flush(null); await done;
    expect(navigate).toHaveBeenCalledWith('/auth/signup#invitation=test', { replaceUrl: true });
  });
  it('allows returning to the account only after a failed server revocation', async () => {
    const done = s.logout(), rejected = expect(done).rejects.toThrow();
    s.cancelLogout(); expect(s.signingOut()).toBe(true);
    http.expectOne(api + 'logout').flush({}, { status: 500, statusText: 'Failure' }); await rejected;
    s.cancelLogout(); expect(s.signingOut()).toBe(false); expect(s.signOutError()).toBe(''); expect(s.token()).toBe('test-token');
  });
  it('recovers navigation failures without revoking twice or exposing private UI', async () => {
    navigate.mockResolvedValueOnce(false); const done = s.logout(), rejected = expect(done).rejects.toThrow('You are signed out');
    http.expectOne(api + 'logout').flush(null); await rejected;
    expect(s.signOutRevoked()).toBe(true); expect(s.signingOut()).toBe(true); expect(s.token()).toBe('');
    s.cancelLogout(); expect(s.signingOut()).toBe(true);
    await s.retryLogout(); http.expectNone(api + 'logout'); expect(s.signingOut()).toBe(false);
  });
  it('sends authenticated all-device revocation through the same flow', async () => {
    const done = s.logout('/auth/login', 'all'), request = http.expectOne(api + 'logout-all');
    expect(request.request.headers.get('Authorization')).toBe('Bearer test-token');
    expect(request.request.withCredentials).toBe(true); request.flush(null); await done;
    expect(s.user()).toBeNull(); expect(s.signingOut()).toBe(false);
  });
  it('shows retry after an eight-second server timeout', async () => {
    const done = s.logout(), rejected = expect(done).rejects.toThrow('Could not sign out');
    const request = http.expectOne(api + 'logout'); vi.advanceTimersByTime(8000); await rejected;
    expect(request.cancelled).toBe(true); expect(s.signingOut()).toBe(true); expect(s.signOutRevoked()).toBe(false);
    expect(s.token()).toBe('test-token');
  });
});
