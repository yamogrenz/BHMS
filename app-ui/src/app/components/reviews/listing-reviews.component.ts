import { DatePipe, DecimalPipe } from '@angular/common';
import { Component, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { ListingKind, PublicReviewPage, ReviewsApi } from './reviews-api.service';

@Component({
  selector: 'app-listing-reviews',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './listing-reviews.component.html',
  styleUrl: './reviews.css',
})
export class ListingReviewsComponent {
  readonly kind = input.required<ListingKind>();
  readonly listingId = input.required<number>();
  readonly page = linkedSignal({ source: () => [this.kind(), this.listingId()], computation: () => 1 });
  readonly result = signal<PublicReviewPage | null>(null);
  readonly loading = signal(true);
  readonly failed = signal(false);
  private readonly refresh = signal(0);
  private readonly api = inject(ReviewsApi);
  private previousListing = '';

  constructor() {
    effect((onCleanup) => {
      this.refresh();
      const kind = this.kind(), id = this.listingId();
      const listing = kind + '/' + id;
      if (this.previousListing !== listing) {
        this.previousListing = listing;
        this.result.set(null);
      }
      this.loading.set(true);
      this.failed.set(false);
      const request = this.api.listing(kind, id, this.page()).subscribe({
        next: result => { this.result.set(result); this.loading.set(false); },
        error: () => { this.failed.set(true); this.loading.set(false); },
      });
      onCleanup(() => request.unsubscribe());
    });
  }

  retry(): void {
    this.refresh.update(value => value + 1);
  }
}
