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
  styleUrl: './login.component.css',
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

  submit(): void {
    this.loading = true;
    this.errorMessage = '';
    this.http
      .post<{ user: User; accessToken: string }>(
        'http://localhost:5000/api/auth/login',
        this.form,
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
          this.session.startSession(response.user, response.accessToken);
          this.router.navigateByUrl('/dashboard');
        },
        error: (error) => {
          this.errorMessage =
            error.name === 'TimeoutError'
              ? 'The server took too long to respond. Start the backend with npm start.'
              : (error.error?.message ?? 'Unable to log in.');
        },
      });
  }

  openSignup(): void {
    this.router.navigateByUrl('/auth/signup');
  }
}
