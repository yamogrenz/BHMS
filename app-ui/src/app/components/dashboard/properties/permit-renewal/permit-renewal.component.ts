import { backgroundRefresh } from '../../../../services/background-refresh';
import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { timeout } from 'rxjs';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../../services/photo-preparation';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  viewChild,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { AuthSessionService } from '../../../../services/auth-session.service';
import { credentialIdentity } from '../../../../services/session-identity';
import { ActionConfirmationComponent } from '../../shared/action-confirmation/action-confirmation.component';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';
interface Permit {
  issuedDate: string;
  expiryDate: string;
  permitYear: number;
  permitNumber: string;
  plateNumber: string;
  classification: string;
}
interface Submission {
  id: number;
  status: string;
  permit_year: number;
  permit_details: Permit | null;
  permit_images: string[];
  review_note: string;
  created_at: string;
}
interface Compliance {
  property_id: number;
  property_name: string;
  property_status: string;
  revision: number;
  status: string;
  renewal_status: string | null;
  expires_on: string | null;
  days_remaining: number | null;
  can_accept_new_requests: boolean;
  owner_deactivated?:boolean;
  can_review: boolean;
  permit_details: Permit | null;
  submissions: Submission[];
  history: {
    id: number;
    action: string;
    note: string;
    created_at: string;
    has_documents?: boolean;
  }[];
}
@Component({
  selector: 'app-permit-renewal',
  imports: [LoadingSkeletonComponent, CommonModule, FormsModule, ActionConfirmationComponent, RoomPhotosComponent],
  templateUrl: './permit-renewal.component.html',
  styleUrls: ['./permit-renewal.component.css', './permit-review-dialog.css', './permit-card-layout.css'],
})
export class PermitRenewalComponent {
  readonly propertyId = input.required<number>();
  readonly openUpload = input(false);
  readonly compact = input(false);
  private openedFromCard = false;
  private readonly permitYearInput = viewChild<ElementRef<HTMLInputElement>>('permitYearInput');
  readonly changed = output<void>();
  readonly record = signal<Compliance | null>(null);
  readonly loading = signal(false);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly reading = signal(false);
  readonly photos = signal<string[]>([]);
  readonly review = signal<{ submission: Submission; decision: 'approve' | 'decline' } | null>(
    null,
  );
  readonly confirming = signal(false);
  readonly historical = signal<{ permit_details: Permit | null; permit_images: string[] } | null>(
    null,
  );
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly destroy = inject(DestroyRef);
  private readonly credential = computed(() => credentialIdentity(this.session.token()));
  private version = 0;
  private requestId = '';
  private readonly api = 'http://localhost:5000/api/boarding-houses/';
  note = '';
  checked = false;
  form = {
    permitYear: new Date().getFullYear(),
    issuedDate: '',
    permitNumber: '',
    plateNumber: '',
    classification: 'RENEWAL',
  };
  readonly pending = computed(
    () => this.record()?.submissions.find((s) => s.status === 'pending') || null,
  );
  constructor() {
    effect(() => {
      this.propertyId();
      this.credential();
      untracked(() => {
        this.version++;
        this.record.set(null);
        this.openedFromCard = false;
        this.editing.set(false);
        this.busy.set(false);
        this.reading.set(false);
        this.review.set(null);
        this.confirming.set(false);
        this.photos.set([]);
        this.historical.set(null);
        this.error.set('');
        this.load();
      });
    });
    effect(() => {
      const field = this.permitYearInput();
      if (field) {
        field.nativeElement.focus({ preventScroll: true });
        field.nativeElement.scrollIntoView?.({ block: 'nearest' });
      }
    });
    const timer = setInterval(() => {
      if (
        !this.busy() &&
        !this.editing() &&
        !this.review() &&
        document.visibilityState === 'visible'
      )
        backgroundRefresh(() => this.load());
    }, 60000);
    this.destroy.onDestroy(() => {
      clearInterval(timer);
      this.version++;
    });
  }
  private options() {
    return { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.session.token() }) };
  }
  private url() {
    return this.api + this.propertyId() + '/permit';
  }
  load() {
    if (!this.session.token()) return;
    const version = this.version;
    this.loading.set(true);
    this.http
      .get<Compliance>(this.url(), this.options())
      .pipe(timeout(15000), takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (r) => {
          if (version === this.version) {
            this.record.set(r);
            this.loading.set(false);
            if (this.openUpload() && !this.openedFromCard) {
              this.openedFromCard = true;
              this.open();
            }
          }
        },
        error: (e) => {
          if (version === this.version) { this.loading.set(false); this.error.set(e.error?.message || 'Could not load permit status.'); }
        },
      });
  }
  heading() {
    const r = this.record();
    if (this.pending()) return 'Permit under review';
    if (this.correction()) return 'Update your permit';
    if (r?.status === 'needs_verification') return this.compact() && r.can_review ? 'Permit verification needed' : 'Current permit required';
    if (r?.status === 'expired') return 'Permit expired';
    if (r?.status === 'valid') return 'Permit valid';
    return 'Permit renewal';
  }
  correction() {
    return !this.pending() && this.record()?.submissions[0]?.status === 'declined';
  }
  label(status: string) {
    return (
      (
        {
          valid: 'Valid',
          expiring: 'Expiring soon',
          expired: 'Expired',
          needs_verification: 'Verification needed',
          not_yet_valid: 'Not yet valid',
          under_review: 'Under review',
        } as Record<string, string>
      )[status] || status.replaceAll('_', ' ')
    );
  }
  expiry() {
    return /^\d{4}$/.test(String(this.form.permitYear)) ? this.form.permitYear + '-12-31' : '';
  }
  currentYear() {
    return Number(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(
        new Date(),
      ),
    );
  }
  canSubmit() {
    const r = this.record();
    return (
      !!r &&
      !r.can_review &&
      (r.status === 'needs_verification' ||
        (r.permit_details?.permitYear || 0) <= this.currentYear())
    );
  }
  open() {
    if (this.busy() || this.pending() || !this.canSubmit()) return;
    const year = Number(
      new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila', year: 'numeric' }).format(
        new Date(),
      ),
    );
    this.form = {
      permitYear:
        this.record()?.status === 'needs_verification'
          ? year
          : Math.max(year, (this.record()?.permit_details?.permitYear || year - 1) + 1),
      issuedDate: '',
      permitNumber: '',
      plateNumber: '',
      classification: 'RENEWAL',
    };
    this.photos.set([]);
    this.requestId = crypto.randomUUID();
    this.error.set('');
    this.editing.set(true);
  }
  async choose(event: Event) {
    const el = event.target as HTMLInputElement,
      files = Array.from(el.files || []);
    el.value = '';
    if (!files.length || this.busy() || this.reading()) return;
    if (
      files.length > 5 ||
      files.some(
        (f) =>
          !['image/jpeg', 'image/png', 'image/webp'].includes(f.type),
      )
    ) {
      this.error.set('Choose 1–5 JPG, PNG or WebP photos.');
      return;
    }
    if(files.some(photoSelectionError)){this.error.set(files.map(photoSelectionError).find(Boolean)!);return;}
    this.reading.set(true);
    const version = this.version;
    try {
      const photos = [];
      for (const file of files)
        photos.push(
          await photoDataUrl(file, 5 * 1024 * 1024),
        );
      if (version === this.version) {
        this.photos.set(photos);
        this.error.set('');
      }
    } catch(error) {
      if (version === this.version) this.error.set(photoPreparationError(error));
    } finally {
      if (version === this.version) this.reading.set(false);
    }
  }
  submit() {
    if (this.busy() || this.reading()) return;
    if (
      !this.photos().length ||
      !this.expiry() ||
      !this.form.issuedDate ||
      !this.form.permitNumber.trim() ||
      !this.form.plateNumber.trim() ||
      !this.form.classification.trim()
    ) {
      this.error.set('Complete the permit details and add at least one document photo.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    const version = this.version;
    this.http
      .post(
        this.url() + '/submissions',
        {
          permitDetails: {
            ...this.form,
            expiryDate: this.expiry(),
            permitYear: Number(this.form.permitYear),
          },
          permitImages: this.photos(),
          clientRequestId: this.requestId,
        },
        this.options(),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.editing.set(false);
          this.photos.set([]);
          this.load();
          this.changed.emit();
        },
        error: (e) => {
          if (version === this.version) {
            this.busy.set(false);
            this.error.set(e.error?.message || 'Could not submit the permit. Your draft is kept.');
          }
        },
      });
  }
  startReview(s: Submission, decision: 'approve' | 'decline') {
    if (this.busy()) return;
    this.note = '';
    this.checked = false;
    this.error.set('');
    this.confirming.set(false);
    this.review.set({ submission: s, decision });
  }
  cancelReview(): void {
    if (this.busy()) return;
    this.review.set(null);
    this.confirming.set(false);
    this.error.set('');
    this.note = '';
    this.checked = false;
  }
  confirmReview(): void {
    if (this.busy() || !this.validReview()) return;
    this.confirming.set(true);
    this.saveReview();
  }
  validReview() {
    const review = this.review();
    if (!review) return false;
    return review.decision === 'approve'
      ? !!review.submission.permit_details && this.checked
      : this.note.trim().length >= 5;
  }
  saveReview() {
    const review = this.review(),
      r = this.record();
    if (!review || !r || !this.validReview() || this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    const version = this.version;
    this.http
      .post(
        this.url() + '/submissions/' + review.submission.id + '/review',
        {
          decision: review.decision,
          note: this.note,
          expectedRevision: r.revision,
          documentsChecked: this.checked,
          confirmReview: true,
        },
        this.options(),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: () => {
          if (version !== this.version) return;
          this.busy.set(false);
          this.confirming.set(false);
          this.review.set(null);
          this.load();
          this.changed.emit();
        },
        error: (e) => {
          if (version === this.version) {
            this.busy.set(false);
            this.error.set(
              e.error?.message || 'The permit changed. Refresh before reviewing again.',
            );
          }
        },
      });
  }
  viewHistory(id: number) {
    const version = this.version;
    this.http
      .get<{ permit_details: Permit | null; permit_images: string[] }>(
        this.url() + '/history/' + id,
        this.options(),
      )
      .pipe(takeUntilDestroyed(this.destroy))
      .subscribe({
        next: (d) => {
          if (version === this.version) this.historical.set(d);
        },
        error: (e) => {
          if (version === this.version)
            this.error.set(e.error?.message || 'Could not load the retained permit.');
        },
      });
  }
}
