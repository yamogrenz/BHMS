import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { AuthSessionService } from './auth-session.service';
describe('Private browser sessions', () => {
  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigateByUrl: vi.fn() } },
      ],
    });
  });
  afterEach(() => {
    TestBed.inject(HttpTestingController).verify();
    TestBed.resetTestingModule();
    localStorage.clear();
  });
  const user = {
    id: 1,
    role: 'tenant' as const,
    full_name: 'Test tenant',
    email: 'tenant@example.test',
  };
  it('restores through a credentialed HttpOnly-cookie exchange without persisting access tokens', async () => {
    const s = TestBed.inject(AuthSessionService),
      http = TestBed.inject(HttpTestingController);
    const ready = s.initialize();
    const request = http.expectOne('http://localhost:5000/api/auth/session');
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-KALIrent-Session')).toBe('1');
    expect(request.request.headers.has('Authorization')).toBe(false);
    request.flush({ user, accessToken: 'memory-only' });
    await ready;
    expect(s.token()).toBe('memory-only');
    expect(localStorage.getItem('bhms_token')).toBeNull();
    expect(localStorage.getItem('bhms_user')).toBeNull();
  });
  it('revokes the server session before clearing local state and retains state when logout fails', async () => {
    const s = TestBed.inject(AuthSessionService),
      http = TestBed.inject(HttpTestingController);
    s.startSession(user, 'memory-only');
    const failed = s.logout();
    const rejected = expect(failed).rejects.toThrow('Could not sign out');
    http
      .expectOne('http://localhost:5000/api/auth/logout')
      .flush({}, { status: 503, statusText: 'Unavailable' });
    await rejected;
    expect(s.token()).toBe('memory-only');
    const done = s.logout();
    const request = http.expectOne('http://localhost:5000/api/auth/logout');
    expect(request.request.withCredentials).toBe(true);
    request.flush(null, { status: 204, statusText: 'No Content' });
    await done;
    expect(s.isAuthenticated()).toBe(false);
  });
});
