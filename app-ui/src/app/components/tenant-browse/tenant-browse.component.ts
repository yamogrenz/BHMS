import { MessageOwnerComponent } from '../shared/message-owner/message-owner.component';
import { ownerMessageFor } from '../shared/message-owner/owner-message';
import { sameCredentials } from '../../services/session-identity';
import { PropertyDiscoveryComponent } from './property-discovery.component';
import { SavedRoomsService } from './saved-rooms.service';
import { UpfrontCostsComponent } from "../shared/upfront-costs/upfront-costs.component";
import { automaticRefresh } from '../../services/automatic-refresh';
import { timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, HostListener, Injector, Input, OnChanges, OnDestroy, SimpleChanges, afterNextRender, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { RoomCapacityComponent } from '../dashboard/rooms/room-capacity/room-capacity.component';
import { roomCapacityState } from '../../services/room-capacity';
import { BrowseRoom as Room, browseRoomLocation } from './browse-room';
import { BrowseRoomDetailsComponent } from './browse-room-details.component';
import { RoomWaitlistService } from './room-waitlist.service';
import { transientMessage } from '../../services/transient-message';
@Component({
  selector: 'app-tenant-browse',
  standalone: true,
  imports: [MessageOwnerComponent,PropertyDiscoveryComponent,UpfrontCostsComponent,BrandLogoComponent, CommonModule, FormsModule, ResponsiveFiltersComponent, RoomCapacityComponent, BrowseRoomDetailsComponent],
  templateUrl: './tenant-browse.component.html',
  styleUrls: ['./tenant-browse.component.css','./full-room.css','./browse-feedback.css','./request-cards.css','./browse-text.css','./saved-rooms.css'],
  providers:[RoomWaitlistService,SavedRoomsService],
})
export class TenantBrowseComponent implements OnDestroy, OnChanges {
  readonly waitlist = inject(RoomWaitlistService);
  readonly savedRooms = inject(SavedRoomsService);
  @Input() savedOnly = false;
  private readonly router = inject(Router);

  private readonly element: ElementRef<HTMLElement> = inject(ElementRef);
  private readonly injector = inject(Injector);
  private roomOpener?: HTMLElement;
  private requestOpener?: HTMLElement;
  private http = inject(HttpClient);
  private api = 'http://localhost:5000/api';
  @Input({ required: true }) token = '';
  rooms = signal<Room[]>([]);
  selected = signal<Room | null>(null);
  readonly ownerMessageFor = ownerMessageFor;
  messageRoom = signal<Room | null>(null);
  messagePropertyOnly = false;
  private messageOpener?: HTMLElement;
  browseView: 'rooms' | 'properties' = 'rooms';
  query = '';
  maxPrice = '';
  barangay = '';
  roomType = '';
  readonly roomTypes = ['single', 'double', 'bedspace', 'studio', 'transient'];
  readonly location = browseRoomLocation;
  notice = transientMessage();
  loading = signal(false);
  loaded = signal(false);
  bookingRoom = signal<Room | null>(null);
  visitRoom = signal<Room | null>(null);
  preferredVisitDate = '';
  preferredVisitTime = '';
  visitMessage = '';
  moveInDate = '';
  lengthOfStayMonths = '';
  leaseDurationType: 'fixed' | 'open_ended' = 'fixed';
  primaryPurpose = 'student';
  bookingNotes = '';
  reservationAccepted=false;
  houseRulesAccepted = false;
  showRulesModal = false;
  private stopAutoRefresh?: () => void;
  private readonly destroyRef = inject(DestroyRef);
  private hasRoomSnapshot = false;
  private roomSnapshot = new Set<number>();
  constructor() {
    this.load();
    this.stopAutoRefresh = automaticRefresh(() => this.load());
  }
  ngOnChanges(changes:SimpleChanges):void{if(changes['token']){if(!sameCredentials(changes['token'].previousValue,this.token))this.messageRoom.set(null);this.waitlist.connect(this.token);this.savedRooms.connect(this.token);}}
  ngOnDestroy(): void {
    this.stopAutoRefresh?.();
  }
  load() {
    if (this.loading()) return;
    this.loading.set(true);
    this.http
      .get<Room[]>(this.api + '/rooms')
      .pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.loading.set(false);
          this.loaded.set(true);
          // PostgreSQL BIGSERIAL IDs arrive as strings. Keep UI selection,
          // waitlist membership and response checks on one numeric ID type.
          const availableRooms = r.map(room=>({...room,id:Number(room.id),
            owner_id:Number.isSafeInteger(Number(room.owner_id)) && Number(room.owner_id)>0 ? Number(room.owner_id) : undefined}))
            .filter(room=>Number.isSafeInteger(room.id) && room.id>0)
            .filter(room=>room.status === 'available' || room.status === 'occupied' && this.isFull(room));
          const nextSnapshot = new Set(availableRooms.map((room) => room.id));
          if (this.hasRoomSnapshot) {
            const newRoomCount = availableRooms.filter((room) => !this.isFull(room) && !this.roomSnapshot.has(room.id)).length;
            if (newRoomCount) {
              this.notice.set(newRoomCount === 1 ? 'A new room is now available.' : `${newRoomCount} new rooms are now available.`);
            }
          }
          this.hasRoomSnapshot = true;
          this.roomSnapshot = nextSnapshot;
          this.rooms.set(availableRooms);
          this.waitlist.refresh();
          this.savedRooms.refresh();
          const selected = this.selected();
          if (selected) {
            const updated = availableRooms.find((room) => room.id === selected.id);
            if (updated) {
              this.selected.set(updated);
            } else this.closeRoom();
          }
        },
        error: () => { this.loading.set(false); this.loaded.set(true); this.notice.set('Could not load rooms. Retrying automatically.'); },
      });
  }
  filtered() {
    return this.rooms().filter(
      (r) =>
        (!this.savedOnly || this.savedRooms.ready() && this.savedRooms.ids().has(r.id)) &&
        (!this.query.trim() ||
          `${r.room_number} ${r.room_type} ${r.boarding_house_name || ''} ${r.description || ''} ${this.location(r)}`
            .toLowerCase()
            .includes(this.query.trim().toLowerCase())) &&
        (!this.roomType || r.room_type?.trim().toLowerCase() === this.roomType) &&
        (!this.maxPrice || r.monthly_rate <= +this.maxPrice) &&
        (!this.barangay || this.barangayKey(r.barangay) === this.barangayKey(this.barangay)),
    );
  }
  backToDashboard(): void { void this.router.navigate(['/dashboard'], {queryParams: {tab: 'overview'}}); }
  resetFilters(): void { this.query = ''; this.maxPrice = ''; this.barangay = ''; this.roomType = ''; }
  hasFilters(): boolean { return !!(this.query.trim() || this.maxPrice || this.barangay || this.roomType); }
  private barangayKey(value?: string | null): string { return (value || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  barangays(): string[] {
    const locations = new Map<string, string>();
    // Preserve the selected option if a background refresh removes its last listing.
    if (this.barangay) locations.set(this.barangayKey(this.barangay), this.barangay);
    for (const room of this.rooms()) {
      const label = room.barangay?.trim().replace(/\s+/g, ' ');
      if (label && !locations.has(this.barangayKey(label))) locations.set(this.barangayKey(label), label);
    }
    return [...locations.values()].sort((a, b) => a.localeCompare(b));
  }
  roomName(room: Room): string { return /^room\b/i.test(room.room_number.trim()) ? room.room_number.trim() : `Room ${room.room_number}`; }
  availability(room: Room): string { const {available} = roomCapacityState(room); return available === null ? 'Check availability' : available === 0 ? 'Full' : available === 1 ? '1 slot open' : `${available} slots open`; }
  isFull(room: Room): boolean { return roomCapacityState(room).available === 0; }
  browseRooms(): void { void this.router.navigate(['/browse']); }
  book(r: Room) {
    if (this.isFull(r)) { this.notice.set('This room is currently full. Choose a room with an available slot.'); return; }
    this.prepareRequestFocus(r, 'book');
    this.bookingRoom.set(r);this.reservationAccepted=false;
    this.moveInDate = '';
    this.lengthOfStayMonths = '';
    this.leaseDurationType = 'fixed';
    this.primaryPurpose = 'student';
    this.bookingNotes = '';
    this.houseRulesAccepted = false;
  }
  cancelBooking(): void { this.bookingRoom.set(null); this.moveInDate = ''; this.lengthOfStayMonths = ''; this.leaseDurationType = 'fixed'; this.primaryPurpose = 'student'; this.bookingNotes = ''; this.houseRulesAccepted = false; this.showRulesModal = false; this.restoreRequestFocus(); }
  submitBooking(): void {
    const room = this.bookingRoom();
    if (!room || !this.moveInDate || (this.leaseDurationType === 'fixed' && !this.lengthOfStayMonths)) { this.notice.set('Choose your move-in date and length of stay first.'); return; }
    const latest = this.rooms().find(record => record.id === room.id);
    if (room.capacity < 1 || latest && this.isFull(latest)) { this.notice.set('This room is currently full. Choose a room with an available slot.'); return; }
    if(Number(room.reservation_fee_cents)>0&&!this.reservationAccepted){this.notice.set('Accept the reservation amount and cancellation policy first.');return;}
    if (!this.houseRulesAccepted) { this.notice.set('Please agree to the property rules before booking.'); return; }
    this.http
      .post(
        this.api + '/bookings',
        { ...(Number(room.reservation_fee_cents)>0?{reservationAccepted:this.reservationAccepted,reservationQuote:{feeCents:Number(room.reservation_fee_cents),policy:room.reservation_refund_policy||'refundable',note:room.reservation_policy_note||'',holdHours:Number(room.reservation_hold_hours||24)}}:{}),roomId: room.id, moveInDate: this.moveInDate, numberOfOccupants: 1, lengthOfStayMonths: this.leaseDurationType === 'fixed' ? +this.lengthOfStayMonths : null, isOpenEnded: this.leaseDurationType === 'open_ended', primaryPurpose: this.primaryPurpose, notes: this.bookingNotes, houseRulesAccepted: this.houseRulesAccepted },
        { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }) },
      )
      .subscribe({
        next: () => { this.notice.set('Booking request sent. The owner will review it shortly.'); this.cancelBooking(); },
        error: (e) => this.notice.set(e.error?.message || 'Could not book room.'),
      });
  }
  requestVisit(r: Room): void {
    if(this.isFull(r)){this.notice.set('Visits are unavailable while this room is fully booked. Join its waitlist for an availability email.');return;}
    this.prepareRequestFocus(r, 'visit');
    this.visitRoom.set(r);
    this.preferredVisitDate = '';
    this.preferredVisitTime = '';
    this.visitMessage = '';
  }
  messageOwner(room: Room, propertyOnly = false): void {
    if (!room.owner_id) { this.notice.set('This owner is not available for messaging.'); return; }
    this.messageOpener = document.activeElement instanceof HTMLElement ? document.activeElement : undefined;
    this.messagePropertyOnly = propertyOnly;
    this.messageRoom.set(room);
  }
  closeMessage(): void {
    this.messageRoom.set(null);
    afterNextRender(() => { if (this.messageOpener?.isConnected) this.messageOpener.focus({ preventScroll: true }); }, { injector: this.injector });
  }
  cancelVisitRequest(): void {
    this.visitRoom.set(null);
    this.preferredVisitDate = '';
    this.preferredVisitTime = '';
    this.visitMessage = '';
    this.restoreRequestFocus();
  }
  submitVisitRequest(): void {
    const room = this.visitRoom();
    if (!room || !this.preferredVisitDate || !this.preferredVisitTime) {
      this.notice.set('Choose your preferred visit date and time first.');
      return;
    }
    const latest=this.rooms().find(record=>record.id===room.id);
    if(this.isFull(latest || room)){this.notice.set('This room is fully booked. Visits are currently unavailable.');return;}
    this.http.post(this.api + '/visits', {
      roomId: room.id,
      preferredVisitDate: this.preferredVisitDate,
      preferredVisitTime: this.preferredVisitTime,
      message: this.visitMessage,
    }, { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }) }).subscribe({
      next: () => { this.notice.set('Visit request sent. The owner will contact you to arrange a viewing.'); this.cancelVisitRequest(); },
      error: (e) => this.notice.set(e.error?.message || 'Could not request a visit.'),
    });
  }
  requestVisitFromBooking(room: Room): void {
    this.requestVisit(room);
    this.cancelBooking();
  }
  openRulesModal(): void { this.showRulesModal = true; this.focusRequestControl('.rules-modal .modal-close'); }
  closeRulesModal(): void { this.showRulesModal = false; this.focusRequestControl('.booking-request-card .terms-link'); }
  agreeToHouseRules(): void { this.houseRulesAccepted = true; this.closeRulesModal(); }
  private prepareRequestFocus(room: Room, action: 'book' | 'visit'): void {
    if (!this.bookingRoom() && !this.visitRoom()) {
      this.requestOpener = document.activeElement instanceof HTMLElement && document.activeElement.closest('.room-card,app-property-discovery')
        ? document.activeElement : this.element.nativeElement.querySelector<HTMLElement>(`[data-room-id="${room.id}"] .${action}`) || undefined;
    }
    this.focusRequestControl('.request-card .modal-close');
  }
  private focusRequestControl(selector: string): void {
    afterNextRender(() => this.element.nativeElement.querySelector<HTMLElement>(selector)?.focus(), {injector:this.injector});
  }
  private restoreRequestFocus(): void {
    afterNextRender(() => { if (!this.bookingRoom() && !this.visitRoom() && !this.selected() && this.requestOpener?.isConnected) this.requestOpener.focus(); }, {injector:this.injector});
  }
  @HostListener('document:keydown', ['$event'])
  onRequestKey(event: KeyboardEvent): void {
    if (!this.bookingRoom() && !this.visitRoom()) return;
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if (this.showRulesModal) this.closeRulesModal(); else if (this.bookingRoom()) this.cancelBooking(); else this.cancelVisitRequest();
    }
    if (event.key !== 'Tab') return;
    const card = this.element.nativeElement.querySelector<HTMLElement>(this.showRulesModal ? '.rules-modal' : '.request-card');
    const controls = [...(card?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled),select:not(:disabled),textarea:not(:disabled)') || [])];
    const first = controls[0], last = controls.at(-1); if (!first || !last) return;
    if (!controls.includes(document.activeElement as HTMLElement)) { event.preventDefault(); (event.shiftKey ? last : first).focus(); }
    else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  imageSrc(r: Room): string | null {
    const image = r.image_urls?.[0];
    return image ? (image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`) : null;
  }
  openRoom(r: Room): void {
    this.roomOpener = document.activeElement instanceof HTMLElement && document.activeElement.closest('.room-card,app-property-discovery')
      ? document.activeElement : this.element.nativeElement.querySelector<HTMLElement>(`[data-room-id="${r.id}"] h3 button`) || undefined;
    this.selected.set(r);
  }
  closeRoom(restoreFocus = true): void {
    this.selected.set(null);
    if(restoreFocus) afterNextRender(() => { if(this.roomOpener?.isConnected && !this.selected() && !this.bookingRoom() && !this.visitRoom()) this.roomOpener.focus(); },{injector:this.injector});
  }
  other() {
    const r = this.selected();
    return r
      ? this.rooms().filter((x) => x.boarding_house_name === r.boarding_house_name && x.id !== r.id)
      : [];
  }
}
