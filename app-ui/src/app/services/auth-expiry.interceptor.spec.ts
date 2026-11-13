import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { User } from '../models';
import { authExpiryInterceptor } from './auth-expiry.interceptor';
import { AuthSessionService } from './auth-session.service';
const api = 'http://localhost:5000/api/bookings', refresh = 'http://localhost:5000/api/auth/session';
const jwt = (seconds: number, sid = 'one') => 'h.' + btoa(JSON.stringify({ exp: Date.now()/1000+seconds, sid })).replace(/=/g, '') + '.s';
const settled = async () => { for (let i=0;i<10;i++) await Promise.resolve(); };
describe('Renewing authenticated HTTP requests', () => {
  let http: HttpClient, requests: HttpTestingController, session: AuthSessionService;
  const navigate = vi.fn(), user = { id: 1, role: 'tenant' } as User;
  beforeEach(() => {
    navigate.mockReset();
    TestBed.configureTestingModule({ providers: [provideHttpClient(withInterceptors([authExpiryInterceptor])), provideHttpClientTesting(),
      { provide: Router, useValue: { navigateByUrl: navigate } }] });
    http = TestBed.inject(HttpClient); requests = TestBed.inject(HttpTestingController); session = TestBed.inject(AuthSessionService);
    session.startSession(user, 'current');
  });
  afterEach(() => { requests.verify(); TestBed.resetTestingModule(); });
  const get = (token = session.token()) => http.get(api, { headers: { Authorization: 'Bearer ' + token } });
  it('renews before an expired write, then sends the write exactly once', async () => {
    const old = jwt(-1); session.startSession(user, old);
    http.post(api, { example: true }, { headers: { Authorization: 'Bearer ' + old } }).subscribe();
    requests.expectNone(api); const fresh = jwt(900);
    requests.expectOne(refresh).flush({ user, accessToken: fresh }); await settled();
    const write = requests.expectOne(api); expect(write.request.headers.get('Authorization')).toBe('Bearer ' + fresh);
    expect(write.request.body).toEqual({ example: true }); write.flush({}); expect(navigate).not.toHaveBeenCalled();
  });
  it('coalesces concurrent polling renewals into one cookie exchange', async () => {
    const old = jwt(-1); session.startSession(user, old);
    for(let i=0;i<3;i++) get(old).subscribe();
    requests.expectOne(refresh).flush({ user, accessToken: jwt(900) }); await settled();
    const pending = requests.match(api); expect(pending.length).toBe(3); pending.forEach(r => r.flush({}));
  });
  it('signs out on a rejected server session and does not issue the pending write', async () => {
    const old = jwt(-1); session.startSession(user, old); const error = vi.fn();
    http.post(api, {}, { headers: { Authorization: 'Bearer ' + old } }).subscribe({ error });
    requests.expectOne(refresh).flush({}, { status: 401, statusText: 'Unauthorized' }); await settled();
    requests.expectOne('http://localhost:5000/api/auth/logout').flush(null);
    requests.expectNone(api); expect(navigate).toHaveBeenCalledTimes(1); expect(error).toHaveBeenCalledTimes(1);
  });
  it('revokes an active token rejected by the server', () => {
    get().subscribe({ error: () => {} }); requests.expectOne(api).flush({}, { status: 401, statusText: 'Unauthorized' });
    requests.expectOne('http://localhost:5000/api/auth/logout').flush(null);
    expect(session.token()).toBe(''); expect(navigate).toHaveBeenCalledTimes(1);
  });
  it('ignores a delayed error from another login', () => {
    get().subscribe({ error: () => {} }); session.startSession(user, 'different-login');
    requests.expectOne(api).flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(session.token()).toBe('different-login'); expect(navigate).not.toHaveBeenCalled();
  });
  it.each([403, 404, 500])('does not log out for HTTP %s', status => {
    get().subscribe({ error: () => {} }); requests.expectOne(api).flush({}, { status, statusText: 'Failed' }); expect(navigate).not.toHaveBeenCalled();
  });
  it('does not replay writes after network errors', () => {
    http.post(api, {}, { headers: { Authorization: 'Bearer current' } }).subscribe({ error: () => {} });
    requests.expectOne(api).error(new ProgressEvent('error')); requests.expectNone(refresh); expect(navigate).not.toHaveBeenCalled();
  });
  it('does not intercept incorrect login credentials or third-party failures', () => {
    for(const address of ['http://localhost:5000/api/auth/login', 'https://example.test/api/files']) {
      http.post(address, {}, address.includes('example.test') ? { headers: { Authorization: 'Bearer current' } } : {}).subscribe({ error: () => {} });
      requests.expectOne(address).flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    expect(session.token()).toBe('current'); expect(navigate).not.toHaveBeenCalled();
  });
});
