import {
  Component,
  computed,
  ElementRef,
  inject,
  Input,
  OnChanges,
  OnDestroy,
  SimpleChanges,
  signal,
  ViewChild,
} from '@angular/core';
import { DatePipe } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, Subject, takeUntil, timeout } from 'rxjs';
import { automaticRefresh } from '../../../services/automatic-refresh';
import { sameCredentials } from '../../../services/session-identity';
import { AuthSessionService } from '../../../services/auth-session.service';
import { manilaDate, shiftMonth } from '../overview/owner/owner-overview.data';
import { buildReport, Mode, pesos, ReportData, Value } from './report-data';

@Component({
  selector: 'app-property-reports',
  imports: [FormsModule, DatePipe],
  templateUrl: './reports.component.html',
  styleUrl: './reports.component.css',
})
export class ReportsComponent implements OnChanges, OnDestroy {
  @Input() managedPropertyId = 0;
  @Input() token = '';
  private readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  readonly modes: Mode[] = ['Occupancy', 'Reservations', 'Financial'];
  readonly mode = signal<Mode>('Occupancy');
  readonly data = signal<ReportData | null>(null);
  readonly selected = signal('');
  readonly report = computed(() => {
    const data = this.data();
    return data && buildReport(data, this.mode(), this.selected());
  });
  readonly view = signal(0);
  readonly table = computed(() => this.report()?.tables[this.view()]);
  readonly pageSize = signal(8);
  private readonly selectedRow = signal(0);
  readonly page = computed(() => Math.floor(this.selectedRow() / this.pageSize()));
  readonly pageCount = computed(() =>
    Math.ceil((this.table()?.rows.length ?? 0) / this.pageSize()),
  );
  private tableObserver?: ResizeObserver;

  // Keep the selected month or first visible record on screen when resizing.
  @ViewChild('tableArea')
  set tableArea(ref: ElementRef<HTMLElement> | undefined) {
    this.tableObserver?.disconnect();
    if (!ref || typeof ResizeObserver === 'undefined') return;
    const area = ref.nativeElement;
    const head = area.querySelector('thead')!;
    this.tableObserver = new ResizeObserver(() => {
      const row = parseFloat(getComputedStyle(area).getPropertyValue('--row-height'));
      const height = area.clientHeight - head.getBoundingClientRect().height - 1;
      this.pageSize.set(row ? Math.max(1, Math.floor(height / row)) : 8);
    });
    this.tableObserver.observe(area);
    this.tableObserver.observe(head);
  }
  goToPage(page: number) {
    this.selectedRow.set(page * this.pageSize());
  }
  readonly busy = signal(false);
  readonly exporting = signal(false);
  readonly error = signal('');
  readonly exportError = signal('');
  readonly current = manilaDate().slice(0, 7);
  from = shiftMonth(this.current, -5);
  to = this.current;
  property = '';
  readonly stale = signal(false);
  private version = 0;
  private fetching = false;
  private readonly cancelRequest = new Subject<void>();
  private filterTimer?: ReturnType<typeof setTimeout>;
  private stopRefresh?: () => void;

