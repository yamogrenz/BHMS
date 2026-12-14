import { DatePipe } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, TemplateRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BookingSchedulePickerComponent, type ScheduleChoice } from '../../shared/booking-schedule-picker/booking-schedule-picker.component';

import { ActionConfirmationComponent } from '../shared/action-confirmation/action-confirmation.component';

interface ProposalResponse {
  visitId: number;
  proposalId: string;
  accept: boolean;
  date: string;
  time: string;
  alreadyConfirmed: boolean;
}

interface SuggestedTime {
  date: string;
  time: string;
  minutesLater: number;
}

interface VisitSchedule {
  id: number;
  status?: string;
  schedule_conflict?: boolean;
  visit_proposal_id?: string | null;
  proposed_visit_date?: string | null;
  proposed_visit_time?: string | null;
}

@Component({
  selector: 'app-visit-schedule',
  imports: [DatePipe, BookingSchedulePickerComponent, ActionConfirmationComponent],
  templateUrl: './visit-schedule.component.html',
  styleUrl: './visit-schedule.component.css',
})
export class VisitScheduleComponent {
  readonly visit = input.required<VisitSchedule>();
  readonly token = input.required<string>();
  readonly host = input(false);
  readonly canPropose = input(false);
  readonly changed = output<void>();
  readonly editing = signal(false);
  readonly date = signal('');
  readonly time = signal('');
  readonly busy = signal(false);
  readonly error = signal('');
  readonly suggestion = signal<SuggestedTime | null>(null);
  readonly notice = signal('');
  readonly response = signal<ProposalResponse | null>(null);
  readonly responseIsCurrent = computed(() => {
    const response = this.response(), visit = this.visit();
    return !!response && visit.id === response.visitId && visit.visit_proposal_id === response.proposalId;
  });
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly injector = inject(Injector);
  readonly proposalAction = viewChild<TemplateRef<{ disabled: boolean }>>('proposalAction');
  private readonly proposalDialog = viewChild<ElementRef<HTMLDialogElement>>('proposalDialog');
  private readonly dateTrigger = viewChild<ElementRef<HTMLButtonElement>>('dateTrigger');
  private proposalTrigger?: HTMLButtonElement;

  openProposal(trigger: HTMLButtonElement): void {
    this.proposalTrigger = trigger;
    if (this.editing()) return;
    this.date.set('');
    this.time.set('');
    this.clearProposalError();
    this.notice.set('');
    this.editing.set(true);

    afterNextRender(() => {
      const dialog = this.proposalDialog()?.nativeElement;
      if (dialog && !dialog.open) {
        dialog.showModal();
        this.dateTrigger()?.nativeElement.focus({ preventScroll: true });
      }
    }, { injector: this.injector });
  }

  cancelProposal(): void {
    if (this.busy()) return;
    this.clearProposalError();
    this.closeProposal();
  }

  private closeProposal(): void {
    this.proposalDialog()?.nativeElement.close();
    this.editing.set(false);
    const trigger = this.proposalTrigger;
    afterNextRender(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }, { injector: this.injector });
  }

  pick(choice: ScheduleChoice): void {
    (choice.kind === 'date' ? this.date : this.time).set(choice.value);
    this.clearProposalError();
  }

  useSuggestedTime(): void {
    const suggestion = this.suggestion();
    if (!suggestion) return;
    this.date.set(suggestion.date);
    this.time.set(suggestion.time);
    this.clearProposalError();
    this.dateTrigger()?.nativeElement.focus({ preventScroll: true });
  }

  private clearProposalError(): void {
    this.error.set('');
    this.suggestion.set(null);
  }

  propose(event: Event): void {
    event.preventDefault();
    const date = this.date(), time = this.time();
    if (!this.canPropose() || !date || !time) return;
    this.save('PUT', '/' + this.visit().id + '/proposal', { date, time });
  }

  reviewResponse(accept: boolean, trigger: HTMLButtonElement): void {
    const visit = this.visit();
    if (this.host() || this.busy() || this.response() ||
        !visit.visit_proposal_id || !visit.proposed_visit_date || !visit.proposed_visit_time) return;
    trigger.focus({ preventScroll: true });
    this.clearProposalError();
    this.notice.set('');
    this.response.set({
      visitId: visit.id,
      proposalId: visit.visit_proposal_id,
      accept,
      date: visit.proposed_visit_date,
      time: visit.proposed_visit_time,
      alreadyConfirmed: visit.status === 'approved',
    });
  }

  confirmResponse(): void {
    const response = this.response();
    if (!response || this.host() || !this.responseIsCurrent()) return;
    const { visitId, proposalId, accept } = response;
    this.save('POST', '/mine/' + visitId + '/proposal', { proposalId, accept });
  }

  cancelResponse(): void {
    if (this.busy()) return;
    this.response.set(null);
    this.clearProposalError();
  }

  private save(method: string, path: string, body: object): void {
    if (this.busy()) return;
    this.busy.set(true);
    this.clearProposalError();
    this.notice.set('');
    this.http.request<{ message: string }>(method, 'http://localhost:5000/api/visits' + path, {
      headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token() }),
      body,
    }).pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: result => {
        this.busy.set(false);
        if (this.editing()) this.closeProposal();
        this.response.set(null);
        this.notice.set(result.message);
        this.changed.emit();
      },
      error: error => {
        this.busy.set(false);
        this.error.set(error.error?.message || 'Could not update the visit schedule. Try again.');
        this.suggestion.set(error.error?.suggestion ?? null);
      },
    });
  }
}
