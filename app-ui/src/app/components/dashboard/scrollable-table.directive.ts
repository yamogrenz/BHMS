import { AfterViewInit, Directive, ElementRef, OnDestroy, inject, signal } from '@angular/core';

@Directive({
  selector: '.table-wrap',
  standalone: true,
  host: {
    '[class.table-overflows]': 'overflowing()',
    '[attr.tabindex]': 'overflowing() || verticalOverflowing() ? 0 : null',
    '[attr.role]': "overflowing() || verticalOverflowing() ? 'region' : null",
    '[attr.aria-label]': "overflowing() || verticalOverflowing() ? 'Records table. Scroll to see more records and columns.' : null",
  },
})
export class ScrollableTableDirective implements AfterViewInit, OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  readonly overflowing = signal(false);
  readonly verticalOverflowing = signal(false);
  private observer?: ResizeObserver;
  private destroyed = false;

  ngAfterViewInit(): void {
    const measure = () => {
      if (!this.destroyed) {
        this.overflowing.set(this.element.scrollWidth > this.element.clientWidth + 1);
        this.verticalOverflowing.set(this.element.scrollHeight > this.element.clientHeight + 1);
      }
    };
    queueMicrotask(measure);
    if (typeof ResizeObserver !== 'undefined') {
      this.observer = new ResizeObserver(measure);
      this.observer.observe(this.element);
      const table = this.element.querySelector('table');
      if (table) this.observer.observe(table);
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.observer?.disconnect();
  }
}