  ngOnChanges(changes: SimpleChanges) {
    const token = changes['token'];
    if (!changes['managedPropertyId'] && token && sameCredentials(token.previousValue, this.token))
      return;
    this.cancelPending();
    this.stale.set(false);
    this.property = this.managedPropertyId ? String(this.managedPropertyId) : '';
    this.selected.set(this.property);
    this.data.set(null);
    this.selectedRow.set(0);
    void this.load();
  }
  ngOnInit() {
    this.stopRefresh = automaticRefresh(() => {
      if (!this.fetching && !this.filterTimer && this.valid) void this.load(false, true);
    }, 15000);
  }
  ngOnDestroy() {
    this.stopRefresh?.();
    this.tableObserver?.disconnect();
    this.cancelPending();
    this.cancelRequest.complete();
  }
  private cancelPending() {
    clearTimeout(this.filterTimer);
    this.filterTimer = undefined;
    this.version++;
    this.cancelRequest.next();
    this.fetching = false;
    this.busy.set(false);
    this.exporting.set(false);
  }
  filtersChanged() {
    this.cancelPending();
    if (!this.valid || (!this.edited && !this.stale())) return;
    this.filterTimer = setTimeout(() => {
      this.filterTimer = undefined;
      void this.load();
    }, 300);
  }
  get valid() {
    const month = /^20\d\d-(0[1-9]|1[0-2])$/;
    return (
      month.test(this.from) &&
      month.test(this.to) &&
      this.from <= this.to &&
      this.to <= this.current &&
      this.from >= shiftMonth(this.to, -11)
    );
  }
  get edited() {
    const data = this.data();
    return this.property !== this.selected() || this.from !== data?.from || this.to !== data?.to;
  }
  choose(mode: Mode) {
    this.mode.set(mode);
    this.show(mode === 'Reservations' ? 1 : 0);
    this.exportError.set('');
  }
  show(index: number, row = 0) {
    this.view.set(index);
    this.selectedRow.set(row);
  }
  display(value: Value, money = false) {
    return money && typeof value === 'number' ? pesos(Math.round(value * 100)) : (value ?? '—');
  }
  private readonly shortPesos = new Intl.NumberFormat('en-PH', {
    style: 'currency',
    currency: 'PHP',
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  chartLabel(value: number) {
    if (this.mode() === 'Financial' && (this.report()?.chart.length ?? 0) > 6) {
      return this.shortPesos.format(value / 100);
    }
    return this.chartValue(value);
  }
  chartValue(value: number) {
    return this.mode() === 'Financial' ? pesos(value) : String(value);
  }
  async load(download = false, background = false) {
    if (!this.valid || (download && (this.edited || this.busy()))) return;
    // A user export takes priority over a background request.
    if (this.fetching) this.cancelPending();
    const version = ++this.version;
    const filtersChanged = this.edited;
    this.fetching = true;
    this.busy.set(download || (!background && !this.data()));
    this.exporting.set(download);
    if (!background) this.exportError.set('');
    const params: Record<string, string> = { from: this.from, to: this.to };
    if (this.managedPropertyId) params['managedPropertyId'] = String(this.managedPropertyId);
    else if (this.property) params['propertyId'] = this.property;
    const property = this.property;
    try {
      const data = await firstValueFrom(
        this.http
          .get<ReportData>('http://localhost:5000/api/reports', {
            params,
            headers: { Authorization: 'Bearer ' + (this.token || this.session.token()) },
          })
          .pipe(timeout(20000), takeUntil(this.cancelRequest)),
      );
      if (version !== this.version) return;
      this.stale.set(false);
      this.error.set('');
      this.selected.set(property);
      this.data.set(data);
      if (filtersChanged) this.selectedRow.set(0);
      else if (this.page() >= this.pageCount()) this.goToPage(Math.max(0, this.pageCount() - 1));
      if (download) {
        const report = this.report()!;
        try {
          const { reportWorkbook } = await import('./report-workbook');
          const bytes = await reportWorkbook(report);
          if (version !== this.version) return;
          const link = document.createElement('a');
          link.href = URL.createObjectURL(
            new Blob([bytes], {
              type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
            }),
          );
          link.download =
            'KALIrent-' +
            report.mode +
            '-' +
            (property || 'all') +
            '-' +
            data.from +
            '-to-' +
            data.to +
            '.xlsx';
          link.click();
          setTimeout(() => URL.revokeObjectURL(link.href), 10000);
        } catch {
          if (version === this.version)
            this.exportError.set('Unable to create the workbook. Please try again.');
        }
      }
    } catch (error: any) {
      if (version !== this.version) return;
      const denied = [401, 403, 404].includes(error.status);
      if (this.data() && !denied) {
        this.stale.set(true);
        if (download)
          this.exportError.set('Could not verify the latest figures. Please try exporting again.');
      } else {
        this.data.set(null);
        this.error.set(
          denied
            ? 'You no longer have access to this report.'
            : 'Unable to load reports. Retrying automatically.',
        );
        if (denied && !this.managedPropertyId) this.property = '';
      }
    } finally {
      if (version === this.version) {
        this.fetching = false;
        this.busy.set(false);
        this.exporting.set(false);
      }
    }
  }
}
