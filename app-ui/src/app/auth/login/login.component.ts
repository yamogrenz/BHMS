import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { finalize, timeout } from 'rxjs';
import { Router } from '@angular/router';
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
    if (!this.pending) return;
    this.session.startSession(this.pending.user, this.pending.accessToken);
    this.pending = null;
    void this.router.navigateByUrl(
      this.session.returnAfterLogin?.(
        this.session.ownerOnboarding() ? '/owner-onboarding' : '/dashboard',
      ) ?? (this.session.ownerOnboarding() ? '/owner-onboarding' : '/dashboard'),
    );
  }
  back(): void {
    this.challenge = '';
    this.code = '';
    this.setup = null;
    this.form.password = '';
    this.errorMessage = '';
  }

  submit(): void {
    if (this.loading) return;
    this.loading = true;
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
        'http://localhost:5000/api/auth/' + (this.challenge ? 'mfa/verify' : 'login'),
        this.challenge ? { challenge: this.challenge, code: this.code } : this.form,
      )
      .pipe(
        timeout({ first: 10000 }),
        finalize(() => {
          this.loading = false;
          this.changeDetector.markForCheck();
        }),
      )
      .subscribe({
        next: (response) => {
          this.form.password = '';
          if (response.mfaRequired) {
            this.challenge = response.challenge || '';
            this.setup = response.setup || null;
            return;
          }
          this.pending = response;
          if (response.recoveryCodes) {
            this.recoveryCodes = response.recoveryCodes;
            return;
          }
          this.finish();
        },
        error: (error) => {
          this.errorMessage =
            error.name === 'TimeoutError'
              ? 'The server took too long to respond. Start the backend with npm start.'
              : (error.error?.message ?? 'Unable to log in.');
        },
      });
  }

  openRecovery(): void {
    void this.router.navigateByUrl('/auth/forgot-password');
  }
  openSignup(): void {
    this.router.navigateByUrl('/auth/signup');
  }
}
