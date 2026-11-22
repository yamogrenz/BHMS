import { FormsModule } from '@angular/forms';
import {
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  Input,
  OnDestroy,
  Output,
  ViewChild,
  signal,
} from '@angular/core';

@Component({
  selector: 'app-responsive-filters',
  standalone: true,
  imports: [FormsModule],
  host: {
    '[class.dashboard-filter-tools]': 'iconOnly',
    '[class.inline-search-open]': 'searchExpanded()',
  },
  templateUrl: './responsive-filters.component.html',
  styleUrl: './responsive-filters.component.css',
})
export class ResponsiveFiltersComponent implements OnDestroy {
  private static nextId = 0;
  readonly panelId = `filters-${ResponsiveFiltersComponent.nextId++}`;
  @Input() summary = 'All';
  @Input() title = 'Filters';
  @Input() searchable = false;
  @Input() showReset = true;
  @Input() iconOnly = false;
  @Input() hasActiveFilters = false;
  @Input() inlineSearch = false;
  @Input() showFilters = true;
  @Input() searchQuery = '';
  @Input() searchPlaceholder = 'Search records...';
  @Input() searchInputId = '';
  @Input() searchName = '';
  @Output() readonly searchQueryChange = new EventEmitter<string>();
  @ViewChild('inlineInput') private inlineInput?: ElementRef<HTMLInputElement>;
  readonly searchExpanded = signal(false);
  @Output() readonly resetRequested = new EventEmitter<void>();
  @Output() readonly resultsRequested = new EventEmitter<void>();
  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('searchTrigger') private searchTrigger?: ElementRef<HTMLButtonElement>;
  private returnFocus?: HTMLButtonElement;
  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;
  readonly expanded = signal(false);
  private focusTimer?: ReturnType<typeof setTimeout>;

  toggleSearch(): void {
    if (this.searchExpanded()) {
      this.closeSearch();
      return;
    }
    this.searchExpanded.set(true);
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => this.inlineInput?.nativeElement.focus({ preventScroll: true }));
  }
  closeSearch(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.searchExpanded.set(false);
    this.searchTrigger?.nativeElement.focus({ preventScroll: true });
  }
  setSearch(value: string): void {
    this.searchQueryChange.emit(value);
  }
  reset(): void {
    const query = this.searchQuery;
    this.resetRequested.emit();
    if (this.inlineSearch) this.searchQueryChange.emit(query);
  }
  open(search = false): void {
    this.returnFocus = (search ? this.searchTrigger : this.trigger)?.nativeElement;
    this.expanded.set(true);
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      this.panel?.nativeElement
        .querySelector<HTMLElement>(
          search ? 'input[type="search"]' : this.iconOnly ? 'select' : 'select, input',
        )
        ?.focus();
    });
  }
  close(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.expanded.set(false);
    (this.returnFocus ?? this.trigger?.nativeElement)?.focus();
  }
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.expanded()) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    }
    if (event.key === 'Tab') {
      const controls = [
        ...(this.panel?.nativeElement.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), select:not(:disabled)',
        ) ?? []),
      ].filter((control) => control.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (first && event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (last && !event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
  }
  @HostListener('window:resize')
  onResize(): void {
    if (!this.iconOnly && this.expanded() && window.matchMedia('(min-width: 701px)').matches)
      this.expanded.set(false);
  }
  ngOnDestroy(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
  }
}
