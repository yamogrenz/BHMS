import { LoadingSkeletonComponent } from '../../components/shared/loading-skeleton/loading-skeleton.component';
import { IDENTITY_CONSENT_VERSION } from '../../services/legal-policy';
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, HostListener, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrandLogoComponent } from '../../components/brand-logo/brand-logo.component';
import { ProfileAvatarComponent } from '../../components/shared/profile-avatar/profile-avatar.component';
import { ProfilePhotoEditorComponent } from '../../components/shared/profile-photo-editor/profile-photo-editor.component';
import { SupportComponent } from '../../components/dashboard/support/support.component';
import { SupportService } from '../../services/support.service';
import { EditorConfirmationComponent } from '../../components/dashboard/shared/editor-confirmation/editor-confirmation.component';
import { automaticRefresh } from '../../services/automatic-refresh';
import { transientMessage } from '../../services/transient-message';
import { OwnerApplication, OwnerOnboardingService } from './owner-onboarding.service';
import { OwnerDocumentComponent } from './owner-document.component';
import { VerificationRecordComponent, verificationStatusLabel } from './verification-record.component';
@Component({
  selector: 'app-owner-onboarding',
  imports: [VerificationRecordComponent, LoadingSkeletonComponent,
    CommonModule,
    FormsModule,
    RouterLink,
    BrandLogoComponent,
    ProfilePhotoEditorComponent,
    ProfileAvatarComponent,
    SupportComponent,
    OwnerDocumentComponent,
    EditorConfirmationComponent,
  ],
  templateUrl: './owner-onboarding.component.html',
  styleUrls: ['./owner-onboarding.component.css','./owner-onboarding-state.css'],
})
export class OwnerOnboardingComponent {
  readonly service = inject(OwnerOnboardingService);
  readonly session = this.service.session;
  readonly support = inject(SupportService);
  private readonly router = inject(Router);
  private readonly destroy = inject(DestroyRef);
  readonly historyRequested = inject(ActivatedRoute).snapshot?.fragment === 'verification-history';
  readonly application = signal<OwnerApplication | null>(null);
  readonly historyView = computed(() => this.historyRequested && (!this.application() || this.application()?.status === 'approved'));
  readonly busy = signal(false);
  readonly documentReads=signal(new Set<string>());
  readonly documentReading=computed(()=>this.documentReads().size>0);
  documentRead(kind:string,busy:boolean):void {this.documentReads.update(current=>{const next=new Set(current);if(busy)next.add(kind);else next.delete(kind);return next;});}
  readonly error = signal('');
  readonly notice = transientMessage();
  readonly tab = signal<'application' | 'support'>('application');
  readonly photo = signal(true);
  readonly photoBusy = signal(false);
  readonly discard = signal(false);
  readonly confirmSubmit = signal(false);
  readonly draft = signal<Partial<Record<'government_id' | 'authorization', string | null>>>({});
  readonly dirty = computed(
    () =>
      !!this.application() &&
      (Object.keys(this.draft()).length > 0 ||
        this.applicantType() !== this.application()?.applicantType),
  );
  readonly applicantType = signal<'owner' | 'manager'>('owner');
  get hasManagerInvitation() {
    try {
      return /^[A-Za-z0-9_-]{43}$/.test(sessionStorage.getItem('kalirent_manager_invitation') || '');
    } catch {
      return false;
    }
  }
  readonly editable = computed(
    () =>
      ['draft', 'changes_requested'].includes(this.application()?.status || '') &&
      !!this.application()?.user.email_verified_at,
  );
  readonly managerDocumentCount = computed(() =>
    (['government_id', 'authorization'] as const).filter(kind => this.hasDocument(kind)).length,
  );

  get managerSubmitHint() {
    if (this.documentReading()) return 'Preparing your document…';
    if (!this.identityConsent()) return 'Give permission above to enable uploads.';
    if (this.managerDocumentCount() < 2) return 'Add both documents to continue.';
    if (!this.accepted) return 'Confirm your documents are ready to submit.';
    return 'After approval, you can accept the property invitation.';
  }

