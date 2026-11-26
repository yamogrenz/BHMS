import { DatePipe } from '@angular/common';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, effect, inject, input, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Eligibility, ReviewsApi, StayType, reviewError } from './reviews-api.service';

@Component({
  selector: 'app-tenant-review',
  imports: [DatePipe, FormsModule],
  templateUrl: './tenant-review.component.html',
  styleUrl: './reviews.css',
})
export class TenantReviewComponent {
  readonly bookingId = input.required<number>();
  readonly stayType = input.required<StayType>();
  readonly eligibility = signal<Eligibility | null>(null);
  readonly expanded = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly loadFailed = signal(false);
  readonly stars = [1, 2, 3, 4, 5];
  readonly propertyRating = signal(0);
  readonly roomRating = signal(0);
  readonly comment = signal('');
  private readonly api = inject(ReviewsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private readonly refresh = signal(0);

  constructor() {
    effect((onCleanup) => {
      const id = this.bookingId();
      const type = this.stayType();
      this.refresh();
      this.loadFailed.set(false);
      const request = untracked(() => this.api.eligibility(type, id)).subscribe({
        next: result => this.eligibility.set(result),
        error: () => this.loadFailed.set(true),
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  reload(): void {
    this.refresh.update(value => value + 1);
  }

  setExpanded(expanded: boolean): void {
    this.expanded.set(expanded);
    this.focus(expanded ? '.review-stars input:checked, .review-stars label:first-child input' : '.write-review');
  }

  private focus(selector: string): void {
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(selector)?.focus(),
      { injector: this.injector });
  }

  submit(): void {
    if (this.busy() || !this.propertyRating() || this.eligibility()?.state !== 'eligible') return;
    this.busy.set(true);
    this.error.set('');
    this.api.submit(this.stayType(), this.bookingId(), {
      propertyRating: this.propertyRating(),
      roomRating: this.roomRating() || null,
      comment: this.comment(),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: () => {
        this.busy.set(false);
        this.eligibility.set({ state: 'submitted', deadline: null });
        this.expanded.set(false);
        this.focus('.review-submitted');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.error.set(reviewError(error, 'Could not post your review. Please try again.'));
        this.reload();
      },
    });
  }
}
