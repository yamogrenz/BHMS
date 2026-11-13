import { PasswordFeedbackComponent } from '../shared/password-feedback.component';
import { PasswordPolicyDirective, passwordProblem } from '../shared/password-policy';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { finalize, interval } from 'rxjs';
@Component({
  selector: 'app-password-recovery',
  imports: [FormsModule, RouterLink, PasswordFeedbackComponent, PasswordPolicyDirective],
  templateUrl: './password-recovery.component.html',
  styleUrls: [
    '../../components/auth-shell/auth-form-controls.css',
    './password-recovery.component.css',
  ],
})
export class PasswordRecoveryComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private challenge = '';
  private resetToken = '';
  readonly step = signal<'email' | 'code' | 'password' | 'done'>('email');
  email = '';
  code = '';
  password = '';
  showPassword = false;
  confirm = '';
  readonly busy = signal(false);
  readonly resendSeconds = signal(0);
  readonly message = signal('');
  readonly error = signal('');
  constructor() {
    interval(1000)
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        this.resendSeconds.update((value) => Math.max(0, value - 1));
      });
  }
  submit(): void {
    if (this.busy() || this.step() === 'done') return;
    this.error.set('');
    this.message.set('');
    if (this.step() === 'email') {
      this.requestCode();
      return;
    }
    if (this.step() === 'code' && !/^\d{6}$/.test(this.code.trim())) {
      this.error.set('Enter the six-digit code from your email.');
      return;
    }
    if (
      this.step() === 'password' &&
      (passwordProblem(this.password) ||
        this.password.normalize('NFC') !== this.confirm.normalize('NFC'))
    ) {
      this.error.set('Use matching passwords with 15–128 characters.');
      return;
    }
    const verifying = this.step() === 'code';
    this.busy.set(true);
    this.http
      .post<{ message: string; token?: string }>(
        'http://localhost:5000/api/auth/' + (verifying ? 'verify-reset-code' : 'reset-password'),
        verifying
          ? { challenge: this.challenge, code: this.code.trim() }
          : { token: this.resetToken, password: this.password },
      )
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (verifying) {
            if (!result.token) {
              this.error.set('Could not verify the code. Please try again.');
              return;
            }
            this.resetToken = result.token;
            this.challenge = '';
            this.code = '';
            this.step.set('password');
          } else {
            this.resetToken = '';
            this.password = '';
            this.confirm = '';
            this.step.set('done');
          }
          this.message.set(result.message);
        },
        error: (error) =>
          this.error.set(
            error.error?.message || 'Could not process this request. Please try again.',
          ),
      });
  }
  requestCode(): void {
    if (this.busy() || this.resendSeconds() > 0) return;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(this.email.trim()) || this.email.trim().length > 254) {
      this.error.set('Enter a valid email address.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    this.http
      .post<{ message: string; challenge: string }>(
        'http://localhost:5000/api/auth/forgot-password',
        { email: this.email.trim().toLowerCase() },
      )
      .pipe(
        takeUntilDestroyed(this.destroyRef),
        finalize(() => this.busy.set(false)),
      )
      .subscribe({
        next: (result) => {
          if (!result.challenge) {
            this.error.set('Could not request a code. Please try again.');
            return;
          }
          this.challenge = result.challenge;
          this.resetToken = '';
          this.code = '';
          this.email = this.email.trim().toLowerCase();
          this.step.set('code');
          this.resendSeconds.set(60);
          this.message.set(result.message);
        },
        error: (error) =>
          this.error.set(error.error?.message || 'Could not request a code. Please try again.'),
      });
  }
  startOver(): void {
    if (this.busy()) return;
    this.challenge = '';
    this.resetToken = '';
    this.code = '';
    this.password = '';
    this.confirm = '';
    this.error.set('');
    this.message.set('');
    this.step.set('email');
  }
}
