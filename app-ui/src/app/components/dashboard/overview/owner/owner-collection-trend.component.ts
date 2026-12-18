import { CurrencyPipe } from '@angular/common';
import { Component, computed, input, output, signal } from '@angular/core';
import { buildOwnerReport, monthLabel } from './owner-overview.data';

type CollectionMonth = ReturnType<typeof buildOwnerReport>['trend'][number];

/** Round up to four readable intervals without exaggerating small collections. */
export function collectionScale(maximum: number): { maximum: number; ticks: number[] } {
  if (!Number.isFinite(maximum) || maximum <= 0) return { maximum: 100, ticks: [100, 75, 50, 25, 0] };
  const raw = maximum / 4;
  const magnitude = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].find(value => value * magnitude >= raw)! * magnitude;
  return { maximum: step * 4, ticks: [4, 3, 2, 1, 0].map(value => Number((value * step).toPrecision(12))) };
}

@Component({
  selector: 'app-owner-collection-trend',
  imports: [CurrencyPipe],
  templateUrl: './owner-collection-trend.component.html',
  styleUrl: './owner-collection-trend.component.css',
})
export class OwnerCollectionTrendComponent {
  readonly trend = input.required<readonly CollectionMonth[]>();
  readonly month = input.required<string>();
  readonly currentMonth = input.required<string>();
  readonly viewData = output<void>();
  private readonly selection = signal<{ report: string; month: string } | null>(null);
  readonly selected = computed(() => {
    const selection = this.selection();
    return this.trend().find(point => point.month === (selection?.report === this.month() ? selection.month : this.month())) ?? this.trend().at(-1);
  });
  readonly period = computed(() => {
    const first = this.trend()[0];
    return first ? first.label + ' – ' + monthLabel(this.month()) : monthLabel(this.month());
  });
  readonly empty = computed(() => this.trend().every(point => point.collections === 0));
  readonly categories = [
    { key: 'rent', label: 'Rent & stays' },
    { key: 'utilities', label: 'Utilities' },
    { key: 'other', label: 'Other' },
    { key: 'advances', label: 'Reservation advances' },
  ] as const;
  readonly columns = computed(() => this.trend().map(point => {
    const bars = this.categories
      .filter(category => point[category.key] > 0)
      .map(category => ({ ...category, amount: point[category.key] }));
    const breakdown = bars.map(bar => bar.label + ' ' + this.money(bar.amount)).join(', ');
    return { point, bars, breakdown };
  }));
  readonly scale = computed(() => collectionScale(Math.max(0,
    ...this.columns().flatMap(column => column.bars.map(bar => bar.amount)),
  )));
  selectMonth(month: string): void {
    if (this.trend().some(point => point.month === month)) this.selection.set({ report: this.month(), month });
  }
  navigateMonth(event: KeyboardEvent, index: number): void {
    const delta = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
    if (!delta && !['Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? this.trend().length - 1 : Math.max(0, Math.min(this.trend().length - 1, index + delta));
    this.selectMonth(this.trend()[next].month);
    const button = event.currentTarget as HTMLButtonElement;
    (button.parentElement?.children[next] as HTMLButtonElement)?.focus();
  }
  money(value: number): string {
    return new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value);
  }
  compactMoney(value: number, threshold = 10000): string {
    if (value < threshold) return this.money(value);
    return '₱' + new Intl.NumberFormat('en-PH', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
  }
}
