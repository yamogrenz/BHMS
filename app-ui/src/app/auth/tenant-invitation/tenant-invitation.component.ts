import { LoadingSkeletonComponent } from '../../components/shared/loading-skeleton/loading-skeleton.component';
import { legalAcknowledgment } from '../../services/legal-policy';
import { LegalAcknowledgmentComponent } from '../../components/shared/legal-acknowledgment/legal-acknowledgment.component';
import { PasswordFeedbackComponent } from '../shared/password-feedback.component';
import { PasswordPolicyDirective, passwordProblem } from '../shared/password-policy';
import { UpfrontCostsComponent } from '../../components/shared/upfront-costs/upfront-costs.component';
import {
  firstRentDue,
  rentDueLabel,
  RentDueTiming,
} from '../../components/dashboard/leases/rent-schedule';
import { ProfilePhotoEditorComponent } from '../../components/shared/profile-photo-editor/profile-photo-editor.component';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import type { User } from '../../models';
import { RoomPhotosComponent } from '../../components/dashboard/shared/room-photos/room-photos.component';
interface InvitedLease {
  deposit_months?: number | null;
  deposit_amount?: number;
  rent_due_date?: string | null;
  rent_due_timing?: RentDueTiming;
  id: number;
  room_number: string;
  boarding_house_name: string;
  start_date: string;
  end_date: string | null;
  monthly_rate: number;
  property_rules?: string;
  room_image_urls?: string[];
}
interface Invitation {
  email: string;
  leases: InvitedLease[];
  expires_at: string;
}
@Component({
  selector: 'app-tenant-invitation',
  imports: [LoadingSkeletonComponent, 
    PasswordFeedbackComponent,
    PasswordPolicyDirective,
    UpfrontCostsComponent,
    FormsModule,LegalAcknowledgmentComponent,
    CurrencyPipe,
    DatePipe,
    RoomPhotosComponent,
    ProfilePhotoEditorComponent,
  ],
  templateUrl: './tenant-invitation.component.html',
  styleUrl: './tenant-invitation.component.css',
  host: { '[class.profile-setup]': 'claimed()' },
})
export class TenantInvitationComponent {
  readonly rentDueLabel = rentDueLabel;
  readonly firstRentDue = firstRentDue;
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(AuthSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly leaseReview = viewChild<ElementRef<HTMLElement>>('leaseReview');
  private readonly token =
    new URLSearchParams(this.route.snapshot.fragment || '').get('invitation') || '';
  readonly claimed = signal(false);
  readonly invitation = signal<Invitation | null>(null);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal('');
  fullName = '';
  phoneNumber = '';
  password = '';
  termsAccepted = false;
  privacyAcknowledged=false;platformTermsAccepted=false;
  showPassword = false;
  roomLabel(room: string): string {
    return /^(room|bedspace)\b/i.test(room) ? room : `Room ${room}`;
  }
  constructor() {
    this.reload();
    effect((onCleanup) => {
      const review = this.leaseReview()?.nativeElement;
      if (!review) {
        this.host.nativeElement.style.removeProperty('--invitation-account-offset');
        return;
      }
      const heading = review.querySelector<HTMLElement>('.review-heading h3');
      const align = () => {
        // Align the account title with the reserved-lease title, including wrapped headers.
        const offset = heading
          ? Math.max(0, heading.getBoundingClientRect().top - review.getBoundingClientRect().top)
          : 0;
        const value = Math.round(offset) + 'px';
        if (this.host.nativeElement.style.getPropertyValue('--invitation-account-offset') !== value)
          this.host.nativeElement.style.setProperty('--invitation-account-offset', value);
      };
      align();
      if (typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(align);
      for (const element of [review, review.querySelector('.review-heading'), heading])
        if (element) observer.observe(element);
      onCleanup(() => observer.disconnect());
    });
  }
  finishPhotoSetup(photo?: string): void {
    if (photo) this.session.updateProfilePhoto(photo);
    void this.router.navigate(['/dashboard'], { queryParams: { tab: 'leases' }, replaceUrl: true });
  }
  reload(): void {
    this.loading.set(true);
    this.error.set('');
    this.invitation.set(null);
    this.termsAccepted = false;this.privacyAcknowledged=false;this.platformTermsAccepted=false;
    if (!/^[A-Za-z0-9_-]{43}$/.test(this.token)) {
      this.loading.set(false);
      this.error.set('This invitation is invalid. Ask your property owner to resend it.');
      return;
    }
    this.http
      .post<Invitation>('http://localhost:5000/api/auth/tenant-invitations/preview', {
        token: this.token,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (invitation) => {
          this.invitation.set(invitation);
          this.loading.set(false);
        },
        error: (error) => {
          this.loading.set(false);
          this.error.set(error.error?.message || 'Could not load your invitation. Try again.');
        },
      });
  }
  submit(): void {
    const invitation = this.invitation();
    if (!invitation || this.saving()) return;
    if (!this.fullName.trim() || !this.phoneNumber.trim() || !this.termsAccepted) {
      this.error.set('Complete your name, phone number and password, and accept the lease terms.');
      return;
    }
    const problem = passwordProblem(this.password);
    if (problem) {
      this.error.set(problem);
      return;
    }
    if(!this.privacyAcknowledged||!this.platformTermsAccepted){this.error.set('Acknowledge the Privacy Notice and agree to the Terms of Use.');return;}
    this.saving.set(true);
    this.error.set('');
    this.http
      .post<{ user: User; accessToken: string }>(
        'http://localhost:5000/api/auth/tenant-invitations/claim',
        {
          token: this.token,
          fullName: this.fullName.trim(),
          phoneNumber: this.phoneNumber.trim(),
          password: this.password,
          termsAccepted: true,
          legal:legalAcknowledgment(this.privacyAcknowledged,this.platformTermsAccepted),
          leaseIds: invitation.leases.map((lease) => Number(lease.id)),
        },
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.password = '';
          this.saving.set(false);
          this.session.startSession(result.user, result.accessToken);
          this.claimed.set(true);
        },
        error: (error) => {
          this.saving.set(false);
          this.error.set(error.error?.message || 'Could not claim your account. Try again.');
        },
      });
  }
}
