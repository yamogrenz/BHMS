import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LoginComponent } from './login.component';
import { AuthSessionService } from '../../services/auth-session.service';

describe('Sign-in loading lifecycle', () => {
  let f: ReturnType<typeof TestBed.createComponent<LoginComponent>>, http: HttpTestingController;
  const navigate = vi.fn(), start = vi.fn(), api = 'http://localhost:5000/api/auth/';
  beforeEach(() => {
    vi.useFakeTimers(); navigate.mockReset().mockResolvedValue(true); start.mockReset();
    TestBed.configureTestingModule({ imports: [LoginComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigateByUrl: navigate } },
      { provide: AuthSessionService, useValue: { startSession: start, ownerOnboarding: () => false } }] });
    f = TestBed.createComponent(LoginComponent); http = TestBed.inject(HttpTestingController);
    f.componentInstance.form = { email: 'tenant@example.test', password: 'test passphrase' }; f.detectChanges();
  });
  afterEach(() => { f.destroy(); http.verify({ ignoreCancelled: true }); TestBed.resetTestingModule(); vi.useRealTimers(); });
  it('locks immediately, prevents duplicate requests and delays only the decorative spinner', () => {
    const c = f.componentInstance; c.submit(); c.submit(); f.detectChanges();
    const root = f.nativeElement as HTMLElement;
    expect(root.querySelector<HTMLButtonElement>('.primary')!.disabled).toBe(true);
    expect(root.querySelector('form')!.getAttribute('aria-busy')).toBe('true');
    expect([...root.querySelectorAll('input')].every(input => input.readOnly)).toBe(true);
    expect(root.querySelector('.signin-spinner')).toBeNull();
    vi.advanceTimersByTime(149); f.detectChanges(); expect(root.querySelector('.signin-spinner')).toBeNull();
    vi.advanceTimersByTime(1); f.detectChanges(); expect(root.querySelector('.primary .signin-spinner')).not.toBeNull();
    http.expectOne(api + 'login').flush({ message: 'Invalid email or password.' }, { status: 401, statusText: 'Unauthorized' });
    f.detectChanges(); expect(c.loading).toBe(false); expect(c.showSpinner).toBe(false);
    expect(root.querySelector('[role="alert"]')!.textContent).toContain('Invalid');
    expect([...root.querySelectorAll('input')].every(input => !input.readOnly)).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });
  it('does not flash a delayed spinner after a fast MFA challenge', () => {
    const c = f.componentInstance; c.submit();
    http.expectOne(api + 'login').flush({ mfaRequired: true, challenge: 'test-challenge' });
    vi.advanceTimersByTime(200); f.detectChanges();
    expect(c.loading).toBe(false); expect(c.showSpinner).toBe(false); expect(start).not.toHaveBeenCalled();
    expect(f.nativeElement.querySelector('input[name="code"]').readOnly).toBe(false);
    c.code = '123456'; c.submit(); f.detectChanges();
    expect(f.nativeElement.querySelector('input[name="code"]').readOnly).toBe(true);
    http.expectOne(api + 'mfa/verify').flush({ message: 'Incorrect code' }, { status: 400, statusText: 'Bad request' });
    expect(c.challenge).toBe('test-challenge'); expect(c.loading).toBe(false);
  });
  it('keeps the button busy through navigation without an artificial success delay', async () => {
    let resolve!: (value: boolean) => void;
    navigate.mockReturnValue(new Promise<boolean>(done => resolve = done));
    const c = f.componentInstance; c.submit();
    http.expectOne(api + 'login').flush({ user: { id: 1, role: 'tenant' }, accessToken: 'test-token' });
    expect(start).toHaveBeenCalledOnce(); expect(navigate).toHaveBeenCalledWith('/dashboard');
    expect(c.loading).toBe(true); c.submit(); http.expectNone(api + 'login');
    resolve(true); for (let i = 0; i < 8; i++) await Promise.resolve();
    expect(c.loading).toBe(false); expect(c.form.password).toBe('');
  });
  it('unlocks after a timeout and stops the spinner so the user can retry', () => {
    const c = f.componentInstance; c.submit(); const request = http.expectOne(api + 'login');
    vi.advanceTimersByTime(10000); f.detectChanges();
    expect(request.cancelled).toBe(true); expect(c.loading).toBe(false); expect(c.showSpinner).toBe(false);
    expect(c.errorMessage).toContain('Check your internet');
    c.submit(); http.expectOne(api + 'login').flush({}, { status: 401, statusText: 'Unauthorized' });
  });
  it('cancels feedback timers and clears entered secrets when destroyed', () => {
    const c = f.componentInstance; c.submit(); http.expectOne(api + 'login'); f.destroy();
    vi.advanceTimersByTime(500); expect(c.showSpinner).toBe(false); expect(c.form.password).toBe('');
  });
});
