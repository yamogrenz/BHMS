import { ListingReviewsComponent } from '../reviews/listing-reviews.component';
import { reconcileRecords } from '../../services/live-records';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import {RoomPricePipe} from '../../services/room-price.pipe';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, inject, input, output, signal, TemplateRef } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { timeout } from 'rxjs';
import { automaticRefresh } from '../../services/automatic-refresh';
import { roomCapacityState } from '../../services/room-capacity';
import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { RoomPhotosComponent, roomPhotoUrl } from '../dashboard/shared/room-photos/room-photos.component';
import { RoomCapacityComponent } from '../dashboard/rooms/room-capacity/room-capacity.component';
import { UpfrontCostsComponent } from '../shared/upfront-costs/upfront-costs.component';
import { BrowseRoom, browseRoomLocation } from './browse-room';

export interface BrowseProperty {
  id: number; name: string; description?: string; address_line?: string; barangay?: string;
  municipality?: string; province?: string; rules?: string; property_images?: string[]; amenities?: string[];
}

@Component({
  selector: 'app-property-discovery',
  host: { '[class.property-list-view]': '!selected()' },
  imports: [ListingReviewsComponent, LoadingSkeletonComponent, RoomPricePipe,CommonModule, FormsModule, ResponsiveFiltersComponent, RoomPhotosComponent, RoomCapacityComponent, UpfrontCostsComponent],
  templateUrl: './property-discovery.component.html',
  styleUrl: './property-discovery.component.css',
})
export class PropertyDiscoveryComponent {
  readonly viewSwitch = input<TemplateRef<unknown> | null>(null);
  readonly rooms = input<BrowseRoom[]>([]);
  readonly roomsLoaded = input(false);
  readonly saved = input<Set<number>>(new Set());
  readonly saveBusy = input<Set<number>>(new Set());
  readonly saveReady = input(false);
  readonly roomOpened = output<BrowseRoom>();
  readonly saveRequested = output<number>();
  readonly messageRequested = output<BrowseRoom>();
  readonly properties = signal<BrowseProperty[]>([]);
  readonly selectedId = signal<number | null>(null);
  readonly selected = computed(() => this.properties().find(p => p.id === this.selectedId()) || null);
  readonly loading = signal(false);
  readonly loaded = signal(false);
  readonly error = signal('');
  readonly roomTypes = ['single', 'double', 'bedspace', 'studio', 'transient'];
  query = ''; barangay = ''; roomType = ''; maxPrice = '';
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);
  private opener?: HTMLElement;
  private fetching = false;
  constructor() {
    this.load();
    this.destroyRef.onDestroy(automaticRefresh(() => this.load()));
  }
  load(): void {
    if (this.fetching) return;
    this.fetching = true;
    this.loading.set(!this.loaded());
    this.http.get<BrowseProperty[]>('http://localhost:5000/api/boarding-houses/discover')
      .pipe(timeout(15000), takeUntilDestroyed(this.destroyRef)).subscribe({
        next: rows => {
          this.fetching = false;
          this.properties.update(previous => reconcileRecords(previous, rows.map(p => ({...p, id: Number(p.id)})).filter(p => Number.isSafeInteger(p.id) && p.id > 0), p => p.id));
          this.loaded.set(true); this.loading.set(false); this.error.set('');
          if (this.selectedId() && !this.selected()) { this.back(); this.error.set('This property is no longer publicly listed.'); }
        },
        error: () => { this.fetching = false; this.loading.set(false); this.loaded.set(true); this.error.set('Could not load properties. Retrying automatically.'); },
      });
  }
  propertyRooms(property: BrowseProperty): BrowseRoom[] {
    // IDs are authoritative: different properties can have identical names.
    return this.rooms().filter(r => Number(r.boarding_house_id) === property.id);
  }
  matchingRooms(property: BrowseProperty): BrowseRoom[] {
    return this.propertyRooms(property).filter(r => (!this.roomType || r.room_type?.toLowerCase() === this.roomType)
      && (!this.maxPrice || (r.room_type==='transient'?Number(r.nightly_rate_cents)/100:Number(r.monthly_rate)) <= Number(this.maxPrice)));
  }
  filtered(): BrowseProperty[] {
    const keyword = this.query.trim().toLowerCase();
    return this.properties().filter(p => (!keyword || [p.name, this.location(p)].join(' ').toLowerCase().includes(keyword))
      && (!this.barangay || this.key(p.barangay) === this.key(this.barangay))
      && (!(this.roomType || this.maxPrice) || this.matchingRooms(p).length > 0));
  }
  private key(value?: string): string { return (value || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  barangays(): string[] {
    const values = new Map<string, string>();
    if (this.barangay) values.set(this.key(this.barangay), this.barangay);
    for (const p of this.properties()) if (p.barangay?.trim()) values.set(this.key(p.barangay), p.barangay.trim());
    return [...values.values()].sort((a,b) => a.localeCompare(b));
  }
  location(p: BrowseProperty): string { return browseRoomLocation(p); }
  slots(p: BrowseProperty): number { return this.propertyRooms(p).reduce((n,r) => n + (roomCapacityState(r).available || 0), 0); }
  availability(p: BrowseProperty): string {if(this.propertyRooms(p).some(r=>r.room_type==='transient'))return 'Check room dates'; const count=this.slots(p); return !this.roomsLoaded() ? 'Checking availability' : count===0 ? 'No open slots' : count===1 ? '1 slot open' : count+' slots open'; }
  rates(p: BrowseProperty,nightly=false): {min:number; max:number;unit:string} | null {
    const rates = this.propertyRooms(p).filter(r=>(r.room_type==='transient')===nightly).map(r => nightly?Number(r.nightly_rate_cents)/100:Number(r.monthly_rate)).filter(n => Number.isFinite(n) && (nightly?n>0:n>=0));
    return rates.length ? {min:Math.min(...rates), max:Math.max(...rates),unit:nightly?'/ day':'/ month'} : null;
  }
  image(p: BrowseProperty): string | null {
    const image = p.property_images?.[0];
    return image && /^data:image\/(png|jpeg|webp);base64,[a-z\d+/]+={0,2}$/i.test(image) ? image : roomPhotoUrl(image);
  }
  roomImage(r: BrowseRoom): string | null { return this.image({id:0,name:'',property_images:r.image_urls}); }
  name(r: BrowseRoom): string { return /^room\b/i.test(r.room_number.trim()) ? r.room_number : 'Room ' + r.room_number; }
  full(r: BrowseRoom): boolean { return roomCapacityState(r).available === 0; }
  hasFilters(): boolean { return !!(this.query.trim() || this.barangay || this.roomType || this.maxPrice); }
  reset(): void { this.query = ''; this.barangay = ''; this.roomType = ''; this.maxPrice = ''; }
  open(p: BrowseProperty, event: Event): void {
    this.opener = event.currentTarget as HTMLElement;
    this.selectedId.set(p.id);
    afterNextRender(() => {
      const heading = this.element.nativeElement.querySelector<HTMLElement>('.property-detail-heading');
      heading?.focus({preventScroll:true}); heading?.scrollIntoView({block:'start'});
    }, {injector:this.injector});
  }
  back(): void {
    this.selectedId.set(null);
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>('[data-property-id="' + this.opener?.dataset['propertyId'] + '"]')?.focus(), {injector:this.injector});
  }
}
