import { ActionConfirmationComponent } from '../../components/dashboard/shared/action-confirmation/action-confirmation.component';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, effect, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { User } from '../../models';
import { accountRole } from '../../account-role';
import { AuthSessionService } from '../../services/auth-session.service';
import { OwnerDocumentComponent } from './owner-document.component';
@Component({
  selector: 'app-owner-application-review',
  imports: [ActionConfirmationComponent,CommonModule, FormsModule, OwnerDocumentComponent],
  template: `<section>
    <header>
      <div>
        <h3>{{ accountRole(account()) === 'manager' ? 'Manager' : 'Owner' }} identity application</h3>
        <p>Identity approval does not approve any property listing.</p>
      </div>
      <span>{{ account().owner_application_status?.replaceAll('_', ' ') | titlecase }}</span>
    </header>
    <dl>
      <div>
        <dt>Email verification</dt>
        <dd>{{ account().email_verified_at ? 'Verified' : 'Not verified' }}</dd>
      </div>
      <div>
        <dt>Applying as</dt>
        <dd>
          {{
            account().onboarding_profile?.applicantType === 'manager'
              ? 'Authorized manager'
              : 'Property owner'
          }}
        </dd>
      </div>
    </dl>
    <details class="review-checklist">
      <summary>Verification checklist</summary>
      <ul>
        <li>Check that the actual government-issued ID is readable and matches the applicant’s name and photo. A portrait alone is not an ID.</li>
        @if (account().onboarding_profile?.applicantType === 'manager') {
          <li>The ID must belong to the manager registering this account.</li>
          <li>Check the signed authorization for the owner’s and manager’s names, property address, permission to manage through KALIrent, date, and owner’s signature.</li>
          <li>Independently confirm the owner’s authorization when needed.</li>
        }
      </ul>
      <p>An ID alone does not establish ownership of a property. Property documents are reviewed separately.</p>
      @if (account().onboarding_profile?.applicantType === 'manager') {
        <p>Request the owner’s ID only when necessary for additional verification. Contact the owner directly through Support, explain the purpose and privacy notice, and obtain appropriate permission before collection. The manager’s consent does not cover the owner’s ID.</p>
      }
    </details>
    <div class="docs">
      @for (d of account().application_documents || []; track d.id) {
        <app-owner-document
          [label]="d.kind === 'government_id' ? (account().onboarding_profile?.applicantType === 'manager' ? 'Manager’s government-issued ID' : 'Property owner’s government-issued ID') : 'Signed authorization from the property owner'"
          [source]="d.url"
        />
      } @empty {
        <p>No identity documents submitted yet.</p>
      }
    </div>
    @if (account().owner_review_reason) {
      <p class="reason">
        <strong>Previous feedback</strong><br />{{ account().owner_review_reason }}
      </p>
    }
    @if (account().owner_application_status === 'pending') {
      <form (ngSubmit)="save()">
        <label
          >Review decision<select name="decision" [(ngModel)]="status" [disabled]="busy()">
            <option value="">Choose a decision</option>
            <option value="approved">Approve {{ accountRole(account()) === 'manager' ? 'manager' : 'owner' }}</option>
            <option value="changes_requested">Request changes</option>
            <option value="rejected">Reject application</option>
          </select></label
        ><label
          >Feedback {{ status === 'approved' ? '(optional)' : '(required)'
          }}<textarea
            name="reason"
            [(ngModel)]="reason"
            maxlength="1500"
            rows="3"
            [disabled]="busy()"
            placeholder="Explain what needs correcting, or why the application cannot be approved."
          ></textarea>
        </label>
        <p>
          Request changes for documents the applicant can correct. Reject only for a final decision. The
          applicant receives your feedback.
        </p>
        @if (error()) {
          <p class="error" role="alert">{{ error() }}</p>
        }
        <button
          [disabled]="busy() || !status || (status !== 'approved' && reason.trim().length < 10)"
        >
          {{ busy() ? 'Saving decision…' : 'Save review decision' }}
        </button>
      </form>
    }
    @if (account().application_history?.length) {
      <details>
        <summary>Application history</summary>
        @for (e of account().application_history; track $index) {
          <p>
            <strong>{{ e.status.replaceAll('_', ' ') | titlecase }}</strong> ·
            {{ e.created_at | date: 'short' }}<br />{{ e.reason }}
          </p>
        }
      </details>
    }
  </section>
    @if(confirming()) {
      <app-action-confirmation [title]="status === 'approved' ? (accountRole(account()) === 'manager' ? 'Approve this manager?' : 'Approve this owner?') : status === 'rejected' ? 'Reject this application?' : 'Request application changes?'" description="The applicant will receive your decision and feedback." [records]="[account().full_name, reason.trim() || 'No additional feedback']" [destructive]="status !== 'approved'" [confirmLabel]="status === 'approved' ? 'Approve' : status === 'rejected' ? 'Reject' : 'Request changes'" [busy]="busy()" [error]="error()" (confirmed)="confirmReview()" (cancelled)="cancelReview()" />
    }
  `,
  styles: [
    `
      section {
        margin: 14px 0;
        padding: 16px;
        border: 1px solid #d6e3dd;
        border-radius: 10px;
        background: #f8fbf9;
      }
      header {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      h3 {
        margin: 0;
        font-size: 1rem;
      }
      p {
        font-size: 0.78rem;
        color: #607774;
        line-height: 1.5;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }
      header span {
        font-size: 0.72rem;
        color: #155e54;
      }
      .review-checklist { margin:12px 0; padding:10px 12px; border:1px solid #d7e5ee; border-radius:8px; background:#f0f6fc; color:#355e7d; }
      .review-checklist summary { cursor:pointer; font-weight:650; }
      .review-checklist ul { padding-left:18px; font-size:12px; line-height:1.5; }
      .review-checklist li+li { margin-top:5px; }
      .docs {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 12px;
      }
      dl {
        display: flex;
        gap: 30px;
      }
      dt {
        font-size: 0.7rem;
        color: #66817a;
      }
      dd {
        margin: 3px 0;
        font-size: 0.8rem;
      }
      form {
        display: grid;
        gap: 10px;
        margin-top: 16px;
      }
      label {
        display: grid;
        gap: 6px;
        font-size: 0.8rem;
        font-weight: 700;
      }
      select,
      textarea {
        width: 100%;
        box-sizing: border-box;
        min-height: 42px;
        border: 1px solid #cadbd4;
        border-radius: 7px;
        padding: 9px;
        background: white;
        color: #213c36;
        font-size: 16px;
      }
      button {
        justify-self: end;
        padding: 10px 15px;
        border: 0;
        border-radius: 7px;
        background: #116c63;
        color: white;
        font-weight: 700;
        cursor: pointer;
      }
      button:disabled {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .error {
        color: #ac3043;
      }
      .reason {
        padding: 10px;
        background: #fff3e0;
        border-radius: 7px;
      }
      details {
        margin-top: 14px;
        font-size: 0.8rem;
      }
      @media (max-width: 450px) {
        section {
          padding: 12px;
        }
        .docs {
          grid-template-columns: minmax(0, 1fr);
        }
        header {
          flex-direction: column;
        }
      }
    `,
  ],
})
export class OwnerApplicationReviewComponent {
  readonly accountRole = accountRole;
  readonly account = input.required<User>();
  readonly reviewed = output<User>();
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirming = signal(false);
  cancelReview(): void {if(!this.busy())this.confirming.set(false);}
  confirmReview(): void {if(this.confirming())this.save(true);}
  status = '';
  reason = '';
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  constructor() {
    let previous = '';
    effect(() => {
      const a = this.account(),
        key = a.id + ':' + a.owner_application_version;
      if (key !== previous) {
        previous = key;
        this.confirming.set(false);
        this.status = '';
        this.reason = '';
        this.error.set('');
      }
    });
  }
  save(confirmed = false) {
    const user = this.account();
    if (
      this.busy() ||
      !this.status ||
      (this.status !== 'approved' && this.reason.trim().length < 10)
    )
      return;
    if(!confirmed){this.error.set('');this.confirming.set(true);return;}
    this.busy.set(true);
    this.error.set('');
    this.http
      .post<User>(
        'http://localhost:5000/api/users/owner-verifications/application/' + (user.public_id ?? user.id),
        { status: this.status, reason: this.reason, version: user.owner_application_version },
        { headers: { Authorization: 'Bearer ' + this.session.token() } },
      )
      .subscribe({
        next: (u) => {
          this.busy.set(false);
          this.confirming.set(false);
          this.reviewed.emit(u);
        },
        error: (e) => {
          this.busy.set(false);
          this.error.set(
            e.error?.message ||
              'Could not save the review. Reload the application before trying again.',
          );
        },
      });
  }
}
