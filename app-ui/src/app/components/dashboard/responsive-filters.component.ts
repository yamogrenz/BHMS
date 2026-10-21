import { Component, ElementRef, EventEmitter, HostListener, Input, OnDestroy, Output, ViewChild, signal } from '@angular/core';

@Component({
  selector: 'app-responsive-filters',
  standalone: true,
  templateUrl: './responsive-filters.component.html',
  styleUrl: './responsive-filters.component.css',
})
export class ResponsiveFiltersComponent implements OnDestroy {
  private static nextId = 0;
  readonly panelId = `filters-${ResponsiveFiltersComponent.nextId++}`;
  @Input() summary = 'All';
  @Input() title = 'Filters';
  @Input() searchable = false;
  @Output() readonly resetRequested = new EventEmitter<void>();
  @ViewChild('trigger') private trigger?: ElementRef<HTMLButtonElement>;
  @ViewChild('panel') private panel?: ElementRef<HTMLElement>;
  readonly expanded = signal(false);
  private focusTimer?: ReturnType<typeof setTimeout>;

  open(search = false): void {
    this.expanded.set(true);
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.focusTimer = setTimeout(() => {
      this.panel?.nativeElement.querySelector<HTMLElement>(search ? 'input[type="search"]' : 'select, input')?.focus();
    });
  }
  close(): void {
    if (this.focusTimer) clearTimeout(this.focusTimer);
    this.expanded.set(false);
    this.trigger?.nativeElement.focus();
  }
  @HostListener('document:keydown', ['$event'])
  onKeydown(event: KeyboardEvent): void {
    if (!this.expanded()) return;
    if (event.key === 'Escape') { event.preventDefault(); this.close(); }
    if (event.key === 'Tab') {
      const controls = [...(this.panel?.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled)') ?? [])].filter((control) => control.getClientRects().length);
      const first = controls[0];
      const last = controls[controls.length - 1];
      if (first && event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (last && !event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  }
  @HostListener('window:resize')
  onResize(): void {
    if (this.expanded() && window.matchMedia('(min-width: 701px)').matches) this.expanded.set(false);
  }
  ngOnDestroy(): void { if (this.focusTimer) clearTimeout(this.focusTimer); }
}
