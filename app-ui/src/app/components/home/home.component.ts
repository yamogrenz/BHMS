import { CommonModule, CurrencyPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import { ResponsiveFiltersComponent } from '../dashboard/shared/responsive-filters/responsive-filters.component';
import { RoomCapacityComponent } from '../dashboard/rooms/room-capacity/room-capacity.component';

interface Property {
  id: number;
  name: string;
  description?: string;
  address_line: string;
  barangay: string;
  municipality: string;
  province: string;
  lowest_monthly_rate?: number;
}
interface Room {
  id: number;
  boarding_house_id: number;
  room_number: string;
  room_type: string;
  monthly_rate: number;
  capacity: number;
  available_slots?: number;
  leased_occupants?: number;
  is_furnished: boolean;
  status: string;
  description?: string;
  boarding_house_name?: string;
  image_urls?: string[];
}

@Component({
  selector: 'app-home',
  standalone: true,
  imports: [CommonModule, CurrencyPipe, FormsModule, ResponsiveFiltersComponent, RoomCapacityComponent],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
  styles: [
    `
      .nav-anchor {
        border: 0;
        background: transparent;
        color: #68757b;
        font: inherit;
        font-size: 0.82rem;
        cursor: pointer;
        padding: 0.65rem 0.2rem;
        position: relative;
        transition: color 0.2s ease;
      }
      .nav-anchor::after {
        content: '';
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0.28rem;
        height: 2px;
        border-radius: 2px;
        background: #168078;
        transform: scaleX(0);
        transform-origin: center;
        transition: transform 0.2s ease;
      }
      .nav-anchor:hover,
      .nav-anchor:focus-visible {
        color: #176b65;
      }
      .nav-anchor:hover::after,
      .nav-anchor:focus-visible::after {
        transform: scaleX(1);
      }
      .section {
        scroll-margin-top: 90px;
      }
      .section-focus {
        animation: section-slide 0.65s ease both;
      }
      .home-page #properties { display: none; }
      @keyframes section-slide {
        from {
          opacity: 0.35;
          transform: translateX(22px);
        }
        to {
          opacity: 1;
          transform: translateX(0);
        }
      }
      .room-filters { display:flex; gap:.6rem; margin:0 0 1rem; }
      .room-filters select { width:auto; min-width:150px; padding:.55rem .7rem; border:1px solid #dce8e4; border-radius:8px; background:#fff; color:#176b65; }
      @media(max-width:600px){ .room-filters{flex-direction:column}.room-filters select{width:100%} }
    `,
  ],
})
export class HomeComponent {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly session = inject(AuthSessionService);
  private readonly api = 'http://localhost:5000/api';
  properties: Property[] = [];
  rooms: Room[] = [];
  loading = true;
  errorMessage = '';
  selectedProperty: Property | null = null;
  selectedRoom: Room | null = null;
  roomPhotoIndex = 0;
  readonly bookingPrompt = signal(false);
  area = 'all';
  category = 'all';
  filteredRooms(): Room[] {
    return this.rooms.filter((room) => room.status === 'available' && (this.category === 'all' || room.room_type === this.category) && (this.area === 'all' || this.properties.find((p) => p.id === room.boarding_house_id)?.barangay === this.area));
  }
  propertyLocation(room: Room): string {
    const property = this.properties.find((item) => item.id === room.boarding_house_id);
    if (!property) return 'Kalibo, Aklan';
    return [property.barangay, property.municipality, property.province].filter(Boolean).join(', ');
  }
  roomImageSrc(room: Room): string | null {
    const image = room.image_urls?.[0];
    return image ? (image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`) : null;
  }
  openRoomDetails(room: Room): void { this.selectedRoom = room; this.roomPhotoIndex = 0; }
  closeRoomDetails(): void { this.selectedRoom = null; this.roomPhotoIndex = 0; }
  roomPhotos(room: Room): string[] { return (room.image_urls ?? []).map((image) => image.startsWith('http') || image.startsWith('data:') ? image : `http://localhost:5000${image}`); }
  previousRoomPhoto(): void { const room = this.selectedRoom; const photos = room ? this.roomPhotos(room) : []; if (photos.length) this.roomPhotoIndex = (this.roomPhotoIndex - 1 + photos.length) % photos.length; }
  nextRoomPhoto(): void { const room = this.selectedRoom; const photos = room ? this.roomPhotos(room) : []; if (photos.length) this.roomPhotoIndex = (this.roomPhotoIndex + 1) % photos.length; }

  constructor() {
    try {
      this.properties = JSON.parse(localStorage.getItem('bhms_properties_cache') ?? '[]');
      this.rooms = JSON.parse(localStorage.getItem('bhms_rooms_cache') ?? '[]');
    } catch {
      /* ignore invalid cache */
    }
    this.loading = false;
    this.http.get<Property[]>(`${this.api}/boarding-houses`).subscribe({
      next: (data) => {
        this.properties = data;
        localStorage.setItem('bhms_properties_cache', JSON.stringify(data));
      },
      error: () => {
        if (!this.properties.length) this.errorMessage = 'Could not load available properties.';
      },
    });
    this.http.get<Room[]>(`${this.api}/rooms`).subscribe({
      next: (data) => {
        this.rooms = data;
        if (this.selectedRoom) {
          this.selectedRoom = data.find(room => room.id === this.selectedRoom!.id) ?? null;
          this.roomPhotoIndex = Math.min(this.roomPhotoIndex, Math.max(this.selectedRoom ? this.roomPhotos(this.selectedRoom).length - 1 : 0, 0));
        }
        localStorage.setItem('bhms_rooms_cache', JSON.stringify(data));
      },
      error: () => {
        if (!this.rooms.length) this.errorMessage = 'Could not load available rooms.';
      },
    });
  }
  roomsFor(propertyId: number): Room[] {
    return this.rooms.filter(
      (room) => room.boarding_house_id === propertyId && room.status === 'available',
    );
  }
  showProperty(property: Property): void {
    this.selectedProperty = this.selectedProperty?.id === property.id ? null : property;
  }
  scrollTo(sectionId: string): void {
    const section = document.getElementById(sectionId);
    if (!section) return;
    section.scrollIntoView({ behavior: 'smooth', block: 'start' });
    section.classList.remove('section-focus');
    requestAnimationFrame(() => section.classList.add('section-focus'));
    window.setTimeout(() => section.classList.remove('section-focus'), 700);
  }

  openLogin(): void {
    this.router.navigateByUrl('/auth/login');
  }

  openSignup(): void {
    this.router.navigateByUrl('/auth/signup');
  }

  requestBooking(): void {
    if (this.session.isAuthenticated() && this.session.user()?.role === 'tenant') {
      this.router.navigateByUrl('/browse');
      return;
    }
    this.bookingPrompt.set(true);
  }

  closeBookingPrompt(): void {
    this.bookingPrompt.set(false);
  }
}
