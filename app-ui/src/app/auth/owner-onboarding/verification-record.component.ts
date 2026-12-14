import { DatePipe } from '@angular/common';
import { Component, input } from '@angular/core';
import type { OwnerApplication } from './owner-onboarding.service';

export function verificationStatusLabel(status: string) {
  return status === 'pending'
    ? 'Under review'
    : status === 'changes_requested'
      ? 'Changes requested'
      : status === 'approved'
        ? 'Approved'
        : status === 'rejected'
          ? 'Not approved'
          : 'Draft';
}

@Component({
  selector: 'app-verification-record',
  imports: [DatePipe],
  templateUrl: './verification-record.component.html',
  styleUrl: './verification-record.component.css',
})
export class VerificationRecordComponent {
  readonly application = input.required<OwnerApplication>();
  readonly label = verificationStatusLabel;
}
