import { HttpClient, HttpHeaders } from '@angular/common/http';
import { DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { firstValueFrom, timeout } from 'rxjs';
import { depositMonthsFor } from '../shared/upfront-costs/deposit-rule';
import { photoPreparationError, photoSelectionError, preparePhoto } from '../../services/photo-preparation';
import { roomPhotoUrl } from '../dashboard/shared/room-photos/room-photos.component';
import type { Room } from '../dashboard/rooms/room';

function roomFields(room: Room) {
  const months = depositMonthsFor(room);
  return {
    roomNumber: String(room.room_number ?? ''),
    roomType: room.room_type || 'single',
    description: room.description || '',
    monthlyRate: String(room.room_type === 'transient' ? Number(room.nightly_rate_cents || 0) / 100 : room.monthly_rate),
    depositMonths: months === null ? '' : String(months),
    capacity: String(room.whole_room_capacity ?? room.capacity),
    rentalMode: room.whole_room_capacity ? 'entire_room' : 'per_slot',
    status: room.status || 'available',
    isPublic: room.is_public !== false,
  };
}

export class TeamRoomEdit {
  private readonly http = inject(HttpClient);
  private readonly destroy = inject(DestroyRef);
  private readonly api = 'http://localhost:5000/api';
  readonly savingRoom = signal(false);
  readonly readingRoomPhotos = signal(false);
  readonly confirmingRoomSave = signal(false);
  readonly error = signal('');
  room: Room | null = null;
  editRoomForm = roomFields({ id: 0, room_number: '', monthly_rate: 0, capacity: 1, status: 'available' });
  editReservation = { fee: '0', policy: 'refundable', hours: 24, note: '' };
  editRoomPhotoPreviews: string[] = [];
  removedRoomPhotoUrls: string[] = [];
  private photos: File[] = [];
  private initial = '';
  private transient = false;

  constructor(
    private readonly token: () => string | null,
    readonly openOwnerPhotos: (photos: readonly string[], label: string, kind: 'room' | 'property', index: number, event: Event, previews?: boolean) => void,
  ) {
    this.destroy.onDestroy(() => this.reset());
  }

  start(room: Room): void {
    this.reset();
    this.room = room;
    this.editRoomForm = roomFields(room);
    this.transient = room.room_type === 'transient';
    this.editReservation = {
      fee: String(Number(room.reservation_fee_cents || 0) / 100),
      policy: room.reservation_refund_policy || 'refundable',
      hours: room.reservation_hold_hours || (room.room_type === 'transient' ? 4 : 24),
      note: room.reservation_policy_note || '',
    };
    this.initial = JSON.stringify(this.payload());
  }

  reset(): void {
    this.editRoomPhotoPreviews.forEach(url => URL.revokeObjectURL(url));
    this.editRoomPhotoPreviews = [];
    this.removedRoomPhotoUrls = [];
    this.photos = [];
    this.room = null;
    this.error.set('');
    this.confirmingRoomSave.set(false);
  }

  onEditRoomTypeChange(): void {
    if (!this.room?.id) {
      const type = this.editRoomForm.roomType;
      const mode = type === 'studio' ? 'entire_room' : 'per_slot';
      if (this.editRoomForm.rentalMode !== mode) this.editRoomForm.monthlyRate = '';
      this.editRoomForm.rentalMode = mode;
      if (type === 'single' || type === 'double') this.editRoomForm.capacity = type === 'single' ? '1' : '2';
    }
    const transient = this.editRoomForm.roomType === 'transient';
    if (transient === this.transient) return;
    this.transient = transient;
    this.editRoomForm.monthlyRate = transient ? '' : String(this.room?.monthly_rate ?? '');
    this.editRoomForm.depositMonths = transient ? '0' : String(depositMonthsFor(this.room!) ?? '');
    this.editReservation.fee = '0';
    this.editReservation.hours = transient ? 4 : 24;
  }

  legacyRoomDeposit(): boolean { return !!this.room && depositMonthsFor(this.room) === null; }

  private payload() {
    const form = this.editRoomForm, reservation = this.editReservation;
    return {
      roomNumber: form.roomNumber.trim(),
      roomType: form.roomType,
      description: form.description,
      isPublic: form.isPublic,
      status: form.status,
      capacity: Number(form.capacity),
      monthlyRate: form.roomType === 'transient' ? 0 : Number(form.monthlyRate),
      ...(form.roomType === 'transient' ? { nightlyRate: Number(form.monthlyRate) } : {
        rentalMode: form.rentalMode,
        reservationFee: Number(reservation.fee || 0),
        ...(form.depositMonths === '' ? {} : { depositMonths: Number(form.depositMonths) }),
      }),
      reservationHoldHours: Number(reservation.hours),
      reservationRefundPolicy: reservation.policy,
      reservationPolicyNote: reservation.note,
    };
  }

  get changes(): string[] {
    const changes = [];
    if (JSON.stringify(this.payload()) !== this.initial) changes.push('Room details and settings');
    if (this.removedRoomPhotoUrls.length || this.photos.length) changes.push('Room photos');
    return changes;
  }

  roomPublicationNeedsPhoto(room: Room): boolean {
    return this.editRoomForm.isPublic &&
      (room.is_public === false || this.removedRoomPhotoUrls.length > 0) &&
      !this.editorRoomPhotos(room).length && !this.photos.length;
  }

  validate(): string {
    const form = this.editRoomForm;
    if (!form.roomNumber.trim() || String(form.monthlyRate ?? '').trim() === '' ||
        !Number.isInteger(Number(form.capacity)) || Number(form.capacity) < 1) {
      return 'Enter a room number, price and positive whole-number capacity.';
    }
    if (this.room && this.roomPublicationNeedsPhoto(this.room)) return 'Keep at least one photo for a public room listing.';
    return '';
  }

  editorRoomPhotos(room: Room): { fileUrl: string; displayUrl: string }[] {
    return (room.image_urls ?? []).filter(url => !this.removedRoomPhotoUrls.includes(url)).map(fileUrl => ({
      fileUrl, displayUrl: roomPhotoUrl(fileUrl) ?? '',
    }));
  }

  editRoomViewerPhotos(room: Room): string[] {
    return [...this.editorRoomPhotos(room).map(photo => photo.displayUrl), ...this.editRoomPhotoPreviews];
  }

  async onEditRoomPhotosSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const selected = Array.from(input.files ?? []);
    input.value = '';
    const room = this.room;
    if (!room || !selected.length || this.readingRoomPhotos() || this.savingRoom()) return;
    const error = selected.map(photoSelectionError).find(Boolean);
    if (error || this.editorRoomPhotos(room).length + this.photos.length + selected.length > 5) {
      this.error.set(error || 'Choose up to 5 photos for this room.');
      return;
    }
    this.readingRoomPhotos.set(true);
    this.error.set('');
    try {
      const prepared = await Promise.all(selected.map(file => file.size <= 1024 * 1024 ? file : preparePhoto(file)));
      if (this.room !== room) return;
      this.photos.push(...prepared);
      this.editRoomPhotoPreviews.push(...prepared.map(file => URL.createObjectURL(file)));
    } catch (err) {
      if (this.room === room) this.error.set(photoPreparationError(err));
    } finally {
      this.readingRoomPhotos.set(false);
    }
  }

  removeExistingRoomPhoto(url: string): void { this.removedRoomPhotoUrls.push(url); }

  removeNewRoomPhoto(index: number): void {
    URL.revokeObjectURL(this.editRoomPhotoPreviews[index]);
    this.editRoomPhotoPreviews.splice(index, 1);
    this.photos.splice(index, 1);
  }

  async save(): Promise<void> {
    const room = this.room;
    if (!room) return;
    const request = <T>(method: string, path: string, body: unknown) => firstValueFrom(
      this.http.request<T>(method, this.api + path, {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + this.token() }),
        params: { delegated: '1' }, body,
      }).pipe(timeout(60000), takeUntilDestroyed(this.destroy)),
    );
    const saveDetails = async () => {
      const payload = this.payload();
      const signature = JSON.stringify(payload);
      if (signature !== this.initial) {
        const saved = await request<Room>('PUT', '/rooms/' + room.id, payload);
        Object.assign(room, saved);
        this.initial = signature;
      }
    };
    const removePhoto = async () => {
      const fileUrl = this.removedRoomPhotoUrls[0];
      await request('DELETE', '/images/room/' + room.id, { fileUrl });
      room.image_urls = (room.image_urls ?? []).filter(url => url !== fileUrl);
      this.removedRoomPhotoUrls.shift();
    };
    if (!room.id) {
      const draft = { ...this.payload(), boardingHouseId: room.boarding_house_id, isPublic: false };
      const created = await request<Room>('POST', '/rooms', draft);
      // Keep the ID if an upload fails so a retry updates the same hidden listing.
      Object.assign(room, created);
      this.initial = JSON.stringify({ ...this.payload(), isPublic: false });
    }
    const publishing = room.is_public === false && this.editRoomForm.isPublic;
    if (!publishing) await saveDetails();
    while (this.photos.length) {
      if ((room.image_urls?.length ?? 0) >= 5 && this.removedRoomPhotoUrls.length) await removePhoto();
      const photo = new FormData();
      photo.append('imageType', 'room');
      photo.append('roomId', String(room.id));
      photo.append('image', this.photos[0]);
      const image = await request<{ file_url: string }>('POST', '/images', photo);
      room.image_urls = [...(room.image_urls ?? []), image.file_url];
      this.removeNewRoomPhoto(0);
    }
    while (this.removedRoomPhotoUrls.length) await removePhoto();
    if (publishing) await saveDetails();
  }
}
