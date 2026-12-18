import { reconcileRecords } from '../../services/live-records';
import { LoadingSkeletonComponent } from '../shared/loading-skeleton/loading-skeleton.component';
import { BookingErrorDialogComponent } from './booking-error-dialog.component';
import { BookingSchedulePickerComponent, type ScheduleChoice } from '../shared/booking-schedule-picker/booking-schedule-picker.component';
import {RoomPricePipe} from '../../services/room-price.pipe';
import { MessageOwnerComponent } from '../shared/message-owner/message-owner.component';
import { ownerMessageFor } from '../shared/message-owner/owner-message';
import { sameCredentials } from '../../services/session-identity';
import { PropertyDiscoveryComponent } from './property-discovery.component';
import { SavedRoomsService } from './saved-rooms.service';
import { UpfrontCostsComponent } from "../shared/upfront-costs/upfront-costs.component";
import { automaticRefresh } from '../../services/automatic-refresh';
import { type Subscription, timeout } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, HostListener, Injector, Input, OnChanges, OnDestroy, SimpleChanges, afterNextRender, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { requiredDeposit } from '../shared/upfront-costs/deposit-rule';
import { roomCapacityState } from '../../services/room-capacity';
import { KALIBO_BARANGAYS } from '../dashboard/shared/kalibo-barangay-select/kalibo-barangay-select.component';
import { BrowseRoom as Room, browseRoomLocation } from './browse-room';
import { BrowseRoomDetailsComponent } from './browse-room-details.component';
import { RoomWaitlistService } from './room-waitlist.service';
import { transientMessage } from '../../services/transient-message';
@Component({
  selector: 'app-tenant-browse',
  standalone: true,
  imports: [LoadingSkeletonComponent, BookingErrorDialogComponent,BookingSchedulePickerComponent,RoomPricePipe,MessageOwnerComponent,PropertyDiscoveryComponent,UpfrontCostsComponent,BrandLogoComponent, CommonModule, FormsModule, ResponsiveFiltersComponent, BrowseRoomDetailsComponent],
  templateUrl: './tenant-browse.component.html',
  styleUrls: ['./tenant-browse.component.css','./full-room.css','./browse-feedback.css','./request-cards.css','./booking-steps.css','./browse-text.css','./saved-rooms.css','./browse-room-cards.css','./request-colors.css','./mobile-browse-toolbar.css','./booking-confirmation.css'],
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
  readonly requiredDeposit = requiredDeposit;
  upfrontEstimate(room: Room): number { return Math.round((Number(room.monthly_rate || 0)+requiredDeposit(room))*100)/100; }
  notice = transientMessage();
  loading = signal(false);
  loaded = signal(false);
  bookingRoom = signal<Room | null>(null);
  visitRoom = signal<Room | null>(null);
  preferredVisitDate = '';
  preferredVisitTime = '';
  visitMessage = '';
  arrivalTime='';stayDays:number|string=1;guestCount=1;
  formatMoveInTime(value: string): string {
    if(!/^([01]\d|2[0-3]):[0-5]\d$/.test(value))return '';
    const hour=Number(value.slice(0,2));return (hour%12 || 12)+value.slice(2)+(hour>=12?' pm':' am');
  }
  get transientDepartureDate():string {if(!/^\d{4}-\d{2}-\d{2}$/.test(this.moveInDate)||!Number.isFinite(Date.parse(this.moveInDate))||!Number.isInteger(Number(this.stayDays))||Number(this.stayDays)<1||Number(this.stayDays)>365)return '';return new Date(Date.parse(this.moveInDate+'T00:00:00Z')+Number(this.stayDays)*86400000).toISOString().slice(0,10);}
  moveInDate = '';
  onVisitSchedulePicked(choice: ScheduleChoice): void { if(choice.kind==='date')this.preferredVisitDate=choice.value;else this.preferredVisitTime=choice.value; }
  onMoveInSchedulePicked(choice: ScheduleChoice): void { if(choice.kind==='date')this.moveInDate=choice.value;else this.arrivalTime=choice.value; }
  lengthOfStayMonths = '';
  leaseDurationType: 'fixed' | 'open_ended' = 'fixed';
  primaryPurpose = 'student';
  bookingNotes = '';
  bookingStep: 'details' | 'review' = 'details';
  readonly bookingSent=signal<{reference:string;room:Room;moveInDate:string;time:string;days:number;guests:number;months:string;openEnded:boolean}|null>(null);
  closeBookingSent():void{this.bookingSent.set(null);this.restoreRequestFocus();}
  viewMyBookings():void{this.bookingSent.set(null);void this.router.navigate(['/dashboard'],{queryParams:{tab:'bookings'}});}
  bookingSending = false;
  bookingError = '';
  reservationAccepted=false;
  houseRulesAccepted = false;
  showRulesModal = false;
  private stopAutoRefresh?: () => void;
  private readonly destroyRef = inject(DestroyRef);
  private hasRoomSnapshot = false;
  private fetchingRooms = false;
  private roomRequest?: Subscription;
  private filterTimer?: ReturnType<typeof setTimeout>;
  private readonly pageSize = 24;
  readonly page = signal(0);
  readonly hasNextPage = signal(false);

  private usesPagination(): boolean {
    return !this.savedOnly && this.browseView === 'rooms';
  }

  setBrowseView(view: 'rooms' | 'properties'): void {
    if (view === this.browseView) return;
    this.browseView = view;
    this.filtersChanged();
  }

  filtersChanged(delay = 0): void {
    if (this.savedOnly) return;
    clearTimeout(this.filterTimer);
    this.filterTimer = undefined;
    this.cancelRoomRequest();
    this.page.set(0);
    this.hasNextPage.set(false);
    this.hasRoomSnapshot = false;
    this.loading.set(true);
    if (!delay) {
      this.load(false);
      return;
    }
    this.filterTimer = setTimeout(() => {
      this.filterTimer = undefined;
      this.load(false);
    }, delay);
  }

  changePage(step: -1 | 1): void {
    if (this.loading() || (step === -1 ? this.page() === 0 : !this.hasNextPage())) return;
    this.cancelRoomRequest();
    this.page.update(page => page + step);
    this.hasRoomSnapshot = false;
    this.loading.set(true);
    this.load(false);
  }

  private cancelRoomRequest(): void {
    this.roomRequest?.unsubscribe();
    this.fetchingRooms = false;
  }
  private roomSnapshot = new Set<number>();
  constructor() {
    this.load();
    this.stopAutoRefresh = automaticRefresh(() => this.load());
  }
  ngOnChanges(changes:SimpleChanges):void{if(changes['savedOnly'] && this.savedOnly){this.cancelRoomRequest();this.load(false);}if(changes['token']){if(!sameCredentials(changes['token'].previousValue,this.token))this.messageRoom.set(null);this.waitlist.connect(this.token);this.savedRooms.connect(this.token);}}
  ngOnDestroy(): void {
    this.stopAutoRefresh?.();
    clearTimeout(this.filterTimer);
  }
  load(refreshMembership = true) {
    if (this.fetchingRooms || this.filterTimer) return;
    this.fetchingRooms = true;
    this.loading.set(this.loading() || !this.loaded());
    const paginated = this.usesPagination();
    let params = new HttpParams();
    if (paginated) {
      params = params.set('availability', 'browsable').set('limit', this.pageSize + 1)
        .set('offset', this.page() * this.pageSize);
      if (this.query.trim()) params = params.set('q', this.query.trim().slice(0, 120));
      if (this.roomType) params = params.set('roomType', this.roomType);
      if (this.barangay) params = params.set('barangay', this.barangay);
      if (this.maxPrice !== '' && this.maxPrice != null && Number.isFinite(+this.maxPrice) && +this.maxPrice >= 0) {
        params = params.set('maxPrice', (+this.maxPrice).toFixed(2));
      }
    }
    this.roomRequest = this.http
      .get<Room[]>(this.api + '/rooms', { params })
      .pipe(timeout(15_000), takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (r) => {
          this.fetchingRooms = false;
          this.loading.set(false);
          this.loaded.set(true);
          // PostgreSQL BIGSERIAL IDs arrive as strings. Keep UI selection,
          // waitlist membership and response checks on one numeric ID type.
          this.hasNextPage.set(paginated && r.length > this.pageSize);
          const results = paginated ? r.slice(0, this.pageSize) : r;
          const availableRooms = results.map(room=>({...room,id:Number(room.id),
            owner_id:Number.isSafeInteger(Number(room.owner_id)) && Number(room.owner_id)>0 ? Number(room.owner_id) : undefined}))
            .filter(room=>Number.isSafeInteger(room.id) && room.id>0)
            .filter(room=>room.status === 'available' || room.status === 'occupied' && this.isFull(room));
          const nextSnapshot = new Set(availableRooms.map((room) => room.id));
          if (!paginated && this.hasRoomSnapshot) {
            const newRoomCount = availableRooms.filter((room) => !this.isFull(room) && !this.roomSnapshot.has(room.id)).length;
            if (newRoomCount) {
              this.notice.set(newRoomCount === 1 ? 'A new room is now available.' : `${newRoomCount} new rooms are now available.`);
            }
          }
          this.hasRoomSnapshot = true;
          this.roomSnapshot = nextSnapshot;
          this.rooms.update(previous => reconcileRecords(previous, availableRooms, room => room.id));
          if (refreshMembership) {
            this.waitlist.refresh();
            this.savedRooms.refresh();
          }
          const selected = this.selected();
          if (selected) {
            const updated = this.rooms().find((room) => room.id === selected.id);
            if (updated) {
              this.selected.set(updated);
            } else if (!paginated) this.closeRoom();
          }
        },
        error: () => { this.fetchingRooms = false; this.loading.set(false); this.loaded.set(true); this.notice.set('Could not load rooms. Retrying automatically.'); },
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
        (!this.maxPrice || (r.room_type==='transient'?Number(r.nightly_rate_cents)/100:r.monthly_rate) <= +this.maxPrice) &&
        (!this.barangay || this.barangayKey(r.barangay) === this.barangayKey(this.barangay)),
    );
  }
  backToDashboard(): void { void this.router.navigate(['/dashboard'], {queryParams: {tab: 'overview'}}); }
  resetFilters(): void { this.query = ''; this.maxPrice = ''; this.barangay = ''; this.roomType = ''; this.filtersChanged(); }
  hasFilters(): boolean { return !!(this.query.trim() || this.maxPrice || this.barangay || this.roomType); }
  private barangayKey(value?: string | null): string { return (value || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
  browseBarangays(): string[] {
    const locations = new Map<string, string>();
    for (const label of [...this.barangays(), ...KALIBO_BARANGAYS]) {
      const key = this.barangayKey(label);
      if (!locations.has(key)) locations.set(key, label);
    }
    return [...locations.values()].sort((a, b) => a.localeCompare(b));
  }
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
  availability(room: Room): string { if(room.room_type==='transient')return 'Check stay dates'; const {available} = roomCapacityState(room); return available === null ? 'Check availability' : available === 0 ? 'Full' : room.whole_room_capacity ? 'Entire room open' : available === 1 ? '1 slot open' : `${available} slots open`; }
  isFull(room: Room): boolean { return roomCapacityState(room).available === 0; }
  browseRooms(): void { void this.router.navigate(['/browse']); }
  book(r: Room) {
    if (this.isFull(r)) { this.notice.set('This room is currently full. Choose a room with an available slot.'); return; }
    this.notice.set('');
    this.prepareRequestFocus(r, 'book');
    if(r.room_type==='transient'&&!Number(r.nightly_rate_cents)){this.notice.set('The owner must set a daily price before this room can be booked.');return;}
    this.arrivalTime='';this.stayDays=1;this.guestCount=1;
    this.bookingRoom.set(r);this.reservationAccepted=false;this.bookingStep='details';this.bookingError='';
    this.moveInDate = '';
    this.lengthOfStayMonths = '';
    this.leaseDurationType = 'fixed';
    this.primaryPurpose = 'student';
    this.bookingNotes = '';
    this.houseRulesAccepted = false;
  }
  cancelBooking(): void { if(this.bookingSending || this.checkingStayDates)return;this.bookingStep='details';this.bookingError='';this.reservationAccepted=false;this.bookingRoom.set(null); this.moveInDate = ''; this.lengthOfStayMonths = ''; this.leaseDurationType = 'fixed'; this.primaryPurpose = 'student'; this.bookingNotes = ''; this.houseRulesAccepted = false; this.showRulesModal = false; this.restoreRequestFocus(); }
  dismissBookingError(): void { this.bookingError=''; this.focusRequestControl(this.bookingStep==='review'?'.booking-submit':'.booking-next'); }
  checkingStayDates=false;
  stayNights(): number {return Number(this.stayDays)||0;}
  bookingDetailsValid(): boolean {
    const room=this.bookingRoom();if(room?.room_type==='transient')return /^\d{4}-\d{2}-\d{2}$/.test(this.moveInDate)&&Number.isFinite(Date.parse(this.moveInDate))&&new Date(this.moveInDate+'T00:00:00Z').toISOString().slice(0,10)===this.moveInDate&&/^([01]\d|2[0-3]):[0-5]\d$/.test(this.arrivalTime)&&Date.parse(this.moveInDate+'T'+this.arrivalTime+':00+08:00')>Date.now()&&Number.isInteger(Number(this.stayDays))&&Number(this.stayDays)>=1&&Number(this.stayDays)<=365&&Number.isInteger(Number(this.guestCount))&&Number(this.guestCount)>=1&&Number(this.guestCount)<=room.capacity;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(this.moveInDate) ? new Date(this.moveInDate+'T00:00:00Z') : null;
    return !!date && Number.isFinite(date.getTime()) && date.toISOString().slice(0,10)===this.moveInDate &&
      (this.leaseDurationType==='open_ended' || this.leaseDurationType==='fixed' && Number.isInteger(Number(this.lengthOfStayMonths)) && Number(this.lengthOfStayMonths)>=1) &&
      ['student','working_professional','other'].includes(this.primaryPurpose);
  }
  hasReservationFee(room: Room): boolean { return room.room_type==='transient'||Number(room.reservation_fee_cents)>0; }
  reviewBooking(): void {
    if(this.bookingSending || this.checkingStayDates || !this.bookingRoom() || !this.bookingDetailsValid())return;
    const room=this.bookingRoom()!;
    if(room.room_type==='transient'){
      const start=this.moveInDate,time=this.arrivalTime,days=Number(this.stayDays);this.checkingStayDates=true;this.bookingError='';
      this.http.get<{available:boolean;nightlyRateCents:number}>(this.api+'/rooms/'+room.id+'/availability?checkIn='+start+'&arrivalTime='+encodeURIComponent(time)+'&stayDays='+days).pipe(timeout(15000),takeUntilDestroyed(this.destroyRef)).subscribe({next:r=>{this.checkingStayDates=false;if(this.bookingRoom()!==room||start!==this.moveInDate||time!==this.arrivalTime||days!==Number(this.stayDays))return;if(!r.available){this.bookingError='This room is reserved for those dates. Choose another stay.';return;}if(r.nightlyRateCents!==Number(room.nightly_rate_cents)){this.bookingError='The daily price changed. Close this request and refresh the room.';return;}this.bookingStep='review';this.focusBookingStep('.booking-review h3');},error:e=>{this.checkingStayDates=false;if(this.bookingRoom()===room)this.bookingError=e.error?.message||'Could not check these dates. Please try again.';}});return;
    }
    this.bookingStep='review';this.bookingError='';this.focusBookingStep('.booking-review h3');
  }
  editBookingDetails(): void {
    if(this.bookingSending)return;
    this.bookingStep='details';this.bookingError='';this.focusBookingStep('.booking-move-in h3');
  }
  private focusBookingStep(selector: string): void {
    afterNextRender(()=>{const body=this.element.nativeElement.querySelector<HTMLElement>('.booking-request-card .request-body');if(body)body.scrollTop=0;this.element.nativeElement.querySelector<HTMLElement>(selector)?.focus({preventScroll:true});},{injector:this.injector});
  }
  submitBooking(): void {
    if(this.bookingSending)return;
    const room = this.bookingRoom();
    if (!room || !this.bookingDetailsValid()) { this.bookingError='Choose a valid move-in date and length of stay first.'; return; }
    const latest = this.rooms().find(record => record.id === room.id);
    if (room.capacity < 1 || latest && this.isFull(latest)) { this.bookingError='This room is currently full. Choose a room with an available slot.';return; }
    if(this.bookingStep!=='review'){this.reviewBooking();return;}
    if(this.hasReservationFee(room) && !this.reservationAccepted){this.bookingError='Accept the reservation amount and cancellation policy first.';return;}
    if (!this.houseRulesAccepted) { this.bookingError='Please agree to the property rules before booking.';return; }
    this.bookingSending=true;this.bookingError='';
    this.http.post<{booking_reference?:string}>(this.api + '/bookings',
      { ...(room.room_type==='transient'?{arrivalTime:this.arrivalTime,stayDays:Number(this.stayDays),nightlyRateCents:Number(room.nightly_rate_cents)}:{rentalMode:room.whole_room_capacity?'entire_room':'per_slot',quotedRent:Number(room.monthly_rate)}),...(this.hasReservationFee(room)?{reservationAccepted:this.reservationAccepted,reservationQuote:{feeCents:Number(room.room_type==='transient'?room.nightly_rate_cents:room.reservation_fee_cents),policy:room.reservation_refund_policy||'refundable',note:room.reservation_policy_note||'',holdHours:Number(room.reservation_hold_hours||(room.room_type==='transient'?4:24))}}:{}),roomId: room.id, moveInDate: this.moveInDate, numberOfOccupants:room.room_type==='transient'?Number(this.guestCount):1, lengthOfStayMonths: this.leaseDurationType === 'fixed' ? +this.lengthOfStayMonths : null, isOpenEnded: this.leaseDurationType === 'open_ended', primaryPurpose: this.primaryPurpose, notes: this.bookingNotes, houseRulesAccepted: this.houseRulesAccepted },
      { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }) },
    ).pipe(timeout(20_000),takeUntilDestroyed(this.destroyRef)).subscribe({
      next:response=>{const summary={reference:response.booking_reference||'',room,moveInDate:this.moveInDate,time:this.arrivalTime,days:Number(this.stayDays),guests:Number(this.guestCount),months:this.lengthOfStayMonths,openEnded:this.leaseDurationType==='open_ended'};this.bookingSending=false;this.cancelBooking();this.notice.set('Booking request sent. The owner will review it shortly.');this.bookingSent.set(summary);this.focusRequestControl('.booking-sent-card .modal-close');},
      error:e=>{this.bookingSending=false;this.bookingError=e.error?.message||'Could not send your booking. Your details are kept; try again.';},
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
    afterNextRender(() => { if (!this.bookingRoom() && !this.visitRoom() && !this.bookingSent() && !this.selected() && this.requestOpener?.isConnected) this.requestOpener.focus(); }, {injector:this.injector});
  }
  @HostListener('document:keydown', ['$event'])
  onRequestKey(event: KeyboardEvent): void {
    if (!this.bookingRoom() && !this.visitRoom() && !this.bookingSent()) return;
    if (this.bookingError) return;
    if(this.bookingRoom() && (this.bookingSending || this.checkingStayDates)){if(event.key==='Escape' || event.key==='Tab'){event.preventDefault();event.stopPropagation();}return;}
    if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation();
      if(this.bookingSent())this.closeBookingSent();else if (this.showRulesModal) this.closeRulesModal(); else if (this.bookingRoom()) this.cancelBooking(); else this.cancelVisitRequest();
    }
    if (event.key !== 'Tab') return;
    const card = this.element.nativeElement.querySelector<HTMLElement>(this.bookingSent() ? '.booking-sent-card' : this.showRulesModal ? '.rules-modal' : '.request-card');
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
