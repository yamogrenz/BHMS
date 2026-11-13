import { Component, DestroyRef, ElementRef, Injector, afterNextRender, inject, signal, viewChild } from '@angular/core';

interface Choice { source: HTMLOptionElement; index: number; label: string; group: string; disabled: boolean; }
interface Picker { source: HTMLSelectElement; label: string; choices: Choice[]; selected: number; }

/** Keep native select/form bindings while presenting a bounded picker on small screens. */
@Component({
  selector: 'app-mobile-select',
  templateUrl: './mobile-select.component.html',
  styleUrl: './mobile-select.component.css',
})
export class MobileSelectComponent {
  readonly picker = signal<Picker | null>(null);
  readonly active = signal(0);
  private readonly dialog = viewChild<ElementRef<HTMLDialogElement>>('dialog');
  private readonly list = viewChild<ElementRef<HTMLElement>>('list');
  private readonly injector = inject(Injector);
  private observer?: MutationObserver;
  private search = '';
  private lastKey = 0;
  private disposed = false;

  constructor() {
    afterNextRender(() => {
      document.addEventListener('pointerdown', this.onPointer, true);
      document.addEventListener('mousedown', this.onMouse, true);
      document.addEventListener('click', this.onClick, true);
      document.addEventListener('keydown', this.onKey, true);
      window.addEventListener('resize', this.onResize);
      window.visualViewport?.addEventListener('resize', this.onResize);
      window.visualViewport?.addEventListener('scroll', this.onResize);
    });
    inject(DestroyRef).onDestroy(() => {
      this.disposed = true; this.close(false);
      document.removeEventListener('pointerdown', this.onPointer, true);
      document.removeEventListener('mousedown', this.onMouse, true);
      document.removeEventListener('click', this.onClick, true);
      document.removeEventListener('keydown', this.onKey, true);
      window.removeEventListener('resize', this.onResize);
      window.visualViewport?.removeEventListener('resize', this.onResize);
      window.visualViewport?.removeEventListener('scroll', this.onResize);
    });
  }
  private compact(): boolean { return window.matchMedia('(max-width: 850px), (pointer: coarse)').matches; }
  private select(event: Event): HTMLSelectElement | null {
    const source = event.target;
    return this.compact() && source instanceof HTMLSelectElement && !source.multiple && source.size <= 1 && !source.matches(':disabled') && source.isConnected ? source : null;
  }
  private readonly onPointer = (event: PointerEvent): void => {
    const source = this.select(event);
    if (!source || event.button > 0) return;
    event.preventDefault(); event.stopPropagation();
  };
  private readonly onMouse = (event: MouseEvent): void => { if (this.select(event)) event.preventDefault(); };
  private readonly onClick = (event: MouseEvent): void => {
    const source = this.select(event);
    if (!source) return;
    event.preventDefault(); event.stopPropagation(); this.open(source);
  };
  private label(source: HTMLSelectElement): string {
    const aria = source.getAttribute('aria-label');
    if (aria) return aria;
    const ids = source.getAttribute('aria-labelledby')?.split(/\s+/);
    const labelled = ids?.map(id => document.getElementById(id)?.textContent || '').join(' ').trim();
    if (labelled) return labelled;
    const label = source.labels?.[0]?.cloneNode(true) as HTMLElement | undefined;
    label?.querySelectorAll('select,input,textarea,small').forEach(node => node.remove());
    return label?.textContent?.trim().replace(/\s+/g, ' ') || 'Select an option';
  }
  private open(source: HTMLSelectElement): void {
    if (this.picker()?.source === source) return;
    this.close(false);
    const choices = Array.from(source.options).flatMap((option, index) => {
      const group = option.parentElement instanceof HTMLOptGroupElement ? option.parentElement : null;
      return option.hidden || group?.hidden ? [] : [{ source: option, index, label: option.label, group: group?.label || '', disabled: option.disabled || !!group?.disabled }];
    });
    if (!choices.length) return;
    const selected = choices.findIndex(choice => choice.index === source.selectedIndex);
    this.picker.set({ source, label: this.label(source), choices, selected });
    this.active.set(selected >= 0 && !choices[selected].disabled ? selected : Math.max(0, choices.findIndex(choice => !choice.disabled)));
    this.search = ''; this.lastKey = 0;
    afterNextRender(() => {
      if (this.disposed || this.picker()?.source !== source) return;
      if (!source.isConnected || source.matches(':disabled')) { this.close(false); return; }
      this.resize(); this.dialog()?.nativeElement.showModal(); this.list()?.nativeElement.focus(); this.scrollActive();
      this.observer = new MutationObserver(() => {
        if (!source.isConnected || source.matches(':disabled')) this.close(false);
      });
      this.observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['disabled'] });
    }, { injector: this.injector });
  }
  choose(position: number): void {
    const picker = this.picker(), choice = picker?.choices[position];
    if (!picker || !choice || choice.disabled) return;
    const source = picker.source;
    // Options can refresh while the picker is open; never apply an obsolete index.
    if (!source.isConnected || source.matches(':disabled') || source.options[choice.index] !== choice.source || choice.source.disabled || (choice.source.parentElement instanceof HTMLOptGroupElement && choice.source.parentElement.disabled)) { this.close(); return; }
    const changed = source.selectedIndex !== choice.index;
    source.selectedIndex = choice.index;
    this.close();
    if (changed) {
      source.dispatchEvent(new Event('input', { bubbles: true }));
      source.dispatchEvent(new Event('change', { bubbles: true }));
    }
  }
  close(restoreFocus = true): void {
    const source = this.picker()?.source;
    this.observer?.disconnect(); this.observer = undefined;
    this.dialog()?.nativeElement.close?.(); this.picker.set(null);
    if (restoreFocus && source?.isConnected && !source.matches(':disabled')) source.focus({ preventScroll: true });
  }
  backdrop(event: MouseEvent): void {
    const dialog = this.dialog()?.nativeElement;
    if (!dialog || event.target !== dialog) return;
    const rect = dialog.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) this.close();
  }
  private resize(): void {
    const viewport = window.visualViewport;
    const height = viewport?.height || innerHeight;
    const dialog = this.dialog()?.nativeElement;
    dialog?.style.setProperty('--picker-height', Math.max(80, height - 16) + 'px');
    dialog?.style.setProperty('--picker-center', ((viewport?.offsetTop || 0) + height / 2) + 'px');
  }
  private readonly onResize = (): void => { if (this.picker()) { if (!this.compact()) this.close(); else this.resize(); } };
  private scrollActive(): void { this.dialog()?.nativeElement.querySelector<HTMLElement>('#mobile-choice-' + this.active())?.scrollIntoView?.({ block: 'nearest' }); }
  private highlight(position: number): void {
    this.active.set(position);
    afterNextRender(() => this.scrollActive(), { injector: this.injector });
  }
  private readonly onKey = (event: KeyboardEvent): void => {
    const picker = this.picker();
    if (!picker) {
      const source = this.select(event);
      if (source && ['Enter',' ','ArrowDown','ArrowUp'].includes(event.key)) { event.preventDefault(); event.stopImmediatePropagation(); this.open(source); }
      return;
    }
    // Prevent underlying form/filter dialogs from handling this picker's Escape or Tab.
    event.stopImmediatePropagation();
    if (event.key === 'Escape') { event.preventDefault(); this.close(); return; }
    if (event.key === 'Tab') {
      event.preventDefault();
      const list = this.list()?.nativeElement, close = this.dialog()?.nativeElement.querySelector<HTMLElement>('.mobile-select-close');
      (document.activeElement === list ? close : list)?.focus(); return;
    }
    if (document.activeElement !== this.list()?.nativeElement) return;
    const enabled = picker.choices.map((choice, i) => choice.disabled ? -1 : i).filter(i => i >= 0);
    if (!enabled.length) return;
    if (['ArrowDown','ArrowUp','Home','End','PageDown','PageUp'].includes(event.key)) {
      event.preventDefault();
      const current = Math.max(0, enabled.indexOf(this.active()));
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? enabled.length - 1 : current + (event.key === 'PageDown' ? 5 : event.key === 'PageUp' ? -5 : event.key === 'ArrowDown' ? 1 : -1);
      this.highlight(enabled[Math.max(0, Math.min(enabled.length - 1, next))]);
    } else if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); this.choose(this.active()); }
    else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault(); this.search = Date.now() - this.lastKey > 700 ? event.key : this.search + event.key; this.lastKey = Date.now();
      const position = enabled.find(i => picker.choices[i].label.toLowerCase().startsWith(this.search.toLowerCase()));
      if (position !== undefined) this.highlight(position);
    }
  };
}
