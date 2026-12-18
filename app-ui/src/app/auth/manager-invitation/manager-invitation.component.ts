import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, OnInit, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, timeout } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { LoadingSkeletonComponent } from '../../components/shared/loading-skeleton/loading-skeleton.component';
import { BrandLogoComponent } from '../../components/brand-logo/brand-logo.component';

interface ManagerInvitation {
  id: string; email: string; property_id: number; name: string; owner_name: string;
  permissions: string[]; expires_at: string; access_expires_at: string | null;
}
@Component({
  selector: 'app-manager-invitation',
  imports: [CommonModule, RouterLink, LoadingSkeletonComponent, BrandLogoComponent],
  templateUrl: './manager-invitation.component.html',
  styleUrl: './manager-invitation.component.css',
})
export class ManagerInvitationComponent implements OnInit {
  readonly session = inject(AuthSessionService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly invitation = signal<ManagerInvitation | null>(null);
  token = '';
  readonly acceptedPropertyId = signal<number | null>(null);
  private readonly injector = inject(Injector);
  private readonly confirmationHeading = viewChild<ElementRef<HTMLHeadingElement>>('confirmationHeading');
  private readonly labels: Record<string, string> = {
    rooms: 'View rooms', edit_rooms: 'Edit room descriptions and visibility', edit_rooms_full: 'Full room editing', bookings: 'View booking requests',
    review_bookings: 'Accept and decline bookings', visits: 'View visit requests', manage_visits: 'Approve and decline visits',
    maintenance: 'View maintenance requests', manage_maintenance: 'Respond to maintenance requests',
    leases: 'View lease summaries', create_leases: 'Create leases', payments: 'View payment summaries', messages: 'View tenant conversations and internal notes', reply_messages: 'Reply to tenants, manage conversations and add notes', reviews: 'View and report property reviews',
  };
  get matchingAccount() {
    return !!this.invitation() && this.session.user()?.email?.trim().toLowerCase() === this.invitation()!.email.toLowerCase();
  }
  get verificationStep() {
    const user = this.session.user();
    if (user?.role !== 'owner') return null;
    if (!user.email_verified_at) return 'email';
    if (!this.session.ownerOnboarding()) return null;
    if (user.owner_application_status === 'pending') return 'review';
    if (user.owner_application_status === 'rejected') return 'decision';
    return user.account_type === 'manager' ? 'documents' : 'prepare';
  }
  permissionLabel(permission: string) {
    if (permission === 'full_management') return 'Full management access including property edits, room creation, lease management, billing, reports and payment verification. Receiving accounts and team access remain with the owner.';
    return this.labels[permission] || permission.replaceAll('_', ' '); }
  ngOnInit() {
    const fragment = this.route.snapshot.fragment || '';
    const match = /^invitation=([A-Za-z0-9_-]{43})$/.exec(fragment);
    // An explicit malformed link must not fall back to an older saved invitation.
    if (fragment && !match) { this.loading.set(false); this.error.set('This invitation link is invalid. Ask the owner to resend it.'); return; }
    try {
      this.token = match?.[1] || sessionStorage.getItem('kalirent_manager_invitation') || '';
      if (match) sessionStorage.setItem('kalirent_manager_invitation', this.token);
    } catch { this.token = match?.[1] || ''; }
    if (!/^[A-Za-z0-9_-]{43}$/.test(this.token)) {
      this.loading.set(false); this.error.set('Open the manager invitation from your email to continue.'); return;
    }
    // Remove the token from the address bar; send it only in API request bodies.
    history.replaceState(history.state, '', location.pathname + location.search);
    this.http.post<ManagerInvitation>('http://localhost:5000/api/property-team/invitations/preview', { token: this.token })
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({ next: invite => { this.invitation.set(invite); this.loading.set(false); },
        error: error => { this.error.set(error.error?.message || 'Could not load your invitation. Reopen the email link to try again.'); this.loading.set(false); } });
  }
  async switchAccount(signup: boolean) {
    if (this.busy() || !this.invitation()) return;
    this.busy.set(true); this.error.set('');
    try {
      // Switching accounts is explicit; never replace the property owner's session silently.
      await this.session.logout(signup ? '/auth/signup#invitation=' + this.token : '/auth/login');
    } catch (error) { this.error.set((error as Error).message || 'Could not switch accounts. Try again.'); }
    finally { this.busy.set(false); }
  }
  leaveInvitation(destination: '/dashboard' | '/dashboard?tab=support' | '/property-team' | '/owner-onboarding') {
    this.clearSavedInvitation();
    return this.router.navigateByUrl(destination, { replaceUrl: true });
  }

  private clearSavedInvitation() {
    try { sessionStorage.removeItem('kalirent_manager_invitation'); } catch { /* Optional storage. */ }
  }

  async continueInvitation() {
    const invite = this.invitation();
    if (this.busy() || this.acceptedPropertyId() || !invite || !this.matchingAccount || this.session.user()?.role !== 'owner') return;
    const step = this.verificationStep;
    this.busy.set(true);
    this.error.set('');
    try {
      if (step) {
        if (step === 'prepare') {
          await firstValueFrom(this.http.post(
            'http://localhost:5000/api/property-team/invitations/prepare', { token: this.token },
            { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }) },
          ).pipe(timeout(15000), takeUntilDestroyed(this.destroy)));
        }
        await this.router.navigateByUrl('/owner-onboarding');
        return;
      }
      const result = await firstValueFrom(this.http.post<{ propertyId: number }>(
        'http://localhost:5000/api/property-team/invitations/accept', { token: this.token },
        { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }) },
      ).pipe(timeout(15000), takeUntilDestroyed(this.destroy)));
      this.clearSavedInvitation();
      this.acceptedPropertyId.set(result.propertyId);
      afterNextRender(() => this.confirmationHeading()?.nativeElement.focus(), { injector: this.injector });
    } catch (error: any) {
      this.error.set(error.error?.message || 'Could not continue. Try again.');
    } finally {
      this.busy.set(false);
    }
  }
}
