import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { Router } from '@angular/router';
import { AccountSecurityComponent } from './account-security.component';
import { AuthSessionService } from '../../../services/auth-session.service';
import { authExpiryInterceptor } from '../../../services/auth-expiry.interceptor';

describe('Account security action forms', () => {
  let fixture: ComponentFixture<AccountSecurityComponent>, http: HttpTestingController;
  const api = 'http://localhost:5000/api/';
  const user = { id: 1, public_id: '10970ba0-83d9-46c8-b588-abcd5994b60b', role: 'tenant' };
  let session: {
    token: ReturnType<typeof signal<string>>;
    user: ReturnType<typeof signal<typeof user>>;
    startSession: ReturnType<typeof vi.fn>;
    expireSession: ReturnType<typeof vi.fn>;
    sameSession: ReturnType<typeof vi.fn>;
    needsRenewal: ReturnType<typeof vi.fn>;
  };
  beforeEach(async () => {
    session = {
      token: signal('test-session'),
      user: signal(user),
      startSession: vi.fn(),
      expireSession: vi.fn(),
      sameSession: vi.fn(() => true),
      needsRenewal: vi.fn(() => false),
    };
    await TestBed.configureTestingModule({
      imports: [AccountSecurityComponent],
      providers: [
        provideHttpClient(withInterceptors([authExpiryInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: session },
        { provide: Router, useValue: { navigateByUrl: vi.fn() } },
      ],
    }).compileComponents();
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
    fixture = TestBed.createComponent(AccountSecurityComponent);
    http = TestBed.inject(HttpTestingController);
    http
      .expectOne(api + 'auth/sessions')
      .flush([{ id: 'device', current: true, user_agent: 'Test browser' }]);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    vi.useRealTimers();
    http.verify({ ignoreCancelled: true });
  });
  const root = () => fixture.nativeElement as HTMLElement;
  function choose(action: 'password' | 'authenticator') {
    fixture.componentInstance.selectAction(action);
    fixture.detectChanges();
  }
  function approvePassword() {
    choose('authenticator');
    const c = fixture.componentInstance;
    c.verifiedSetup('verified-grant');
    http
      .expectOne(api + 'auth/mfa/setup')
      .flush({ setup: { secret: 'TESTSETUPKEY' }, challenge: 'test-challenge' });
    fixture.detectChanges();
  }
  it.each(['tenant', 'owner', 'admin'])('starts without password inputs for %s', (role) => {
    session.user.set({ ...user, role });
    fixture.detectChanges();
    expect(root().querySelectorAll('input').length).toBe(0);
    expect(root().querySelector('[data-action="password"]')).not.toBeNull();
    expect(root().querySelector('[data-action="authenticator"]')).not.toBeNull();
    fixture.componentInstance.change();
    fixture.componentInstance.setup();
    http.expectNone((request) => request.method === 'POST' || request.method === 'PUT');
  });
  it.each(['password', 'authenticator', 'devices'] as const)(
    'opens only the selected %s task',
    (action) => {
      fixture.componentRef.setInput('initialAction', action);
      fixture.detectChanges();
      expect(root().querySelector('.security-choices')).toBeNull();
      expect(root().querySelector('app-account-privacy')).toBeNull();
      expect(!!root().querySelector('.security-devices')).toBe(action === 'devices');
      expect(!!root().querySelector('#security-new-password')).toBe(action === 'password');
      expect(root().querySelector('h2')?.textContent).toBe(
        action === 'password'
          ? 'Change password'
          : action === 'authenticator'
            ? 'Authenticator'
            : 'Signed-in devices',
      );
      const backed = vi.fn();
      fixture.componentInstance.backRequested.subscribe(backed);
      fixture.componentInstance.back();
      expect(backed).toHaveBeenCalledOnce();
    },
  );
  it('shows enabled authenticator status without requesting another enrollment', () => {
    session.user.set({ ...user, mfa_enabled: true } as typeof user);
    fixture.componentRef.setInput('initialAction', 'authenticator');
    fixture.detectChanges();
    expect(root().textContent).toContain('Authenticator is on');
    expect(root().querySelector('input')).toBeNull();
    http.expectNone(api + 'auth/mfa/setup');
  });
  it('cancels a pending password request before returning to the menu', () => {
    fixture.componentRef.setInput('initialAction', 'password');
    fixture.detectChanges();
    const c = fixture.componentInstance;
    c.currentPassword = 'correct';
    c.password = 'a unique passphrase 6372';
    c.change();
    http.expectOne(api + 'auth/password-change/request').flush(emailResponse());
    const backed = vi.fn();
    c.backRequested.subscribe(backed);
    c.back();
    expect(backed).not.toHaveBeenCalled();
    http.expectOne(api + 'auth/password-change/cancel').flush({});
    expect(backed).toHaveBeenCalledOnce();
    expect(c.currentPassword).toBe('');
    expect(c.passwordChange()).toBeNull();
  });
  it('shows both password fields only after choosing password change', () => {
    (root().querySelector('[data-action="password"]') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(root().querySelectorAll('input[type="password"]').length).toBe(2);
    expect(root().querySelector<HTMLInputElement>('[autocomplete="new-password"]')).not.toBeNull();
    expect(document.activeElement).toBe(root().querySelector('[autocomplete="current-password"]'));
    expect(root().querySelector<HTMLButtonElement>('[type="submit"]')?.disabled).toBe(true);
  });
  it('shows only the current password before authenticator enrollment', () => {
    choose('authenticator');
    fixture.componentInstance.setup(); fixture.detectChanges();
    expect(root().querySelectorAll('input').length).toBe(1);
    expect(root().querySelector('[autocomplete="new-password"]')).toBeNull();
    expect(root().querySelector('[autocomplete="one-time-code"]')).toBeNull();
    fixture.componentInstance.setup();
    http.expectNone(api + 'auth/mfa/setup');
  });
  it('does not change a password or sign out on an incorrect current password', () => {
    choose('password');
    const c = fixture.componentInstance;
    c.currentPassword = 'incorrect';
    c.password = 'a new test passphrase 9082';
    c.change();
    const request = http.expectOne(api + 'auth/password-change/request');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ currentPassword: 'incorrect', password: c.password });
    request.flush(
      { code: 'CURRENT_PASSWORD_INVALID', message: 'Current password is incorrect. Try again.' },
      { status: 403, statusText: 'Forbidden' },
    );
    fixture.detectChanges();
    expect(c.mode()).toBe('password');
    expect(c.currentPassword).toBe('');
    expect(c.password).toBe('a new test passphrase 9082');
    expect(root().querySelector('[aria-invalid="true"]')).not.toBeNull();
    expect(session.expireSession).not.toHaveBeenCalled();
    http.expectNone(api + 'auth/logout');
  });
  it('keeps the setup key inaccessible until the server accepts the current password', () => {
    choose('authenticator');
    const c = fixture.componentInstance;
    c.verifiedSetup('invalid-grant');
    http
      .expectOne(api + 'auth/mfa/setup')
      .flush(
        { code: 'CURRENT_PASSWORD_INVALID', message: 'Current password is incorrect. Try again.' },
        { status: 403, statusText: 'Forbidden' },
      );
    fixture.detectChanges();
    expect(c.secret).toBe('');
    expect(c.challenge).toBe('');
    expect(root().querySelector('.security-setup-key')).toBeNull();
    expect(root().querySelector('.security-setup-key')).toBeNull();
    expect(session.expireSession).not.toHaveBeenCalled();
    c.verify();
    http.expectNone(api + 'auth/mfa/verify');
  });
  it('advances to the setup key and code field after successful password verification', () => {
    approvePassword();
    expect(root().querySelector('.security-setup-key')?.textContent).toBe('TESTSETUPKEY');
    expect(root().querySelector('[type="password"]')).toBeNull();
    expect(fixture.componentInstance.currentPassword).toBe('');
    expect(document.activeElement).toBe(root().querySelector('[autocomplete="one-time-code"]'));
    expect(session.startSession).not.toHaveBeenCalled();
  });
  it('copies the exact setup key without spaces or labels', async () => {
    approvePassword();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      await fixture.componentInstance.copySetupKey();
      fixture.detectChanges();
      expect(writeText).toHaveBeenCalledExactlyOnceWith('TESTSETUPKEY');
      expect(root().textContent).toContain('Setup key copied.');
      fixture.componentInstance.cancelAction();
      expect(fixture.componentInstance.keyCopyStatus()).toBe('');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
  it('selects the exact key for manual copying when clipboard access is unavailable', async () => {
    approvePassword();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    try {
      await fixture.componentInstance.copySetupKey();
      expect(window.getSelection()?.toString()).toBe('TESTSETUPKEY');
      expect(fixture.componentInstance.keyCopyStatus()).toContain('Copy option');
    } finally {
      window.getSelection()?.removeAllRanges();
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
  it('does not restore a copy notice after leaving authenticator setup', async () => {
    approvePassword();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    let complete!: () => void;
    const writeText = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          complete = resolve;
        }),
    );
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    try {
      const copying = fixture.componentInstance.copySetupKey();
      fixture.componentInstance.cancelAction();
      complete();
      await copying;
      expect(fixture.componentInstance.keyCopyStatus()).toBe('');
      expect(fixture.componentInstance.secret).toBe('');
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });
  it('keeps this session active until device sign-out is confirmed', () => {
    const c = fixture.componentInstance;
    (root().querySelector('.device button') as HTMLButtonElement).click();
    fixture.detectChanges();
    http.expectNone(api + 'auth/sessions/device');
    expect(session.expireSession).not.toHaveBeenCalled();
    expect(root().querySelector('app-action-confirmation h2')?.textContent).toContain(
      'Sign out this device?',
    );
    (root().querySelector('.action-cancel') as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(c.pendingSignOut()).toBeNull();
    expect(session.expireSession).not.toHaveBeenCalled();
    c.revoke('device', true);
    fixture.detectChanges();
    (root().querySelector('.action-confirm') as HTMLButtonElement).click();
    c.confirmSignOut();
    const request = http.expectOne(api + 'auth/sessions/device');
    expect(request.request.method).toBe('DELETE');
    expect(session.expireSession).not.toHaveBeenCalled();
    request.flush(null);
    expect(session.expireSession).toHaveBeenCalledExactlyOnceWith('test-session');
  });
  it('confirms signing out all devices and permits cancellation before the request', () => {
    const c = fixture.componentInstance;
    c.all();
    fixture.detectChanges();
    http.expectNone(api + 'auth/logout-all');
    expect(root().querySelector('app-action-confirmation h2')?.textContent).toContain(
      'Sign out all devices?',
    );
    c.cancelSignOut();
    expect(c.pendingSignOut()).toBeNull();
    c.confirmSignOut();
    http.expectNone(api + 'auth/logout-all');
    c.all();
    c.confirmSignOut();
    c.cancelSignOut();
    expect(c.pendingSignOut()).not.toBeNull();
    c.confirmSignOut();
    http.expectOne(api + 'auth/logout-all').flush(null);
    expect(c.pendingSignOut()).toBeNull();
    expect(session.expireSession).toHaveBeenCalledOnce();
  });
  it('keeps sign-out failure in the confirmation and retries without ending this session', () => {
    const c = fixture.componentInstance;
    c.revoke('other-device', false);
    c.confirmSignOut();
    http
      .expectOne(api + 'auth/sessions/other-device')
      .flush({}, { status: 500, statusText: 'Failure' });
    fixture.detectChanges();
    expect(root().querySelector('.action-confirm-error')?.textContent).toContain(
      'Could not sign out',
    );
    expect(session.expireSession).not.toHaveBeenCalled();
    expect(c.pendingSignOut()).not.toBeNull();
    c.confirmSignOut();
    http.expectOne(api + 'auth/sessions/other-device').flush(null);
    http.expectOne(api + 'auth/sessions').flush([{ id: 'device', current: true }]);
    expect(c.pendingSignOut()).toBeNull();
    expect(session.expireSession).not.toHaveBeenCalled();
  });
  it('requires a valid authenticator code and preserves recovery codes after enrollment', () => {
    approvePassword();
    const c = fixture.componentInstance;
    c.code = 'wrong';
    c.verify();
    http.expectNone(api + 'auth/mfa/verify');
    c.code = '123456';
    c.verify();
    http
      .expectOne(api + 'auth/mfa/verify')
      .flush({ user, accessToken: 'new-session', recoveryCodes: ['PRIVATE-RECOVERY'] });
    http.expectOne(api + 'auth/sessions').flush([]);
    fixture.detectChanges();
    expect(session.startSession).toHaveBeenCalledWith(user, 'new-session');
    expect(c.mode()).toBeNull();
    expect(c.secret).toBe('');
    expect(c.challenge).toBe('');
    expect(root().textContent).toContain('PRIVATE-RECOVERY');
    expect(root().querySelectorAll('input').length).toBe(0);
  });
  it('clears credentials and restores the action button when cancelled', () => {
    choose('password');
    const c = fixture.componentInstance;
    c.currentPassword = 'private password';
    c.password = 'private new passphrase';
    c.cancelAction();
    fixture.detectChanges();
    expect(c.currentPassword).toBe('');
    expect(c.password).toBe('');
    expect(root().querySelectorAll('input').length).toBe(0);
    expect(document.activeElement).toBe(root().querySelector('[data-action="password"]'));
    approvePassword();
    c.cancelAction();
    fixture.detectChanges();
    expect(c.secret).toBe('');
    expect(c.challenge).toBe('');
    expect(document.activeElement).toBe(root().querySelector('[data-action="authenticator"]'));
  });

  const emailResponse = () => ({
    challenge: 'email-change-challenge',
    maskedEmail: 't***@example.test',
    serverNow: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 300000).toISOString(),
    resendAvailableAt: new Date(Date.now() + 60000).toISOString(),
  });
  function requestEmail() {
    choose('password');
    const c = fixture.componentInstance;
    c.currentPassword = 'correct';
    c.password = 'a new test passphrase 9082';
    c.change();
    const request = http.expectOne(api + 'auth/password-change/request');
    expect(request.request.body).toEqual({
      currentPassword: 'correct',
      password: 'a new test passphrase 9082',
    });
    request.flush(emailResponse());
    fixture.detectChanges();
    return c;
  }
  it('keeps the password unchanged until email verification succeeds and clears passwords from the OTP step', () => {
    const c = requestEmail();
    expect(session.expireSession).not.toHaveBeenCalled();
    expect(c.currentPassword).toBe('');
    expect(c.password).toBe('');
    expect(root().querySelector('[autocomplete="current-password"]')).toBeNull();
    expect(root().querySelector('#security-email-code')).not.toBeNull();
    c.emailCode = '123456';
    c.confirmPasswordChange();
    const confirm = http.expectOne(api + 'auth/password-change/confirm');
    expect(confirm.request.body).toEqual({ challenge: 'email-change-challenge', code: '123456' });
    expect(session.expireSession).not.toHaveBeenCalled();
    confirm.flush({ saved: true });
    expect(session.expireSession).toHaveBeenCalledWith('test-session');
    expect(c.passwordChange()).toBeNull();
  });
  it('requires a complete new password before requesting a code', () => {
    choose('password');
    const c = fixture.componentInstance;
    c.currentPassword = 'correct';
    c.password = 'short';
    c.change();
    http.expectNone(api + 'auth/password-change/request');
  });
  it('keeps email errors inline and does not expire the current session for an incorrect OTP', () => {
    const c = requestEmail();
    c.emailCode = '000000';
    c.confirmPasswordChange();
    http
      .expectOne(api + 'auth/password-change/confirm')
      .flush(
        { code: 'PASSWORD_CHANGE_CODE_INVALID', message: 'Incorrect code. 4 attempts left.' },
        { status: 400, statusText: 'Bad request' },
      );
    fixture.detectChanges();
    expect(c.emailError()).toContain('4 attempts left');
    expect(c.passwordChange()).not.toBeNull();
    expect(session.expireSession).not.toHaveBeenCalled();
    expect(c.emailCode).toBe('');
  });
  it('enforces the resend countdown and resets it after a successful resend', () => {
    const c = requestEmail();
    expect(c.resendSeconds()).toBe(60);
    c.resendPasswordCode();
    http.expectNone(api + 'auth/password-change/resend');
    vi.advanceTimersByTime(60000);
    expect(c.resendSeconds()).toBe(0);
    c.emailCode = '123456';
    c.resendPasswordCode();
    http.expectOne(api + 'auth/password-change/resend').flush(emailResponse());
    expect(c.resendSeconds()).toBe(60);
    expect(c.emailCode).toBe('');
    expect(c.emailSeconds()).toBe(300);
  });
  it('blocks expired codes and requires a new password request after the attempt limit', () => {
    const c = requestEmail();
    vi.advanceTimersByTime(300000);
    c.emailCode = '123456';
    c.confirmPasswordChange();
    http.expectNone(api + 'auth/password-change/confirm');
    expect(c.emailSeconds()).toBe(0);
  });
  it('invalidates the pending request before leaving the OTP form', () => {
    const c = requestEmail();
    c.cancelAction();
    const request = http.expectOne(api + 'auth/password-change/cancel');
    expect(request.request.body.challenge).toBe('email-change-challenge');
    expect(c.passwordChange()).not.toBeNull();
    request.flush(null, { status: 204, statusText: 'No content' });
    fixture.detectChanges();
    expect(c.passwordChange()).toBeNull();
    expect(c.mode()).toBeNull();
    expect(root().querySelectorAll('input').length).toBe(0);
  });
  it('cancels a pending request before closing the account security card', () => {
    const c = requestEmail(),
      dismissed = vi.fn();
    c.dismissed.subscribe(dismissed);
    c.close();
    expect(dismissed).not.toHaveBeenCalled();
    http
      .expectOne(api + 'auth/password-change/cancel')
      .flush(null, { status: 204, statusText: 'No content' });
    expect(dismissed).toHaveBeenCalledOnce();
    expect(c.emailCode).toBe('');
  });
  it('does not advance or lose the password draft when email delivery is unavailable', () => {
    choose('password');
    const c = fixture.componentInstance;
    c.currentPassword = 'correct';
    c.password = 'a new test passphrase 9082';
    c.change();
    http
      .expectOne(api + 'auth/password-change/request')
      .flush(
        { message: 'Email verification is unavailable.' },
        { status: 503, statusText: 'Unavailable' },
      );
    expect(c.passwordChange()).toBeNull();
    expect(c.password).toBe('a new test passphrase 9082');
    expect(session.expireSession).not.toHaveBeenCalled();
  });
  it('prevents duplicate actions and cancellation while verification is in progress', () => {
    choose('authenticator');
    const c = fixture.componentInstance;
    c.verifiedSetup('verified-grant');
    c.verifiedSetup('verified-grant');
    c.cancelAction();
    c.selectAction('password');
    expect(c.mode()).toBe('authenticator');
    expect(c.busy()).toBe(true);
    http
      .expectOne(api + 'auth/mfa/setup')
      .flush({ message: 'Try again.' }, { status: 503, statusText: 'Unavailable' });
    expect(c.busy()).toBe(false);
    expect(c.secret).toBe('');
  });
  it.each(['tenant', 'owner'])('offers verified authenticator removal for %s without changing it on cancel', role => {
    session.user.set({ ...user, role, mfa_enabled: true } as typeof user);
    fixture.componentRef.setInput('initialAction', 'authenticator');
    fixture.detectChanges();
    const button = root().querySelector<HTMLButtonElement>('.security-disable-authenticator');
    expect(button?.textContent).toContain('Turn off authenticator');
    button!.click(); fixture.detectChanges();
    const dialog = root().querySelector('app-step-up');
    expect(dialog?.textContent).toContain('Other devices will be signed out');
    expect(dialog?.querySelector('#identity-password')).not.toBeNull();
    http.expectNone(api + 'auth/mfa/disable');
    dialog!.querySelector<HTMLButtonElement>('[aria-label="Close identity verification"]')!.click();
    fixture.detectChanges();
    expect(root().querySelector('app-step-up')).toBeNull();
    expect(fixture.componentInstance.authenticatorEnabled()).toBe(true);
  });
  it('keeps authenticator verification required for admins, including direct UI calls', () => {
    session.user.set({ ...user, role: 'admin', mfa_enabled: true } as typeof user);
    fixture.componentRef.setInput('initialAction', 'authenticator'); fixture.detectChanges();
    expect(root().querySelector('.security-disable-authenticator')).toBeNull();
    expect(root().textContent).toContain('required for admin accounts');
    fixture.componentInstance.requestDisableAuthenticator();
    fixture.componentInstance.verifiedDisable('untrusted');
    expect(fixture.componentInstance.verifyingDisable()).toBe(false);
    http.expectNone(api + 'auth/mfa/disable');
  });
  it('updates the authenticator status and current session only after verified removal succeeds', () => {
    session.user.set({ ...user, mfa_enabled: true } as typeof user);
    session.startSession.mockImplementation((updated) => session.user.set(updated));
    fixture.componentRef.setInput('initialAction', 'authenticator'); fixture.detectChanges();
    const c = fixture.componentInstance;
    c.codes = ['old-recovery']; c.requestDisableAuthenticator(); c.verifiedDisable('verified-removal');
    const req = http.expectOne(api + 'auth/mfa/disable');
    expect(req.request.body).toEqual({ grant: 'verified-removal' });
    expect(req.request.headers.get('Authorization')).toBe('Bearer test-session');
    expect(c.authenticatorEnabled()).toBe(true);
    req.flush({ user: { ...user, mfa_enabled: false }, accessToken: 'rotated-session', message: 'Authenticator turned off. Other devices were signed out.' });
    http.expectOne(api + 'auth/sessions').flush([]);
    fixture.detectChanges();
    expect(session.startSession).toHaveBeenCalledOnce();
    expect(c.authenticatorEnabled()).toBe(false);
    expect(c.codes).toEqual([]);
    expect(root().textContent).toContain('Authenticator turned off');
    expect(root().querySelector('.security-disable-authenticator')).toBeNull();
  });
  it('preserves the enabled state and shows the server error when removal fails', () => {
    session.user.set({ ...user, mfa_enabled: true } as typeof user);
    fixture.componentRef.setInput('initialAction', 'authenticator'); fixture.detectChanges();
    const c = fixture.componentInstance;
    c.requestDisableAuthenticator(); c.verifiedDisable('expired-grant');
    http.expectOne(api + 'auth/mfa/disable').flush({ message: 'Verify your identity again.' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(c.authenticatorEnabled()).toBe(true);
    expect(session.startSession).not.toHaveBeenCalled();
    expect(root().querySelector('[role="alert"]')?.textContent).toContain('Verify your identity again.');
    expect(c.busy()).toBe(false);
  });

});
