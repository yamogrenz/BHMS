import { LoadingSkeletonComponent } from '../loading-skeleton/loading-skeleton.component';
import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSessionService } from '../../../services/auth-session.service';
import { credentialIdentity, sameCredentials } from '../../../services/session-identity';
import {
  legalAcknowledgment,
  PRIVACY_CONTACT,
  PRIVACY_NOTICE_VERSION,
  TERMS_OF_USE_VERSION,
} from '../../../services/legal-policy';
import { LegalAcknowledgmentComponent } from '../legal-acknowledgment/legal-acknowledgment.component';
interface Acknowledgment {
  document_kind: string;
  document_version: string;
  acknowledged_at: string;
}
@Component({
  selector: 'app-account-privacy',
  imports: [LoadingSkeletonComponent, DatePipe, LegalAcknowledgmentComponent],
  templateUrl: './account-privacy.component.html',
  styleUrl: './account-privacy.component.css',
})
export class AccountPrivacyComponent {
  readonly autoLoad = input(false);
  readonly saving = signal(false);
  readonly privacyVersion = PRIVACY_NOTICE_VERSION;
  readonly termsVersion = TERMS_OF_USE_VERSION;
  readonly history = computed(
    () =>
      this.records()?.filter((row) =>
        ['privacy_notice', 'terms_of_use'].includes(row.document_kind),
      ) || [],
  );
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly destroy = inject(DestroyRef);
  private readonly credentials = computed(() => credentialIdentity(this.session.token()));
  private readonly accountId = computed(() => this.session.user()?.id);
  private revision = 0;
  readonly records = signal<Acknowledgment[] | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  privacy = false;
  terms = false;
  readonly contact = PRIVACY_CONTACT;
  readonly privacyRecord = computed(() =>
    this.records()?.find(
      (row) =>
        row.document_kind === 'privacy_notice' && row.document_version === PRIVACY_NOTICE_VERSION,
    ),
  );
  readonly termsRecord = computed(() =>
    this.records()?.find(
      (row) =>
        row.document_kind === 'terms_of_use' && row.document_version === TERMS_OF_USE_VERSION,
    ),
  );
  constructor() {
    effect(() => {
      this.credentials();
      this.accountId();
      this.revision++;
      this.records.set(null);
      this.busy.set(false);
      this.error.set('');
      this.privacy = this.terms = false;
      this.saving.set(false);
      if (this.autoLoad()) untracked(() => this.request(false));
    });
  }
  toggled(event: Event): void {
    if ((event.target as HTMLDetailsElement).open && !this.records() && !this.busy())
      this.request(false);
  }
  save(): void {
    if (this.privacy && this.terms && !this.busy()) this.request(true);
  }
  retry(): void {
    if (!this.busy()) this.request(false);
  }
  private request(save: boolean): void {
    const token = this.session.token();
    if (!token) return;
    const revision = ++this.revision;
    this.busy.set(true);
    this.error.set('');
    this.saving.set(save);
    const headers = new HttpHeaders({ Authorization: 'Bearer ' + token }),
      url = 'http://localhost:5000/api/legal/acknowledgments';
    const request = save
      ? this.http.post<Acknowledgment[]>(
          url,
          { legal: legalAcknowledgment(this.privacy, this.terms) },
          { headers },
        )
      : this.http.get<Acknowledgment[]>(url, { headers });
    request.pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: (rows) => {
        if (revision !== this.revision || !sameCredentials(token, this.session.token())) return;
        this.records.set(rows);
        this.busy.set(false);
        this.saving.set(false);
        this.privacy = !!this.privacyRecord();
        this.terms = !!this.termsRecord();
      },
      error: (error) => {
        if (revision !== this.revision || !sameCredentials(token, this.session.token())) return;
        this.busy.set(false);
        this.saving.set(false);
        this.error.set(
          error.error?.message || 'Could not load your privacy acknowledgment. Try again.',
        );
      },
    });
  }
}
