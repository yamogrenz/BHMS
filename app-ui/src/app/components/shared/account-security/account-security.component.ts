import { LoadingSkeletonComponent } from '../loading-skeleton/loading-skeleton.component';
import { ActionConfirmationComponent } from '../../dashboard/shared/action-confirmation/action-confirmation.component';
import {
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Output,
  Input,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { timeout } from 'rxjs';
import { AuthSessionService } from '../../../services/auth-session.service';
import { passwordProblem } from '../../../auth/shared/password-policy';
import { StepUpComponent } from '../step-up/step-up.component';
import { User } from '../../../models';

export type SecurityAction = 'password' | 'authenticator' | 'devices';
interface PasswordChangeRequest {
  challenge: string;
  maskedEmail: string;
  expiresAt: string;
  serverNow: string;
  resendAvailableAt: string;
}
interface Device {
  id: string;
  user_agent: string;
  created_at: string;
  last_seen_at: string;
  current: boolean;
}
@Component({
  selector: 'app-account-security',
  standalone: true,
  imports: [StepUpComponent, LoadingSkeletonComponent, FormsModule, ActionConfirmationComponent],
  templateUrl: './account-security.component.html',
  styleUrl: './account-security.component.css',
})
export class AccountSecurityComponent {
  focusedAction: SecurityAction | null = null;
  @Input() set initialAction(value: SecurityAction | null) {
    this.focusedAction = value;
    if (value) this.selectAction(value);
  }
  @Output() backRequested = new EventEmitter<void>();
  back(): void {
    if (this.busy() || this.pendingSignOut()) return;
    this.leaveEditor(() => {
      this.codes = [];
      this.backRequested.emit();
    });
  }
  title(): string {
    return this.focusedAction === 'password'
      ? 'Change password'
      : this.focusedAction === 'authenticator'
        ? 'Authenticator'
        : this.focusedAction === 'devices'
          ? 'Signed-in devices'
          : 'Account security';
  }
  authenticatorEnabled(): boolean {
    return !!this.session.user()?.mfa_enabled || this.codes.length > 0;
  }
  @Output() dismissed = new EventEmitter<void>();
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly session = inject(AuthSessionService);
  readonly mode = signal<SecurityAction | null>(null);
  readonly passwordChange = signal<PasswordChangeRequest | null>(null);
  readonly emailError = signal('');
  readonly emailSeconds = signal(0);
  readonly resendSeconds = signal(0);
  emailCode = '';
  private emailDeadline = 0;
  private resendDeadline = 0;
  private readonly emailCodeField = viewChild<ElementRef<HTMLInputElement>>('emailCodeField');
  readonly keyCopyStatus = signal('');
  private readonly setupKey = viewChild<ElementRef<HTMLElement>>('setupKey');
  readonly showCurrentPassword = signal(false);
  readonly showNewPassword = signal(false);
  readonly error = signal('');
  readonly passwordError = signal('');
  readonly deviceError = signal('');
  readonly notice = signal('');
  readonly busy = signal(false);
  readonly sessions = signal<Device[]>([]);
  readonly devicesLoading = signal(false);
  readonly pendingSignOut = signal<
    { kind: 'all' } | { kind: 'device'; id: string; current: boolean } | null
  >(null);
  private readonly currentField = viewChild<ElementRef<HTMLInputElement>>('currentField');
  private readonly codeField = viewChild<ElementRef<HTMLInputElement>>('codeField');
  private readonly passwordAction = viewChild<ElementRef<HTMLButtonElement>>('passwordAction');
  private readonly authenticatorAction =
    viewChild<ElementRef<HTMLButtonElement>>('authenticatorAction');
  private restoreAction: SecurityAction | null = null;
  readonly verifyingSetup = signal(false);
  readonly verifyingDisable = signal(false);
  canDisableAuthenticator(): boolean {
    return ['owner', 'tenant'].includes(this.session.user()?.role || '') && this.authenticatorEnabled();
  }
  requestDisableAuthenticator(): void {
    if (!this.busy() && this.canDisableAuthenticator()) this.verifyingDisable.set(true);
  }
  verifiedDisable(grant: string): void {
    if (!this.verifyingDisable() || !this.canDisableAuthenticator() || this.busy()) return;
    this.verifyingDisable.set(false);
    this.action<{ user: User; accessToken: string; message: string }>('mfa/disable', { grant }, r => {
      this.session.startSession(r.user, r.accessToken);
      this.clearEditor();
      this.codes = [];
      this.mode.set(this.focusedAction ? 'authenticator' : null);
      this.notice.set(r.message);
      this.load();
    });
  }
  verifiedSetup(grant: string) {
    this.verifyingSetup.set(false);
    this.action<{setup:{secret:string};challenge:string}>('mfa/setup',{grant},r=>{this.secret=r.setup.secret;this.challenge=r.challenge;this.currentPassword='';});
  }
  currentPassword = '';
  password = '';
  code = '';
  secret = '';
  challenge = '';
  codes: string[] = [];
  constructor() {
    this.load();
    const emailTimer = setInterval(() => this.updateEmailTimers(), 1000);
    effect(() => this.emailCodeField()?.nativeElement.focus({ preventScroll: true }));
    effect(() => this.currentField()?.nativeElement.focus({ preventScroll: true }));
    effect(() => this.codeField()?.nativeElement.focus({ preventScroll: true }));
    effect(() => {
      const password = this.passwordAction(),
        authenticator = this.authenticatorAction();
      const target =
        this.restoreAction === 'password'
          ? password
          : this.restoreAction === 'authenticator'
            ? authenticator
            : null;
      if (target) {
        target.nativeElement.focus({ preventScroll: true });
        this.restoreAction = null;
      }
    });
    this.destroy.onDestroy(() => {
      clearInterval(emailTimer);
      this.clearEditor();
      this.codes = [];
    });
  }
  private options() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }) };
  }
  togglePassword(field: 'current' | 'new', input: HTMLInputElement) {
    if (this.busy()) return;
    const visible = field === 'current' ? this.showCurrentPassword : this.showNewPassword;
    visible.update((value) => !value);
    input.focus({ preventScroll: true });
  }
  private updateEmailTimers() {
    this.emailSeconds.set(Math.max(0, Math.ceil((this.emailDeadline - Date.now()) / 1000)));
    this.resendSeconds.set(Math.max(0, Math.ceil((this.resendDeadline - Date.now()) / 1000)));
  }
  emailTime() {
    const seconds = this.emailSeconds();
    return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0');
  }
  private acceptPasswordRequest(request: PasswordChangeRequest) {
    this.passwordChange.set(request);
    this.emailCode = '';
    this.emailError.set('');
    this.currentPassword = '';
    this.password = '';
    this.showCurrentPassword.set(false);
    this.showNewPassword.set(false);
    const now = Date.now(),
      serverNow = Date.parse(request.serverNow);
    this.emailDeadline = now + Math.max(0, Date.parse(request.expiresAt) - serverNow);
    this.resendDeadline = now + Math.max(0, Date.parse(request.resendAvailableAt) - serverNow);
    this.updateEmailTimers();
    this.emailCodeField()?.nativeElement.focus({ preventScroll: true });
  }
  async copySetupKey() {
    if (!this.secret || this.busy()) return;
    const value = this.secret;
    try {
      await navigator.clipboard.writeText(value);
      if (this.secret === value)
        this.keyCopyStatus.set('Setup key copied. Paste it into your authenticator.');
    } catch {
      if (this.secret !== value) return;
      const element = this.setupKey()?.nativeElement;
      if (element) {
        const range = document.createRange();
        range.selectNodeContents(element);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      this.keyCopyStatus.set('Copy the selected key using your device’s Copy option.');
    }
  }
  private clearEditor() {
    this.verifyingSetup.set(false);
    this.verifyingDisable.set(false);
    this.keyCopyStatus.set('');
    this.passwordChange.set(null);
    this.emailCode = '';
    this.emailError.set('');
    this.emailDeadline = 0;
    this.resendDeadline = 0;
    this.updateEmailTimers();
    this.showCurrentPassword.set(false);
    this.showNewPassword.set(false);
    this.currentPassword = '';
    this.password = '';
    this.code = '';
    this.secret = '';
    this.challenge = '';
    this.passwordError.set('');
    this.error.set('');
  }
  selectAction(action: SecurityAction) {
    if (this.busy() || this.passwordChange()) return;
    this.clearEditor();
    this.notice.set('');
    this.mode.set(action);
  }
  private leaveEditor(done: () => void) {
    const pending = this.passwordChange();
    if (pending)
      this.action('password-change/cancel', { challenge: pending.challenge }, () => {
        this.clearEditor();
        done();
      });
    else {
      this.clearEditor();
      done();
    }
  }
  cancelAction() {
    if (this.busy()) return;
    if (this.focusedAction) {
      this.close();
      return;
    }
    const previous = this.mode();
    this.leaveEditor(() => {
      this.restoreAction = previous;
      this.mode.set(null);
    });
  }
  close() {
    if (this.busy()) return;
    this.leaveEditor(() => {
      this.codes = [];
      this.dismissed.emit();
    });
  }
  newPasswordProblem() {
    return passwordProblem(this.password);
  }
  private failure(error: HttpErrorResponse, fallback: string) {
    this.busy.set(false);
    if (error.error?.code === 'CURRENT_PASSWORD_INVALID') {
      this.passwordError.set(error.error.message || 'Current password is incorrect. Try again.');
      this.currentPassword = '';
      this.showCurrentPassword.set(false);
      this.currentField()?.nativeElement.focus({ preventScroll: true });
    } else if (
      this.passwordChange() &&
      ['PASSWORD_CHANGE_CODE_INVALID', 'PASSWORD_CHANGE_EXPIRED'].includes(error.error?.code)
    ) {
      this.emailError.set(error.error.message);
      this.emailCode = '';
      if (error.error.code === 'PASSWORD_CHANGE_EXPIRED') {
        this.emailDeadline = 0;
        this.updateEmailTimers();
      }
      this.emailCodeField()?.nativeElement.focus({ preventScroll: true });
    } else {
      if (error.status === 429 && error.error?.retryAfter) {
        this.resendDeadline = Date.now() + error.error.retryAfter * 1000;
        this.updateEmailTimers();
      }
      this.error.set(error.error?.message || fallback);
    }
  }
  load() {
    this.devicesLoading.set(true);
    this.http
      .get<Device[]>('http://localhost:5000/api/auth/sessions', this.options())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.sessions.set(r);
          this.devicesLoading.set(false);
          this.deviceError.set('');
        },
        error: () => { this.devicesLoading.set(false); this.deviceError.set('Could not load signed-in devices.'); },
      });
  }
  private action<T>(path: string, body: object, done: (response: T) => void) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.passwordError.set('');
    this.notice.set('');
    this.http
      .post<T>('http://localhost:5000/api/auth/' + path, body, this.options())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          done(r);
        },
        error: (e) => this.failure(e, 'Could not complete this action. Try again.'),
      });
  }
  setup() { if(this.mode()==='authenticator' && !this.busy() && !this.secret) this.verifyingSetup.set(true); }
  verify() {
    if (
      this.mode() !== 'authenticator' ||
      !this.secret ||
      !this.challenge ||
      !/^\d{6}$/.test(this.code) ||
      this.busy()
    )
      return;
    this.action<{ user: User; accessToken: string; recoveryCodes?: string[] }>(
      'mfa/verify',
      { challenge: this.challenge, code: this.code },
      (r) => {
        this.session.startSession(r.user, r.accessToken);
        this.clearEditor();
        this.mode.set(this.focusedAction ? 'authenticator' : null);
        this.codes = r.recoveryCodes || [];
        this.notice.set('Authenticator enabled. Save your recovery codes privately.');
        this.load();
      },
    );
  }
  change() {
    if (
      this.mode() !== 'password' ||
      this.passwordChange() ||
      !this.currentPassword ||
      this.newPasswordProblem() ||
      this.busy()
    )
      return;
    this.action<PasswordChangeRequest>(
      'password-change/request',
      { currentPassword: this.currentPassword, password: this.password },
      (response) => this.acceptPasswordRequest(response),
    );
  }
  confirmPasswordChange() {
    const pending = this.passwordChange();
    if (!pending || !/^\d{6}$/.test(this.emailCode) || this.emailSeconds() <= 0 || this.busy())
      return;
    this.emailError.set('');
    this.action(
      'password-change/confirm',
      { challenge: pending.challenge, code: this.emailCode },
      () => {
        this.clearEditor();
        this.mode.set(null);
        this.session.expireSession(this.session.token());
      },
    );
  }
  resendPasswordCode() {
    const pending = this.passwordChange();
    if (!pending || this.resendSeconds() > 0 || this.emailSeconds() <= 0 || this.busy()) return;
    this.action<PasswordChangeRequest>(
      'password-change/resend',
      { challenge: pending.challenge },
      (response) => this.acceptPasswordRequest(response),
    );
  }
  revoke(id: string, current: boolean) {
    if (this.busy() || this.pendingSignOut()) return;
    this.deviceError.set('');
    this.error.set('');
    this.pendingSignOut.set({ kind: 'device', id, current });
  }
  all() {
    if (this.busy() || this.pendingSignOut()) return;
    this.deviceError.set('');
    this.error.set('');
    this.pendingSignOut.set({ kind: 'all' });
  }
  cancelSignOut() {
    if (!this.busy()) this.pendingSignOut.set(null);
  }
  async confirmSignOut() {
    const pending = this.pendingSignOut();
    if (!pending || this.busy()) return;
    if (pending.kind === 'all' || pending.current) {
      this.busy.set(true);
      try { await this.session.logout('/auth/login', pending.kind === 'all' ? 'all' : 'current'); }
      catch { /* Shared sign-out screen offers retry. */ }
      finally { this.busy.set(false); this.pendingSignOut.set(null); }
    } else this.performRevoke(pending.id, false);
  }
  private performRevoke(id: string, current: boolean) {
    if (this.busy()) return;
    this.busy.set(true);
    this.deviceError.set('');
    this.http
      .delete('http://localhost:5000/api/auth/sessions/' + id, this.options())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.pendingSignOut.set(null);
          if (current) this.session.expireSession(this.session.token());
          else this.load();
        },
        error: () => {
          this.busy.set(false);
          this.deviceError.set('Could not sign out this device. Try again.');
        },
      });
  }
}
