import { reconcileRecords } from '../../services/live-records';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import {RoomPricePipe} from '../../services/room-price.pipe';
import { UpfrontCostsComponent } from "../shared/upfront-costs/upfront-costs.component";
import { automaticRefresh } from '../../services/automatic-refresh';
import { finalize, type Subscription, timeout } from 'rxjs';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { CommonModule, CurrencyPipe } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { ChangeDetectorRef, Component, DestroyRef, ElementRef, Injector, ViewChild, afterNextRender, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { RoomCapacityComponent } from '../dashboard/rooms/room-capacity/room-capacity.component';
import { RoomPhotosComponent, roomPhotoUrl } from '../dashboard/shared/room-photos/room-photos.component';
import { roomCapacityState } from '../../services/room-capacity';

interface RoomBudget {
  amount: number;
  period: 'day' | 'month';
}

interface Property {
  id: number;
  name: string;
  address_line: string;
  barangay: string;
  municipality: string;
  province: string;
}
interface Room {
  nightly_rate_cents?:number;stay_type?:string;stay_nights?:number;stay_total_cents?:number;check_in_time?:string;check_out_time?:string;

  id: number;
  boarding_house_id: number;
  room_number: string;
  room_type: string;
  monthly_rate: number; deposit_months?: number | null; security_deposit?: number;
  whole_room_capacity?: number | null;
  capacity: number;
  available_slots?: number;
  leased_occupants?: number;
  is_furnished: boolean;
  status: string;
  description?: string;
  boarding_house_name?: string;
  barangay?: string;
  municipality?: string;
  province?: string;
  image_urls?: string[];
}

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [LoadingSkeletonComponent, RoomPricePipe,UpfrontCostsComponent,BrandLogoComponent, CommonModule, CurrencyPipe, FormsModule, ResponsiveFiltersComponent, RoomCapacityComponent, RoomPhotosComponent],
  templateUrl: './home.component.html',
  styleUrls: ['./home-room-cards.css', './home.component.css', './home-dialogs.css'],
})
export class HomeComponent {
  private readonly http = inject(HttpClient);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private readonly router = inject(Router);
  private readonly session = inject(AuthSessionService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly injector = inject(Injector);
  private roomRequest?: Subscription;
  private refreshingProperties = false;
  private readonly api = 'http://localhost:5000/api';
  @ViewChild('signupDialog') private signupDialog?: ElementRef<HTMLDialogElement>;
  @ViewChild('roomDialog') private roomDialog?: ElementRef<HTMLDialogElement>;
  private roomTrigger?: HTMLElement;
  private signupTrigger?: HTMLElement;
  readonly previewLimit = 8;
  readonly bookingPrompt = signal(false);
  readonly promptReason = signal<'booking' | 'explore'>('booking');
  properties: Property[] = [];
  rooms: Room[] = [];
  loading = true;
  errorMessage = '';
  selectedRoom: Room | null = null;
  roomPhotoIndex = 0;
  area = 'all';
  category = 'all';
  budget: RoomBudget | null = null;
  readonly monthlyBudgets: RoomBudget[] = [1500, 2000, 3000, 5000, 7500, 10000].map(amount => ({ amount, period: 'month' }));
  readonly dailyBudgets: RoomBudget[] = [500, 750, 1000, 1500, 2000, 3000].map(amount => ({ amount, period: 'day' }));

  constructor() {
    this.properties = this.readCache<Property>('bhms_properties_cache');
    this.rooms = this.readCache<Room>('bhms_rooms_cache');
    this.load();
    this.destroyRef.onDestroy(automaticRefresh(() => this.load()));
  }
  load(): void {
    this.loadProperties();
    this.loadRooms();
  }
  private loadProperties(): void {
    if (this.refreshingProperties) return;
    this.refreshingProperties = true;
    this.http.get<Property[]>(`${this.api}/boarding-houses`).pipe(timeout(15_000), finalize(() => this.refreshingProperties = false), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: data => {
        this.properties = reconcileRecords(this.properties, data, property => property.id);
        this.changeDetector.markForCheck();
        this.cache('bhms_properties_cache', data.slice(0, 100).map(({ id, name, address_line, barangay, municipality, province }) => ({ id, name, address_line, barangay, municipality, province })));
      },
      error: () => { /* Rooms can still be browsed with their property name and fallback location. */ },
    });
  }
  private loadRooms(): void {
    if (this.roomRequest && !this.roomRequest.closed) return;
    let params = new HttpParams().set('limit', this.previewLimit).set('availability', 'open');
    if (this.category !== 'all') params = params.set('roomType', this.category);
    if (this.area !== 'all') params = params.set('barangay', this.area);
    if (this.budget) params = params.set('maxPrice', this.budget.amount).set('pricePeriod', this.budget.period);
    const cachePreview = !this.hasActiveFilters();
    this.roomRequest = this.http.get<Room[]>(`${this.api}/rooms`, { params }).pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef)).subscribe({
      next: data => {
        this.rooms = reconcileRecords(this.rooms, data, room => room.id);
        this.changeDetector.markForCheck();
        this.loading = false;
        this.errorMessage = '';
        if (this.selectedRoom) {
          this.selectedRoom = this.rooms.find(room => room.id === this.selectedRoom!.id) ?? this.selectedRoom;
          this.roomPhotoIndex = Math.min(this.roomPhotoIndex, Math.max((this.selectedRoom ? this.roomPhotos(this.selectedRoom).length : 0) - 1, 0));
        }
        // Cache only a small preview. Uploaded photo data can exceed browser storage limits.
        if (cachePreview) this.cache('bhms_rooms_cache', data.filter(room => room.status === 'available' && !this.isFull(room)).slice(0, this.previewLimit).map(room => ({ ...room, image_urls: [] })));
      },
      error: () => {
        this.loading = false;
        this.changeDetector.markForCheck();
        this.errorMessage = this.rooms.length ? 'Showing saved rooms. Current availability could not be loaded.' : 'Rooms are temporarily unavailable. Please try again later.';
      },
    });
  }
  private readCache<T>(key: string): T[] {
    try { const value = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(value) ? value : []; }
    catch { return []; }
  }
  private cache(key: string, value: unknown): void {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* Browsing must work when storage is full or unavailable. */ }
  }
  filteredRooms(): Room[] {
    return this.rooms.filter(room => {
      if (room.status !== 'available' || this.isFull(room) ||
          (this.category !== 'all' && room.room_type !== this.category) ||
          !this.matchesBudget(room)) {
        return false;
      }

      return this.area === 'all' ||
        (room.barangay ?? this.properties.find(property => Number(property.id) === Number(room.boarding_house_id))?.barangay)?.trim().toLowerCase() === this.area.toLowerCase();
    });
  }
  previewRooms(): Room[] { return this.filteredRooms().slice(0, this.previewLimit); }
  areas(): string[] { return [...new Set([...this.properties.map(property => property.barangay?.trim()).filter((area): area is string => !!area), ...(this.area === 'all' ? [] : [this.area])])].sort((a, b) => a.localeCompare(b)); }
  private matchesBudget(room: Room): boolean {
    if (!this.budget) return true;

    const isDaily = room.room_type === 'transient';
    if (isDaily !== (this.budget.period === 'day')) return false;

    const price = isDaily ? Number(room.nightly_rate_cents) / 100 : Number(room.monthly_rate);
    return Number.isFinite(price) && price <= this.budget.amount;
  }

  setCategory(category: string): void {
    this.category = category;
    if (category !== 'all' && this.budget && (category === 'transient') !== (this.budget.period === 'day')) {
      this.budget = null;
    }
    this.filtersChanged();
  }

  filtersChanged(): void {
    this.roomRequest?.unsubscribe();
    this.loading = true;
    this.loadRooms();
  }

  hasActiveFilters(): boolean {
    return this.category !== 'all' || this.area !== 'all' || this.budget !== null;
  }

  resetFilters(): void {
    this.category = 'all';
    this.area = 'all';
    this.budget = null;
    this.filtersChanged();
  }
  roomTitle(room: Room): string { return /^room\b/i.test(room.room_number) ? room.room_number : `Room ${room.room_number}`; }
  isFull(room: Room): boolean { return roomCapacityState(room).available === 0; }
  propertyLocation(room: Room): string {
    const property = this.properties.find(item => Number(item.id) === Number(room.boarding_house_id));
    return [room.barangay ?? property?.barangay, room.municipality ?? property?.municipality, room.province ?? property?.province].filter(Boolean).join(', ') || 'Kalibo, Aklan';
  }
  roomImageSrc(room: Room): string | null { return this.roomPhotos(room)[0] ?? null; }
  roomPhotos(room: Room): string[] {
    return (room.image_urls ?? []).map(image =>
      /^data:image\/(png|jpeg|webp|gif);base64,[a-z\d+/]+={0,2}$/i.test(image) ? image : roomPhotoUrl(image),
    ).filter((image): image is string => !!image);
  }
  openRoomDetails(room: Room): void {
    this.roomTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.selectedRoom = room;
    this.roomPhotoIndex = 0;
    afterNextRender(() => this.roomDialog?.nativeElement.showModal(), { injector: this.injector });
  }
  closeRoomDetails(): void {
    this.roomDialog?.nativeElement.close();
    this.selectedRoom = null;
    this.roomPhotoIndex = 0;
    this.roomTrigger?.focus();
  }
  roomKey(event: KeyboardEvent, room: Room): void {
    if (event.target === event.currentTarget && ['Enter', ' '].includes(event.key)) { event.preventDefault(); this.openRoomDetails(room); }
  }
  previousRoomPhoto(): void { const length = this.selectedRoom ? this.roomPhotos(this.selectedRoom).length : 0; if (length) this.roomPhotoIndex = (this.roomPhotoIndex - 1 + length) % length; }
  nextRoomPhoto(): void { const length = this.selectedRoom ? this.roomPhotos(this.selectedRoom).length : 0; if (length) this.roomPhotoIndex = (this.roomPhotoIndex + 1) % length; }
  scrollTo(sectionId: string): void {
    const section = document.getElementById(sectionId);
    section?.focus({ preventScroll: true });
    section?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
      block: 'start',
    });
  }
  openLogin(): void { this.router.navigateByUrl('/auth/login'); }
  openSignup(): void { this.router.navigateByUrl('/auth/signup'); }
  requestBooking(): void { this.requestAccess('booking'); }
  exploreMore(): void { this.requestAccess('explore'); }
  private requestAccess(reason: 'booking' | 'explore'): void {
    if (this.session.isAuthenticated()) {
      this.router.navigateByUrl(this.session.user()?.role === 'tenant' ? '/browse' : '/dashboard');
      return;
    }
    this.signupTrigger = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.promptReason.set(reason);
    this.bookingPrompt.set(true);
    afterNextRender(() => { if (!this.signupDialog?.nativeElement.open) this.signupDialog?.nativeElement.showModal(); }, { injector: this.injector });
  }
  closeBookingPrompt(): void {
    this.signupDialog?.nativeElement.close();
    this.bookingPrompt.set(false);
    this.signupTrigger?.focus();
  }
}
