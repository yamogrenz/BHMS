import { legalAcknowledgment } from '../../services/legal-policy';
import { LegalAcknowledgmentComponent } from '../../components/shared/legal-acknowledgment/legal-acknowledgment.component';
import { PasswordFeedbackComponent } from '../shared/password-feedback.component';
import { PasswordPolicyDirective, passwordProblem } from '../shared/password-policy';
import { ProfilePhotoEditorComponent } from '../../components/shared/profile-photo-editor/profile-photo-editor.component';
import { HttpClient } from '@angular/common/http';
import { ChangeDetectorRef, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { finalize, timeout } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { User } from '../../models';
@Component({
  selector: 'app-signup',
  standalone: true,
  imports: [
    FormsModule,
    LegalAcknowledgmentComponent,
    ProfilePhotoEditorComponent,
    PasswordFeedbackComponent,
    PasswordPolicyDirective,
  ],
  templateUrl: './signup.component.html',
  styleUrls: ['./signup.component.css', '../../components/auth-shell/auth-form-controls.css'],
  host: { '[class.signup-form]': "view === 'form' && !profileSetupToken" },
})
export class SignupComponent {
  managerInvitation = '';
  invitationReady = false;
  constructor() {
    const fragment = inject(ActivatedRoute).snapshot.fragment || (history.state?.managerSignupInvitation ? 'invitation=' + history.state.managerSignupInvitation : '');
    const match = /^invitation=([A-Za-z0-9_-]{43})$/.exec(fragment);
    if (!match) return;
    this.managerInvitation = match[1];
    try { sessionStorage.setItem('kalirent_manager_invitation', match[1]); } catch { /* Optional storage. */ }
    history.replaceState({ ...history.state, managerSignupInvitation: match[1] }, '', location.pathname + location.search);
    this.form.role = 'owner'; this.view = 'form'; this.loading = true;
    this.http.post<{email:string}>('http://localhost:5000/api/property-team/invitations/preview', {token:match[1]})
      .pipe(timeout(15000), finalize(()=>{this.loading=false;this.changeDetector.markForCheck();}))
      .subscribe({next:invite=>{this.form.email=invite.email;this.invitationReady=true;},
        error:e=>{this.errorMessage=e.error?.message || 'Could not check your invitation. Reopen the invitation to try again.';}});
  }
  showPassword = false;
  privacyAcknowledged = false;
  termsAccepted = false;
  private readonly http = inject(HttpClient);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly session = inject(AuthSessionService);
  form = {
    fullName: '',
    email: '',
    password: '',
    phoneNumber: '',
    role: 'tenant',
  };
  view: 'choice' | 'form' = 'choice';
  profileSetupToken = '';
  registrationMessage = '';
  challenge = '';
  code = '';
  verifyRegistration(): void {
    if (this.loading) return;
    this.loading = true;
    this.errorMessage = '';
    this.http
      .post<{ user: User; accessToken: string; profileSetupToken: string }>(
        'http://localhost:5000/api/auth/verify-registration',
        { challenge: this.challenge, code: this.code },
      )
      .pipe(
        finalize(() => {
          this.loading = false;
          this.changeDetector.markForCheck();
        }),
      )
      .subscribe({
        next: (r) => {
          this.session.startSession(r.user, r.accessToken);
          this.challenge = '';
          if (this.isOwner) {
            void this.router.navigateByUrl('/owner-onboarding');
            return;
          }
          this.profileSetupToken = r.profileSetupToken;
          this.registrationMessage = 'Your email is verified and your account is ready.';
        },
        error: (e) => {
          this.errorMessage = e.error?.message || 'Could not verify the code.';
        },
      });
  }
  loading = false;
  errorMessage = '';
  chooseRole(role: 'tenant' | 'owner') {
    this.form.role = role;
    this.view = 'form';
    this.errorMessage = '';
  }
  backToRoleChoice() {
    if (this.managerInvitation) { void this.router.navigateByUrl('/manager-invitation'); return; }
    if (!this.loading) {
      this.view = 'choice';
      this.errorMessage = '';
    }
  }
  get isOwner() {
    return this.form.role === 'owner';
  }
  submit() {
    if (this.loading || (this.managerInvitation && !this.invitationReady)) return;
    const problem = passwordProblem(this.form.password);
    if (problem) {
      this.errorMessage = problem;
      return;
    }
    if (!this.privacyAcknowledged || !this.termsAccepted) {
      this.errorMessage = 'Acknowledge the Privacy Notice and agree to the Terms of Use.';
      return;
    }
    this.loading = true;
    this.errorMessage = '';
    const owner = this.isOwner;
    this.http
      .post<{ challenge: string; message: string }>(
        'http://localhost:5000/api/auth/' + (owner ? 'owner-onboarding/register' : 'signup'),
        { ...this.form, ...(this.managerInvitation ? { managerInvitation: this.managerInvitation } : {}), legal: legalAcknowledgment(this.privacyAcknowledged, this.termsAccepted) },
      )
      .pipe(
        timeout({ first: 15000 }),
        finalize(() => {
          this.loading = false;
          this.changeDetector.markForCheck();
        }),
      )
      .subscribe({
        next: (r) => {
          this.form.password = '';
          this.challenge = r.challenge;
          this.registrationMessage = r.message;
        },
        error: (e) =>
          (this.errorMessage =
            e.name === 'TimeoutError'
              ? 'The request took too long. Please try again.'
              : e.error?.message || 'Unable to create account.'),
      });
  }
  openLogin() {
    void this.router.navigateByUrl('/auth/login');
  }
}
