import { CurrencyPipe } from '@angular/common';
import { Component, computed, input } from '@angular/core';
import { buildOwnerReport } from './owner-overview.data';

type CollectionMonth = ReturnType<typeof buildOwnerReport>['trend'][number];

@Component({
  selector: 'app-owner-collection-data',
  imports: [CurrencyPipe],
  templateUrl: './owner-collection-data.component.html',
  styleUrl: './owner-collection-data.component.css',
})
export class OwnerCollectionDataComponent {
  readonly trend = input.required<readonly CollectionMonth[]>();
  readonly month = input.required<string>();
  readonly currentMonth = input.required<string>();
  readonly newestFirst = computed(() => [...this.trend()].reverse());
  readonly activeMonths = computed(() => this.trend().filter(point => point.collections > 0).length);
  readonly totals = computed(() => this.trend().reduce((total, point) => ({
    rent: total.rent + point.rent, utilities: total.utilities + point.utilities,
    other: total.other + point.other, advances: total.advances + point.advances,
    collections: total.collections + point.collections,
  }), { rent: 0, utilities: 0, other: 0, advances: 0, collections: 0 }));
  readonly categories = [
    { key: 'rent', label: 'Rent & stays' },
    { key: 'utilities', label: 'Utilities' },
    { key: 'other', label: 'Other' },
    { key: 'advances', label: 'Advances' },
  ] as const;
}
