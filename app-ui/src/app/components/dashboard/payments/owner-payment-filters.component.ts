import { Component, EventEmitter, Input, Output, ViewChild } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ResponsiveFiltersComponent } from '../shared/responsive-filters/responsive-filters.component';
export interface OwnerPaymentFilters {
  search: string;
  month: string;
  property: string;
  room: string;
  method: string;
  status: string;
  type?: string;
}
@Component({
  selector: 'app-owner-payment-filters',
  imports: [FormsModule, ResponsiveFiltersComponent],
  templateUrl: './owner-payment-filters.component.html',
  styleUrl: './owner-payment-filters.component.css',
})
export class OwnerPaymentFiltersComponent {
  @Input() value: OwnerPaymentFilters = {
    search: '',
    month: '',
    property: 'all',
    room: 'all',
    method: 'all',
    status: 'all',
    type: 'all',
  };
  @Input() properties: string[] = [];
  @Input() rooms: string[] = [];
  @Input() bills = false;
  @Output() valueChange = new EventEmitter<OwnerPaymentFilters>();
  @ViewChild('filters') filters?: ResponsiveFiltersComponent;
  update(key: keyof OwnerPaymentFilters, value: string): void {
    this.valueChange.emit({
      ...this.value,
      [key]: value,
      ...(key === 'property' ? { room: 'all' } : {}),
    });
  }
  extraCount(): number {
    return (
      +!!this.value.month +
      +(this.value.property !== 'all') +
      +(this.value.room !== 'all') +
      (this.bills
        ? 0
        : +(this.value.method !== 'all') +
          +(this.value.status !== 'all') +
          +(!!this.value.type && this.value.type !== 'all'))
    );
  }
  open(): void {
    this.filters?.open();
  }
  close(): void {
    this.filters?.close();
  }
  reset(): void {
    this.value = {
      search: this.value.search,
      month: '',
      property: 'all',
      room: 'all',
      method: 'all',
      status: 'all',
      type: 'all',
    };
    this.valueChange.emit(this.value);
  }
}