  readonly remaining = signal(0);
  code = '';
  challenge = '';
  accepted = false;
  readonly identityConsent=signal(false);readonly identityConsentVersion=IDENTITY_CONSENT_VERSION;
  private until = 0;
  private loading = false;
  private signOutPending = false;
  private leaveDecision?: (leave: boolean) => void;
  constructor() {
    this.load();
    const stop = automaticRefresh(() => this.load(true));
    const timer = setInterval(
      () => this.remaining.set(Math.max(0, Math.ceil((this.until - Date.now()) / 1000))),
      1000,
    );
    this.destroy.onDestroy(() => {
      stop();
      clearInterval(timer);
    });
  }
  load(background = false) {
    if (this.loading || this.busy() || this.photoBusy() || this.documentReading()) return;
    this.loading = true;
    this.service
      .load()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (row) => {
          this.loading = false;
          if (background && (this.dirty() || this.identityConsent()&&!this.application()?.identityConsent)) {
            return;
          }
          this.application.set(row);
          this.identityConsent.set(row.identityConsent?.version===IDENTITY_CONSENT_VERSION);
          this.applicantType.set(row.applicantType);
          this.session.updateUser(row.user);
          if (!background) this.error.set('');
        },
        error: (e) => {
          this.loading = false;
          if (!background)
            this.error.set(e.error?.message || 'Could not load your application. Try again.');
        },
      });
  }
  photoSaved(url: string) {
    this.session.updateProfilePhoto(url);
    this.application.update((row) => row ? { ...row, user: { ...row.user, profile_image: url } } : row);
    this.photo.set(false);
    this.notice.set(this.applicantType() === 'manager' ? 'Profile photo saved.' : 'Profile photo saved. Continue your owner application when you are ready.');
  }
  skipPhoto() {
    this.photo.set(false);
    this.notice.set('Profile photo skipped. You can add one later from your account menu.');
  }
  source(kind: string) {
    return this.application()?.documents.find((d) => d.kind === kind)?.url || '';
  }
  document(kind: 'government_id' | 'authorization', value: string | null) {
    this.draft.update((d) => ({ ...d, [kind]: value }));
  }
  hasDocument(kind: 'government_id' | 'authorization') {
    const d = this.draft();
    return kind in d ? !!d[kind] : !!this.source(kind);
  }
  requestCode() {
    if (this.busy() || this.remaining()) return;
    this.busy.set(true);
    this.error.set('');
    this.service
      .requestCode()
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          if (r.verified) {
            this.load();
            return;
          }
          this.challenge = r.challenge || '';
          this.until = Date.now() + (r.retryAfter || 60) * 1000;
          this.remaining.set(r.retryAfter || 60);
          this.notice.set('Code sent. Check your inbox and spam folder.');
        },
        error: (e) => {
          this.busy.set(false);
          const wait = Number(e.error?.retryAfter || e.headers?.get('Retry-After') || 0);
          if (wait) {
            this.until = Date.now() + wait * 1000;
            this.remaining.set(wait);
          }
          this.error.set(e.error?.message || 'Could not send your code. Try again.');
        },
      });
  }
  verify() {
    if (this.busy() || !/^\d{6}$/.test(this.code) || !this.challenge) return;
    this.busy.set(true);
    this.error.set('');
    this.service
      .verify(this.challenge, this.code)
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.code = '';
          this.challenge = '';
          this.notice.set('Email verified. Complete your identity details below.');
          this.load();
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(e.error?.message || 'Could not verify this code.');
        },
      });
  }
  save(submit = false) {
    const a = this.application();
    if (!a || this.busy() || this.documentReading() || !this.editable() || (!submit && !this.dirty())) return;
    if((submit||Object.values(this.draft()).some(value=>value!==null))&&!this.identityConsent()){this.error.set('Give permission for identity verification before uploading documents.');return;}
    this.busy.set(true);
    this.error.set('');
    this.service
      .save({
        version: a.version,
        applicantType: this.applicantType(),
        documents: this.draft(),
        submit,
        accepted: this.accepted,
        identityConsent:this.identityConsent(),identityConsentVersion:IDENTITY_CONSENT_VERSION,
      })
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          this.busy.set(false);
          this.confirmSubmit.set(false);
          this.draft.set({});
          this.accepted = false;
          this.notice.set(r.message);
          this.load();
        },
        error: (e) => {
          this.busy.set(false);
          this.confirmSubmit.set(false);
          this.error.set(e.error?.message || 'Your draft is kept. Please try again.');
        },
      });
  }
  requestSubmit() {
    if(!this.identityConsent()){this.error.set('Give permission for identity verification.');return;}
    if(this.documentReading())return;
    if (
      this.accepted &&
      this.hasDocument('government_id') &&
      (this.applicantType() === 'owner' || this.hasDocument('authorization'))
    )
      this.confirmSubmit.set(true);
  }
  canLeave(): boolean | Promise<boolean> {
    if (!this.session.token()) return true; // Expired sessions cannot be held open by a draft guard.
    if (this.busy() || this.photoBusy() || this.documentReading()) return false;
    if (!this.dirty()) return true;
    this.discard.set(true);
    return new Promise((resolve) => (this.leaveDecision = resolve));
  }
  discardDraft() {
    this.draft.set({});
    this.applicantType.set(this.application()?.applicantType || 'owner');
    this.accepted = false;
    this.discard.set(false);
    this.leaveDecision?.(true);
    this.leaveDecision = undefined;
    if (this.signOutPending) this.signOut();
  }
  cancelDiscard() {
    this.signOutPending = false;
    this.discard.set(false);
    this.leaveDecision?.(false);
    this.leaveDecision = undefined;
  }
  signOut() {
    if (this.dirty()) {
      this.signOutPending = true;
      this.discard.set(true);
      return;
    }
    void this.session.logout().catch(() => { /* Shared sign-out screen offers retry. */ });
  }
  continue() {
    this.draft.set({});
    void this.router.navigateByUrl('/dashboard?tab=properties');
  }
  @HostListener('window:beforeunload', ['$event']) beforeUnload(event: BeforeUnloadEvent) {
    if (this.dirty()) {
      event.preventDefault();
      event.returnValue = '';
    }
  }
  readonly label = verificationStatusLabel;
}
