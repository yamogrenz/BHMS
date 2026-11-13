import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { PasswordRecoveryComponent } from './password-recovery.component';
const base = 'http://localhost:5000/api/auth/';
describe('Email-code password recovery', () => {
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PasswordRecoveryComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
  });
  const create = () => {
    const fixture = TestBed.createComponent(PasswordRecoveryComponent);
    fixture.detectChanges();
    return {
      fixture,
      component: fixture.componentInstance,
      root: fixture.nativeElement as HTMLElement,
    };
  };
  const requestCode = (component: PasswordRecoveryComponent) => {
    component.email = ' Tenant@Example.Test ';
    component.submit();
    const request = http.expectOne(base + 'forgot-password');
    expect(request.request.body).toEqual({ email: 'tenant@example.test' });
    request.flush({ challenge: 'c'.repeat(43), message: 'Check your email for a code.' });
  };
  const verify = (component: PasswordRecoveryComponent) => {
    component.code = '012345';
    component.submit();
    const request = http.expectOne(base + 'verify-reset-code');
    expect(request.request.body).toEqual({ challenge: 'c'.repeat(43), code: '012345' });
    request.flush({ token: 'v'.repeat(43), message: 'Email verified.' });
  };
  it('shows new-password fields only after successful code verification', async () => {
    const { fixture, component, root } = create();
    expect(root.querySelector('[name="password"]')).toBeNull();
    requestCode(component);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.step()).toBe('code');
    expect(root.querySelector('[name="code"]')?.getAttribute('autocomplete')).toBe('one-time-code');
    expect(root.querySelector('[name="password"]')).toBeNull();
    verify(component);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.step()).toBe('password');
    expect(root.querySelector('[name="password"]')).not.toBeNull();
    expect(root.querySelector('[name="code"]')).toBeNull();
  });
  it('keeps incorrect codes in the verification step with a clear error', () => {
    const { component } = create();
    requestCode(component);
    component.code = '999999';
    component.submit();
    http
      .expectOne(base + 'verify-reset-code')
      .flush({ message: 'Incorrect or expired code.' }, { status: 400, statusText: 'Bad Request' });
    expect(component.step()).toBe('code');
    expect(component.error()).toContain('expired');
    expect(component.busy()).toBe(false);
  });
  it('blocks malformed codes, short passwords, multibyte oversized passwords and mismatches', () => {
    const { component } = create();
    requestCode(component);
    component.code = '123';
    component.submit();
    http.expectNone(base + 'verify-reset-code');
    verify(component);
    for (const [password, confirm] of [
      ['short', 'short'],
      ['a-long-new-password', 'different-password'],
      ['😃'.repeat(129), '😃'.repeat(20)],
    ]) {
      component.password = password;
      component.confirm = confirm;
      component.submit();
      http.expectNone(base + 'reset-password');
      expect(component.error()).toContain('matching');
    }
  });
  it('submits only the verified grant and clears password fields on success', () => {
    const { component } = create();
    requestCode(component);
    verify(component);
    component.password = component.confirm = 'a-long-new-password';
    component.submit();
    const request = http.expectOne(base + 'reset-password');
    expect(request.request.body).toEqual({
      token: 'v'.repeat(43),
      password: 'a-long-new-password',
    });
    component.submit();
    http.expectNone(base + 'reset-password');
    request.flush({ message: 'Your password has been changed.' });
    expect(component.step()).toBe('done');
    expect(component.password).toBe('');
    expect(component.confirm).toBe('');
  });
  it('resends only after the cooldown and replaces the challenge', () => {
    const { component } = create();
    requestCode(component);
    component.requestCode();
    http.expectNone(base + 'forgot-password');
    component.resendSeconds.set(0);
    component.requestCode();
    http
      .expectOne(base + 'forgot-password')
      .flush({ challenge: 'n'.repeat(43), message: 'New code requested.' });
    component.code = '123456';
    component.submit();
    const request = http.expectOne(base + 'verify-reset-code');
    expect(request.request.body.challenge).toBe('n'.repeat(43));
    request.flush({ token: 'v'.repeat(43), message: 'Verified' });
  });
  it('allows a different email and requires fresh verification after restarting', () => {
    const { component } = create();
    requestCode(component);
    verify(component);
    component.startOver();
    expect(component.step()).toBe('email');
    expect(component.password).toBe('');
    component.resendSeconds.set(0);
    component.email = 'owner@example.test';
    component.submit();
    http
      .expectOne(base + 'forgot-password')
      .flush({ challenge: 'o'.repeat(43), message: 'Code requested' });
    expect(component.step()).toBe('code');
  });
  it('keeps the email step if requesting a code fails', () => {
    const { component } = create();
    component.email = 'tenant@example.test';
    component.submit();
    http
      .expectOne(base + 'forgot-password')
      .flush(
        { message: 'Please try again later.' },
        { status: 429, statusText: 'Too Many Requests' },
      );
    expect(component.step()).toBe('email');
    expect(component.error()).toContain('later');
    expect(component.busy()).toBe(false);
  });
});
