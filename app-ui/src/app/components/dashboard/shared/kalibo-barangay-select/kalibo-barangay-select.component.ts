import { Component, ElementRef, HostListener, Injector, afterNextRender, forwardRef, inject, signal, viewChild } from '@angular/core';
import { ControlValueAccessor, NG_VALIDATORS, NG_VALUE_ACCESSOR, ValidationErrors, Validator } from '@angular/forms';

// Philippine Statistics Authority PSGC: https://psa.gov.ph/classification/psgc/barangays/0600407000
export const KALIBO_BARANGAYS = [
  'Andagaw', 'Bachaw Norte', 'Bachaw Sur', 'Briones', 'Buswang New', 'Buswang Old',
  'Caano', 'Estancia', 'Linabuan Norte', 'Mabilo', 'Mobo', 'Nalook', 'Poblacion',
  'Pook', 'Tigayon', 'Tinigaw',
] as const;
let nextId = 0;

@Component({
  selector: 'app-kalibo-barangay-select',
  templateUrl: './kalibo-barangay-select.component.html',
  styleUrl: './kalibo-barangay-select.component.css',
  providers: [
    {provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => KaliboBarangaySelectComponent), multi: true},
    {provide: NG_VALIDATORS, useExisting: forwardRef(() => KaliboBarangaySelectComponent), multi: true},
  ],
})
export class KaliboBarangaySelectComponent implements ControlValueAccessor, Validator {
  readonly options = KALIBO_BARANGAYS;
  readonly id = `kalibo-barangay-${++nextId}`;
  readonly open = signal(false);
  readonly active = signal(0);
  readonly value = signal('');
  readonly disabled = signal(false);
  readonly opensUp = signal(false);
  readonly listHeight = signal(216);
  private readonly host: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private readonly trigger = viewChild<ElementRef<HTMLButtonElement>>('trigger');
  private change: (value: string) => void = () => {};
  private touched: () => void = () => {};
  private search = '';
  private lastKeyTime = 0;

  writeValue(value: string | null): void { this.value.set(value || ''); }
  registerOnChange(fn: (value: string) => void): void { this.change = fn; }
  registerOnTouched(fn: () => void): void { this.touched = fn; }
  setDisabledState(disabled: boolean): void { this.disabled.set(disabled); if (disabled) this.open.set(false); }
  validate(): ValidationErrors | null { return this.options.some(option => option === this.value()) ? null : {required: true}; }
  toggle(): void {
    if (this.disabled()) return;
    if (this.open()) this.open.set(false);
    else {
      const control = this.trigger()?.nativeElement.getBoundingClientRect();
      const anchor = this.host.nativeElement.getBoundingClientRect();
      const body = this.host.nativeElement.closest('.property-create-body')?.getBoundingClientRect();
      if (control) {
        const below = Math.min(body?.bottom ?? innerHeight, innerHeight) - control.bottom - 6;
        const above = anchor.top - Math.max(body?.top ?? 0, 0) - 6;
        const up = below < 250 && above > below;
        this.opensUp.set(up); this.listHeight.set(Math.max(44, Math.min(216, innerHeight * .32, (up ? above : below) - 38)));
      }
      this.open.set(true); this.search = ''; this.highlight(Math.max(0, this.options.findIndex(option => option === this.value())));
    }
  }
  choose(index: number): void {
    if (this.disabled()) return;
    const value = this.options[index]; if (!value) return;
    this.value.set(value); this.change(value); this.touched(); this.open.set(false); this.trigger()?.nativeElement.focus();
  }
  private highlight(index: number): void {
    this.active.set(index);
    afterNextRender(() => this.host.nativeElement.querySelector<HTMLElement>(`#${this.id}-option-${index}`)?.scrollIntoView?.({block:'nearest'}), {injector:this.injector});
  }
  onKey(event: KeyboardEvent): void {
    if (this.disabled()) return;
    const key = event.key;
    if (key === 'Tab') { this.open.set(false); return; }
    if (key === 'Escape') { if (this.open()) { event.preventDefault(); event.stopPropagation(); this.open.set(false); } return; }
    if (['Enter', ' ', 'ArrowDown', 'ArrowUp', 'Home', 'End'].includes(key)) {
      event.preventDefault();
      if (!this.open()) { this.toggle(); if (key === 'End') this.highlight(this.options.length - 1); return; }
      if (key === 'Enter' || key === ' ') { this.choose(this.active()); return; }
      this.highlight(key === 'Home' ? 0 : key === 'End' ? this.options.length - 1 : Math.max(0, Math.min(this.options.length - 1, this.active() + (key === 'ArrowDown' ? 1 : -1))));
    } else if (key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      event.preventDefault(); if (!this.open()) this.toggle();
      this.search = Date.now() - this.lastKeyTime > 700 ? key : this.search + key; this.lastKeyTime = Date.now();
      const index = this.options.findIndex(option => option.toLowerCase().startsWith(this.search.toLowerCase()));
      if (index >= 0) this.highlight(index);
    }
  }
  @HostListener('document:click', ['$event']) outside(event: MouseEvent): void { if (!this.host.nativeElement.contains(event.target as Node)) this.open.set(false); }
  @HostListener('focusout', ['$event']) blur(event: FocusEvent): void { if (!this.host.nativeElement.contains(event.relatedTarget as Node)) { this.open.set(false); this.touched(); } }
}
