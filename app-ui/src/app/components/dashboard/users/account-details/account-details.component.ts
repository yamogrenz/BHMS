import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { OwnerApplicationReviewComponent } from '../../../../auth/owner-onboarding/owner-application-review.component';
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { Component, input, output } from '@angular/core';
import type { User } from '../../../../models';
import { accountRole } from '../../../../account-role';
@Component({
  selector: 'app-account-details',
  imports: [LoadingSkeletonComponent, OwnerApplicationReviewComponent,ProfileAvatarComponent,DatePipe, TitleCasePipe],
  templateUrl: './account-details.component.html',
})
export class AccountDetailsComponent {
  readonly accountRole = accountRole;
  readonly record = input.required<User>();
  readonly failedAccountImages = input<ReadonlySet<string>>(new Set());
  readonly selectedDocument = input<string | null>(null);
  readonly closed = output<void>();
  readonly applicationReviewed = output<User>();
  readonly imageFailed = output<string>();
  readonly retryRequested = output<void>();
  readonly documentRequested = output<{ url: string; label: string; event?: Event }>();
  readonly reviewRequested = output<{ account: User; status: 'approved' | 'rejected' }>();
  documentsLoaded(): boolean {
    return Object.hasOwn(this.record(), 'business_documents');
  }
  closeAccountDetails(): void {
    this.closed.emit();
  }
  markAccountImageFailed(url: string): void {
    this.imageFailed.emit(url);
  }
  openDocument(url: string, label: string, event?: Event): void {
    this.documentRequested.emit({ url, label, event });
  }
  verifyOwner(account: User, status: 'approved' | 'rejected'): void {
    this.reviewRequested.emit({ account, status });
  }
  canReviewOwner(account: User): boolean {
    return account.role === 'owner' && !account.owner_onboarding_required && account.owner_verification_status === 'pending';
  }
  accountBusinessDocuments(account: User): string[] {
    return [
      ...new Set(
        [...(account.business_documents || []), account.permit_image].filter(
          (value): value is string => typeof value === 'string' && !!value.trim(),
        ),
      ),
    ];
  }
  accountDocumentCount(account: User): number {
    return this.documentsLoaded()
      ? (account.government_id_image ? 1 : 0) + this.accountBusinessDocuments(account).length
      : account.document_count || 0;
  }
  accountInitials(account: User): string {
    const words = account.full_name?.trim().split(/\s+/).filter(Boolean) || [];
    return (
      words.length > 1
        ? words[0][0] + words.at(-1)![0]
        : (words[0] || account.email || '?').slice(0, 2)
    ).toUpperCase();
  }
  accountRegistrationDate(account: User): string | null {
    return account.created_at && Number.isFinite(Date.parse(account.created_at))
      ? account.created_at
      : null;
  }
  accountVerificationLabel(account: User): string {
    return account.owner_verification_status?.replace(/_/g, ' ') || 'Not provided';
  }
}
