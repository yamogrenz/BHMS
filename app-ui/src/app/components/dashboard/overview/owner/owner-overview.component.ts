import { LoadingSkeletonComponent } from '../../../shared/loading-skeleton/loading-skeleton.component';
import { Component, computed, effect, input, output, signal } from '@angular/core';
import { CurrencyPipe, DatePipe } from '@angular/common';
import { buildOwnerReport, manilaDate, monthLabel, ownerReportCsv, REPORT_SOURCES, ReportLease, ReportPayment, ReportProperty, ReportRequest, ReportRoom, ReportSources, shiftMonth } from './owner-overview.data';

@Component({
  selector: 'app-owner-overview',
  imports: [LoadingSkeletonComponent, CurrencyPipe, DatePipe],
  templateUrl: './owner-overview.component.html',
  styleUrls: ['./owner-overview.component.css', './owner-overview-report.css', './owner-overview-responsive.css', './owner-overview-desktop.css', './owner-overview-cards.css', './owner-overview-viewport.css'],
})
export class OwnerOverviewComponent {
  readonly properties = input<readonly ReportProperty[]>([]);
  readonly rooms = input<readonly ReportRoom[]>([]);
  readonly payments = input<readonly ReportPayment[]>([]);
  readonly leases = input<readonly ReportLease[]>([]);
  readonly bookings = input<readonly ReportRequest[]>([]);
  readonly visits = input<readonly ReportRequest[]>([]);
  readonly sources = input<ReportSources>({});
  readonly now = input(new Date());
  readonly navigateRequested = output<string>();
  readonly reportView = signal<'chart' | 'properties' | null>(null);
  private readonly snapshot = signal<{
    properties: readonly ReportProperty[]; rooms: readonly ReportRoom[]; payments: readonly ReportPayment[];
    leases: readonly ReportLease[]; bookings: readonly ReportRequest[]; visits: readonly ReportRequest[];
    sources: ReportSources; now: Date;
  } | null>(null);
  readonly updatedAt = computed(() => this.snapshot()?.now || this.now());
  readonly selectedMonth = signal('');
  readonly month = computed(() => this.selectedMonth() || manilaDate(this.updatedAt()).slice(0, 7));
  readonly months = computed(() => Array.from({length: 12}, (_, i) => { const value = shiftMonth(manilaDate(this.now()).slice(0, 7), -i); return {value, label: monthLabel(value)}; }));
  readonly data = computed(() => {
    const snapshot = this.snapshot();
    return buildOwnerReport(snapshot?.properties || [], snapshot?.rooms || [], snapshot?.payments || [], snapshot?.leases || [], snapshot?.bookings || [], snapshot?.visits || [], this.month(), this.updatedAt());
  });
  readonly refreshing = computed(() => REPORT_SOURCES.some(key => !this.sources()[key] || this.sources()[key] === 'loading'));
  readonly failures = computed(() => REPORT_SOURCES.filter(key => this.snapshot()?.sources[key] === 'error'));
  readonly initialLoading = computed(() => !this.snapshot() && this.refreshing());
  readonly reportReady = computed(() => this.ready('properties', 'rooms', 'payments', 'leases'));
  readonly monthTitle = computed(() => monthLabel(this.month()));
  readonly currentTitle = computed(() => monthLabel(this.data().currentMonth));
  constructor() {
    effect(() => {
      if (this.refreshing()) return;
      this.snapshot.set({properties: this.properties(), rooms: this.rooms(), payments: this.payments(), leases: this.leases(), bookings: this.bookings(), visits: this.visits(), sources: this.sources(), now: this.now()});
    });
  }
  ready(...keys: string[]): boolean { return keys.every(key => this.snapshot()?.sources[key] === 'ready'); }
  openReport(view: 'chart' | 'properties', dialog: HTMLDialogElement): void { this.reportView.set(view); dialog.showModal(); }
  setMonth(value: string): void { if (this.months().some(month => month.value === value)) this.selectedMonth.set(value); }
  download(): void {
    if (!this.reportReady() || this.refreshing()) return;
    const url = URL.createObjectURL(new Blob([ownerReportCsv(this.data(), this.month())], {type: 'text/csv;charset=utf-8;'}));
    const link = document.createElement('a'); link.href = url; link.download = `KALIrent-collections-${this.month()}.csv`; link.click();
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}
