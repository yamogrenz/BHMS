import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, timeout } from 'rxjs';
import { Router } from '@angular/router';
import { accountRole } from '../../account-role';
import { User } from '../../models';
import { AuthSessionService } from '../../services/auth-session.service';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './login.component.html',
  styleUrls: ['./login.component.css', '../../components/auth-shell/auth-form-controls.css'],
})
export class LoginComponent {
  private readonly http = inject(HttpClient);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly session = inject(AuthSessionService);
  private readonly destroy = inject(DestroyRef);
  emailRequired = false;
  maskedEmail = '';
  cooldown = 0;
  private cooldownUntil = 0;
  showSpinner = false;
  private spinnerTimer?: ReturnType<typeof setTimeout>;
  private navigating = false;
  private beginLoading(): void {
    this.loading = true;
    this.changeDetector.markForCheck();
    clearTimeout(this.spinnerTimer);
    this.showSpinner = false;
    this.spinnerTimer = setTimeout(() => {
      this.showSpinner = this.loading;
      this.changeDetector.markForCheck();
    }, 150);
  }
  private endLoading(): void {
    clearTimeout(this.spinnerTimer);
    this.loading = false;
    this.showSpinner = false;
    this.changeDetector.markForCheck();
  }
  constructor() {
    const timer = setInterval(() => { this.cooldown = Math.max(0, Math.ceil((this.cooldownUntil - Date.now()) / 1000)); this.changeDetector.markForCheck(); }, 1000);
    this.destroy.onDestroy(() => { clearInterval(timer); clearTimeout(this.spinnerTimer); this.form.password = ''; this.code = ''; });
  }
  private accept(response: any): void {
    this.form.password = ''; this.code = '';
    if (response.mfaRequired || response.emailRequired) {
      this.challenge = response.challenge || ''; this.setup = response.setup || null;
      this.emailRequired = !!response.emailRequired; this.maskedEmail = response.maskedEmail || ''; return;
    }
    this.pending = response;
    if (response.recoveryCodes) { this.recoveryCodes = response.recoveryCodes; return; }
    this.finish();
  }
  private failure(error: any): void {
    const retry = Number(error.error?.retryAfter || error.headers?.get?.('Retry-After') || 60);
    if (error.status === 429) { this.cooldown = Math.min(900, Math.max(1, retry || 60)); this.cooldownUntil = Date.now() + this.cooldown * 1000; }
    this.errorMessage = error.status === 429 ? 'Too many attempts. Wait for the countdown, then try again.'
      : error.status === 0 || error.name === 'TimeoutError' ? 'We could not connect. Check your internet connection and try again.'
      : error.error?.message || 'Unable to sign in. Please try again.';
  }
  form = { email: '', password: '' };
  loading = false;
  showPassword = false;
  errorMessage = '';
  challenge = '';
  code = '';
  setup: { secret: string; uri: string } | null = null;
  recoveryCodes: string[] = [];
  pending: { user: User; accessToken: string } | null = null;
  finish(): void {
    if (!this.pending || this.navigating) return;
    this.navigating = true;
    if (!this.loading) this.beginLoading();
    const manager = accountRole(this.pending.user) === 'manager';
    this.session.startSession(this.pending.user, this.pending.accessToken);
    this.pending = null;
    let invited = false;
    try { invited = !!sessionStorage.getItem('kalirent_manager_invitation'); } catch { /* Optional storage. */ }
    const fallback = this.session.ownerOnboarding() ? '/owner-onboarding' : manager ? '/property-team' : '/dashboard';
    void Promise.resolve(this.router.navigateByUrl(invited ? '/manager-invitation' : (this.session.returnAfterLogin?.(fallback) ?? fallback))).then(opened => {
      if (opened === false) throw new Error('Navigation cancelled.');
    }).catch(() => {
      this.errorMessage = 'You are signed in, but we could not open your account. Reload this page to continue.';
    }).finally(() => { this.navigating = false; this.endLoading(); });
  }
  back(): void {
    if (this.loading) return;
    this.challenge = '';
    this.code = '';
    this.setup = null;
    this.emailRequired = false;
    this.form.password = '';
    this.errorMessage = '';
  }

  submit(): void {
    if (this.loading || this.cooldown) return;
    this.beginLoading();
    this.errorMessage = '';
    this.http
      .post<{
        user: User;
        accessToken: string;
        mfaRequired?: boolean;
        challenge?: string;
        setup?: { secret: string; uri: string };
        recoveryCodes?: string[];
      }>(
        'http://localhost:5000/api/auth/' + (this.challenge ? (this.emailRequired ? 'login-email/verify' : 'mfa/verify') : 'login'),
        this.challenge ? { challenge: this.challenge, code: this.code } : this.form,
      )
      .pipe(
        timeout({ first: 10000 }),
        takeUntilDestroyed(this.destroy),
        finalize(() => {
          if (!this.navigating) this.endLoading();
        }),
      )
      .subscribe({
        next: (response) => this.accept(response),
        error: (error) => this.failure(error),
      });
  }

  openRecovery(): void {
    if (this.loading) return;
    void this.router.navigateByUrl('/auth/forgot-password');
  }
  openSignup(): void {
    if (this.loading) return;
    let invitation = '';
    try { invitation = sessionStorage.getItem('kalirent_manager_invitation') || ''; } catch { /* Optional storage. */ }
    void this.router.navigateByUrl('/auth/signup' + (/^[A-Za-z0-9_-]{43}$/.test(invitation) ? '#invitation=' + invitation : ''));
  }
}
