import { CurrencyPipe } from '@angular/common';
import { Component, computed, input, output } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ResponsiveFiltersComponent } from '../../shared/responsive-filters/responsive-filters.component';
import { defaultRoomInventoryFilters, filterRoomInventory, InventoryProperty, InventoryRoom, RoomInventoryFilters } from './room-inventory-filters';

@Component({
  selector: 'app-room-inventory-filters',
  standalone: true,
  imports: [CurrencyPipe, FormsModule, ResponsiveFiltersComponent],
  templateUrl: './room-inventory-filters.component.html',
  styleUrl: './room-inventory-filters.component.css',
})
export class RoomInventoryFiltersComponent {
  readonly rooms = input.required<InventoryRoom[]>();
  readonly properties = input<InventoryProperty[]>([]);
  readonly filters = input<RoomInventoryFilters>(defaultRoomInventoryFilters());
  readonly filtersChange = output<RoomInventoryFilters>();
  readonly resultCount = computed(() => filterRoomInventory(this.rooms(), this.filters()).length);
  readonly propertyOptions = computed(() => {
    const properties = new Map(this.properties().map(property => [String(property.id), property.name]));
    for (const room of this.rooms()) if (room.boarding_house_id !== undefined && !properties.has(String(room.boarding_house_id))) {
      properties.set(String(room.boarding_house_id), room.boarding_house_name ?? `Property #${room.boarding_house_id}`);
    }
    return [...properties].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));
  });
  readonly typeOptions = computed(() => [...new Set(['bedspace', 'single', 'double', ...this.rooms().map(room => room.room_type || 'standard')])].sort());
  readonly maxSlots = computed(() => Math.max(1, this.filters().minSlots, ...this.rooms().map(room => Number(room.capacity) || 0)));
  readonly priceCeiling = computed(() => Math.max(1, this.filters().minRate ?? 0, this.filters().maxRate ?? 0,
    ...this.rooms().map(room => Number.isFinite(Number(room.monthly_rate)) ? Math.ceil(Number(room.monthly_rate)) : 0)));
  readonly lowerPrice = computed(() => this.filters().minRate ?? 0);
  readonly upperPrice = computed(() => this.filters().maxRate ?? this.priceCeiling());
  readonly lowerPercent = computed(() => this.lowerPrice() / this.priceCeiling() * 100);
  readonly upperPercent = computed(() => this.upperPrice() / this.priceCeiling() * 100);
  readonly activeCount = computed(() => {
    const f = this.filters();
    return [!!f.search.trim(), f.availability !== 'all', f.minSlots > 0, f.property !== 'all', f.type !== 'all', f.minRate !== null, f.maxRate !== null, f.freeWifi, f.utilitiesIncluded].filter(Boolean).length;
  });
  readonly summary = computed(() => {
    const label = { all: 'All', vacant: 'Vacant', partial: 'Partial', full: 'Full / Booked' }[this.filters().availability];
    return `${label} · ${this.resultCount()} rooms${this.activeCount() ? ` · ${this.activeCount()} filters` : ''}`;
  });
  set<K extends keyof RoomInventoryFilters>(key: K, value: RoomInventoryFilters[K]): void {
    this.filtersChange.emit({ ...this.filters(), [key]: value });
  }
  reset(): void { this.filtersChange.emit(defaultRoomInventoryFilters()); }
  setPrice(bound: 'minRate' | 'maxRate', value: string | number): void {
    if (value === '') { this.set(bound, null); return; }
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return;
    const price = Math.min(this.priceCeiling(), Math.max(0, parsed));
    this.set(bound, bound === 'minRate' ? Math.min(price, this.upperPrice()) : Math.max(price, this.lowerPrice()));
  }
  typeLabel(type: string): string {
    return type === 'single' ? 'Single Room' : type === 'double' ? 'Double Room' : type.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());
  }
}
