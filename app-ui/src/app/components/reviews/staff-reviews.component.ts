import { ManagerActivityComponent } from '../shared/manager-activity.component';
import { DatePipe } from '@angular/common';
import { Component, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Decision, ReportReason, ReviewsApi, StaffReview, reportReasons, reviewError } from './reviews-api.service';

@Component({
  selector: 'app-staff-reviews',
  imports: [ManagerActivityComponent, DatePipe, FormsModule],
  templateUrl: './staff-reviews.component.html',
  styleUrl: './reviews.css',
})
export class StaffReviewsComponent {
  readonly firstPageLoaded = output<void>();
  readonly admin = input(false);
  readonly propertyId = input<number | null>(null);
  readonly records = signal<StaffReview[]>([]);
  readonly page = signal(1);
  readonly hasMore = signal(false);
  readonly loading = signal(true);
  readonly busy = signal(false);
  readonly failed = signal(false);
  readonly error = signal('');
  readonly notice = signal('');
  readonly selected = signal<string | null>(null);
  readonly reason = signal<ReportReason | ''>('');
  readonly details = signal('');
  readonly decision = signal<Decision | ''>('');
  readonly decisionNote = signal('');
  readonly reasons = reportReasons;
  private readonly refresh = signal(0);
  private readonly api = inject(ReviewsApi);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    effect((onCleanup) => {
      const admin = this.admin();
      const propertyId = this.propertyId();
      const page = this.page();
      this.refresh();
      this.loading.set(true);
      this.failed.set(false);
      const request = untracked(() => this.api.staff(admin, propertyId, page)).subscribe({
        next: result => {
          this.records.set(result.records);
          this.hasMore.set(result.hasMore);
          if (page === 1) this.firstPageLoaded.emit();
          this.loading.set(false);
        },
        error: () => {
          this.records.set([]);
          this.hasMore.set(false);
          this.failed.set(true);
          this.loading.set(false);
        },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  label(reason: ReportReason): string {
    return this.reasons.find(option => option.value === reason)?.label ?? 'Other policy violation';
  }

  reload(): void {
    this.refresh.update(value => value + 1);
  }

  changePage(page: number): void {
    this.open(null);
    this.notice.set('');
    this.page.set(page);
  }

  open(id: string | null): void {
    this.selected.set(id);
    this.reason.set('');
    this.details.set('');
    this.decision.set('');
    this.decisionNote.set('');
    this.error.set('');
  }

  submit(id: string): void {
    const reason = this.reason(), decision = this.decision(), note = this.decisionNote().trim();
    if (this.busy() || this.selected() !== id) return;
    const request = this.admin()
      ? decision && note.length >= 5 ? this.api.moderate(id, decision, note) : null
      : reason ? this.api.report(id, reason, this.details().trim()) : null;
    if (!request) return;
    this.error.set('');
    this.notice.set('');
    this.busy.set(true);
    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: result => {
        this.busy.set(false);
        this.notice.set(result.message);
        this.open(null);
        this.records.update(rows => this.admin()
          ? rows.filter(row => row.id !== id)
          : rows.map(row => row.id === id ? { ...row, reported: true } : row));
        this.reload();
      },
      error: error => {
        this.busy.set(false);
        this.error.set(reviewError(error, 'Could not save your action. Please try again.'));
      },
    });
  }
}
