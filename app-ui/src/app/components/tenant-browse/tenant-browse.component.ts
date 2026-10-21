import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, Input, OnDestroy, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { MessagingService } from '../../services/messaging.service';
import { ResponsiveFiltersComponent } from '../dashboard/responsive-filters.component';
import { RoomCapacityComponent } from '../dashboard/room-capacity.component';
interface Room {
  id: number;
  owner_id?: number;
  room_number: string;
  room_type: string;
  monthly_rate: number;
  capacity: number;
  status: string;
  boarding_house_name?: string;
  gender_restriction?: string;
  amenities?: string[];
  available_slots?: number;
  leased_occupants?: number;
  description?: string;
  image_urls?: string[];
  property_rules?: string;
}
@Component({
  selector: 'app-tenant-browse',
  standalone: true,
  imports: [CommonModule, FormsModule, ResponsiveFiltersComponent, RoomCapacityComponent],
  templateUrl: './tenant-browse.component.html',
  styleUrl: './tenant-browse.component.css',
  styles: [`
    .booking-request-card{width:min(960px,100%);padding:clamp(1.35rem,3vw,2.4rem);border-radius:18px}.booking-request-card .eyebrow{margin:0;color:#54716f}.booking-request-card h2{padding-right:2rem;font-size:clamp(1.35rem,3vw,2rem);letter-spacing:-.035em}.booking-request-card>p{max-width:600px;margin:0 0 .3rem}.booking-request-card form{margin-top:.4rem}.booking-form-grid{grid-template-columns:minmax(0,1.05fr) minmax(0,.95fr);gap:2.4rem;padding:1.35rem 0}.booking-form-grid section{gap:.7rem}.booking-form-grid h3{padding-bottom:.65rem;border-bottom:1px solid #e1e9e7;color:#52706d}.booking-request-card label{gap:.45rem;margin:0;font-size:.85rem}.booking-request-card input,.booking-request-card select,.booking-request-card textarea{min-height:48px;border-color:#c9d8d5;border-radius:10px}.booking-request-card input[type=number]{padding-right:.35rem}.booking-request-card textarea{min-height:132px}.field-help{margin-top:-.2rem;color:#718285;font-size:.72rem;font-weight:600}.capacity-warning{margin-top:-.2rem;color:#a4483f;font-size:.72rem;font-weight:800}.open-ended-note{margin:.1rem 0!important;padding:.75rem .85rem;border-radius:9px;background:#eef7f5;color:#226860;font-size:.8rem!important}.tenant-rules{min-height:100%}.purpose-field{margin:.4rem 0 1.5rem}.purpose-field strong{font-size:.85rem}.purpose-field button{padding:.55rem .8rem;transition:background .15s ease,color .15s ease}.purpose-field button:hover{background:#d4e9e5}.purpose-field button.active:hover{background:#0d5e58}.rules-confirmation{display:grid;gap:.7rem;padding:.85rem;border-radius:10px;background:#f2f8f6}.rules-confirmation div{display:grid;gap:.2rem}.rules-confirmation small{color:#5c7374;font-size:.76rem}.rules-disclosure{display:flex;align-items:center;justify-content:space-between;width:100%;border:1px solid #a8d7ce;border-radius:8px;padding:.6rem .7rem;background:#fff;color:#176b65;font:inherit;font-size:.78rem;font-weight:800;cursor:pointer}.rules-disclosure span{font-size:1.1rem}.rules-modal-overlay{position:fixed;inset:0;z-index:50;display:grid;place-items:center;padding:1rem;background:#102f37b8}.rules-modal{position:relative;width:min(620px,100%);max-height:80vh;overflow:auto;padding:1.8rem;border-radius:15px;background:#fff;box-shadow:0 25px 80px #0005}.rules-modal h2{margin:.35rem 2rem .8rem 0}.rules-modal-content{max-height:42vh;overflow:auto;padding:1rem;border-radius:10px;background:#f3f8f6;color:#29454a;white-space:pre-line;line-height:1.55}.rules-modal-actions{display:flex;align-items:center;justify-content:space-between;gap:1rem;margin-top:1rem}.rules-modal-actions button{padding:.7rem 1rem}.terms-checkbox{display:flex!important;align-items:center;gap:.85rem!important;color:#1c2f34!important;font-size:.93rem!important;font-weight:500!important;cursor:pointer}.terms-checkbox input{width:32px!important;height:32px!important;min-height:0!important;margin:0;accent-color:#176f67;cursor:pointer}.terms-checkbox em{color:#177e88;font-style:normal}.terms-link{padding:0!important;border:0!important;background:none!important;color:#177e88!important;font:inherit!important;font-weight:inherit!important;text-decoration:none;cursor:pointer}.terms-link:hover{text-decoration:underline}.booking-request-card .booking-actions{justify-content:flex-end;gap:.7rem;margin-top:0;padding-top:1.1rem;border-top:1px solid #e1e9e7}.booking-request-card .booking-actions button{min-width:146px;padding:.78rem 1rem}@media(max-width:700px){.booking-request-card{padding:1.4rem}.booking-form-grid{grid-template-columns:1fr;gap:1rem;padding:1rem 0}.booking-form-grid section+section{padding:1.25rem 0 0;border-top:1px solid #dbe5e3;border-left:0}.rules-modal-actions{align-items:stretch;flex-direction:column}.rules-modal-actions button{width:100%}}
  `],
})
export class TenantBrowseComponent implements OnDestroy {
  private readonly router = inject(Router);
  private readonly messaging = inject(MessagingService);
  private http = inject(HttpClient);
  private api = 'http://localhost:5000/api';
  @Input({ required: true }) token = '';
  rooms = signal<Room[]>([]);
  saved = signal<number[]>(JSON.parse(localStorage.getItem('bhms_saved_rooms') || '[]'));
  selected = signal<Room | null>(null);
  photoIndex = signal(0);
  query = '';
  maxPrice = '';
  restriction = 'all';
  notice = signal('');
  bookingRoom = signal<Room | null>(null);
  visitRoom = signal<Room | null>(null);
  preferredVisitDate = '';
  preferredVisitTime = '';
  visitMessage = '';
  moveInDate = '';
  lengthOfStayMonths = '';
  leaseDurationType: 'fixed' | 'open_ended' = 'fixed';
  numberOfOccupants = '1';
  primaryPurpose = 'student';
  bookingNotes = '';
  houseRulesAccepted = false;
  showRulesModal = false;
  private refreshTimer?: ReturnType<typeof setInterval>;
  private hasRoomSnapshot = false;
  private roomSnapshot = new Set<number>();
  constructor() {
    this.load();
    this.refreshTimer = setInterval(() => {
      if (document.visibilityState === 'visible') this.load();
    }, 5_000);
  }
  ngOnDestroy(): void {
    if (this.refreshTimer) clearInterval(this.refreshTimer);
  }
  load() {
    this.http
      .get<Room[]>(this.api + '/rooms')
      .subscribe({
        next: (r) => {
          const availableRooms = r.filter((x) => x.status === 'available');
          const nextSnapshot = new Set(availableRooms.map((room) => room.id));
          if (this.hasRoomSnapshot) {
            const newRoomCount = availableRooms.filter((room) => !this.roomSnapshot.has(room.id)).length;
            if (newRoomCount) {
              this.notice.set(newRoomCount === 1 ? 'A new room is now available.' : `${newRoomCount} new rooms are now available.`);
            }
          }
          this.hasRoomSnapshot = true;
          this.roomSnapshot = nextSnapshot;
          this.rooms.set(availableRooms);
          const selected = this.selected();
          if (selected) {
            const updated = availableRooms.find((room) => room.id === selected.id);
            if (updated) {
              this.selected.set(updated);
              this.photoIndex.set(Math.min(this.photoIndex(), Math.max(this.photos(updated).length - 1, 0)));
            } else this.closeRoom();
          }
        },
        error: () => this.notice.set('Could not load rooms.'),
      });
  }
  filtered() {
    return this.rooms().filter(
      (r) =>
        (!this.query ||
          `${r.room_type} ${r.boarding_house_name || ''}`
            .toLowerCase()
            .includes(this.query.toLowerCase())) &&
        (!this.maxPrice || r.monthly_rate <= +this.maxPrice) &&
        (this.restriction === 'all' || (r.gender_restriction || 'mixed') === this.restriction),
    );
  }
  toggle(r: Room) {
    const n = this.saved().includes(r.id)
      ? this.saved().filter((x) => x !== r.id)
      : [...this.saved(), r.id];
    this.saved.set(n);
    localStorage.setItem('bhms_saved_rooms', JSON.stringify(n));
  }
  book(r: Room) {
    this.bookingRoom.set(r);
    this.moveInDate = '';
    this.lengthOfStayMonths = '';
    this.leaseDurationType = 'fixed';
    this.numberOfOccupants = '1';
    this.primaryPurpose = 'student';
    this.bookingNotes = '';
    this.houseRulesAccepted = false;
  }
  cancelBooking(): void { this.bookingRoom.set(null); this.moveInDate = ''; this.lengthOfStayMonths = ''; this.leaseDurationType = 'fixed'; this.numberOfOccupants = '1'; this.primaryPurpose = 'student'; this.bookingNotes = ''; this.houseRulesAccepted = false; this.showRulesModal = false; }
  submitBooking(): void {
    const room = this.bookingRoom();
    if (!room || !this.moveInDate || (this.leaseDurationType === 'fixed' && !this.lengthOfStayMonths)) { this.notice.set('Choose your move-in date and length of stay first.'); return; }
    const occupants = Number(this.numberOfOccupants);
    if (!Number.isInteger(occupants) || occupants < 1 || occupants > room.capacity) { this.notice.set(`Enter a whole number from 1 to ${room.capacity} for occupants.`); return; }
    if (!this.houseRulesAccepted) { this.notice.set('Please agree to the property rules before booking.'); return; }
    this.http
      .post(
        this.api + '/bookings',
        { roomId: room.id, moveInDate: this.moveInDate, numberOfOccupants: occupants, lengthOfStayMonths: this.leaseDurationType === 'fixed' ? +this.lengthOfStayMonths : null, isOpenEnded: this.leaseDurationType === 'open_ended', primaryPurpose: this.primaryPurpose, notes: this.bookingNotes, houseRulesAccepted: this.houseRulesAccepted },
        { headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token }) },
      )
      .subscribe({
        next: () => { this.notice.set('Booking request sent. The owner will review it shortly.'); this.cancelBooking(); },
        error: (e) => this.notice.set(e.error?.message || 'Could not book room.'),
      });
  }
  requestVisit(r: Room): void {
    this.visitRoom.set(r);
    this.preferredVisitDate = '';
    this.preferredVisitTime = '';
    this.visitMessage = '';
  }
  messageOwner(room: Room): void {
    if (!room.owner_id) { this.notice.set('Could not find the owner. Refresh the rooms and try again.'); return; }
    this.messaging.startConversation(Number(room.owner_id)).subscribe({
      next: (id) => this.router.navigate(['/dashboard'], { queryParams: { tab: 'messages', conversation: id } }),
      error: (error) => this.notice.set(error.error?.message ?? 'Could not start a conversation.'),
    });
  }
  cancelVisitRequest(): void {
    this.visitRoom.set(null);
    this.preferredVisitDate = '';
    this.preferredVisitTime = '';
    this.visitMessage = '';
  }
  submitVisitRequest(): void {
    const room = this.visitRoom();
    if (!room || !this.preferredVisitDate || !this.preferredVisitTime) {
      this.notice.set('Choose your preferred visit date and time first.');
      return;
    }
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
  limitOccupants(value: string, room: Room): void {
    const occupants = Number(value);
    this.numberOfOccupants = !Number.isFinite(occupants) || occupants < 1
      ? value
      : String(Math.min(Math.floor(occupants), room.capacity));
  }
  isAtOrOverCapacity(room: Room): boolean { return Number(this.numberOfOccupants) >= room.capacity; }
  openRulesModal(): void { this.showRulesModal = true; }
  closeRulesModal(): void { this.showRulesModal = false; }
  agreeToHouseRules(): void { this.houseRulesAccepted = true; this.showRulesModal = false; }
  imageSrc(r: Room): string | null {
    const image = r.image_urls?.[0];
    return image ? (image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`) : null;
  }
  openRoom(r: Room): void { this.photoIndex.set(0); this.selected.set(r); }
  closeRoom(): void { this.selected.set(null); this.photoIndex.set(0); }
  photos(r: Room): string[] { return (r.image_urls ?? []).map((image) => image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`); }
  previousPhoto(r: Room): void { const photos = this.photos(r); if (photos.length) this.photoIndex.update((index) => (index - 1 + photos.length) % photos.length); }
  nextPhoto(r: Room): void { const photos = this.photos(r); if (photos.length) this.photoIndex.update((index) => (index + 1) % photos.length); }
  other() {
    const r = this.selected();
    return r
      ? this.rooms().filter((x) => x.boarding_house_name === r.boarding_house_name && x.id !== r.id)
      : [];
  }
}
