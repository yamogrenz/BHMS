import { ListingReviewsComponent } from '../reviews/listing-reviews.component';
import {RoomPricePipe} from '../../services/room-price.pipe';
import { UpfrontCostsComponent } from "../shared/upfront-costs/upfront-costs.component";
import { CommonModule } from '@angular/common';
import { Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { RoomCapacityComponent } from '../dashboard/rooms/room-capacity/room-capacity.component';
import { RoomPhotosComponent } from '../dashboard/shared/room-photos/room-photos.component';
import { roomCapacityState } from '../../services/room-capacity';
import { BrowseRoom, browseRoomLocation } from './browse-room';

@Component({
  selector:'app-browse-room-details',
  imports:[ListingReviewsComponent,RoomPricePipe,UpfrontCostsComponent,CommonModule,RoomCapacityComponent,RoomPhotosComponent],
  templateUrl:'./browse-room-details.component.html',
  styleUrl:'./browse-room-details.component.css',
})
export class BrowseRoomDetailsComponent {
  readonly room = input.required<BrowseRoom>();
  readonly canSave = input(false);
  readonly saved = input(false);
  readonly saveReady = input(false);
  readonly saveBusy = input(false);
  readonly saveRequested = output<BrowseRoom>();
  readonly waitlisted = input(false);
  readonly waitlistBusy = input(false);
  readonly waitlistReady = input(false);
  readonly waitlistRequested = output<BrowseRoom>();
  readonly closed = output<void>();
  readonly bookRequested = output<BrowseRoom>();
  readonly visitRequested = output<BrowseRoom>();
  readonly messageRequested = output<BrowseRoom>();
  readonly expanded = signal(false);
  readonly name = computed(() => /^room\b/i.test(this.room().room_number.trim()) ? this.room().room_number.trim() : `Room ${this.room().room_number}`);
  readonly full = computed(() => roomCapacityState(this.room()).available === 0);
  readonly location = computed(() => browseRoomLocation(this.room()));
  readonly longDescription = computed(() => (this.room().description?.length || 0) > 140 || (this.room().description?.split('\n').length || 0) > 3);
  private readonly dialog = viewChild<ElementRef<HTMLElement>>('dialog');
  constructor() {
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    inject(DestroyRef).onDestroy(() => { document.body.style.overflow = overflow; });
    afterNextRender(() => this.dialog()?.nativeElement.querySelector<HTMLButtonElement>('.modal-close')?.focus());
  }
  onKey(event: KeyboardEvent): void {
    if(event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); this.closed.emit(); }
    if(event.key !== 'Tab') return;
    const buttons = [...(this.dialog()?.nativeElement.querySelectorAll<HTMLElement>('button,summary') || [])].filter(control => !control.hasAttribute('disabled'));
    const first = buttons[0], last = buttons.at(-1);
    if(event.shiftKey && document.activeElement === first && last) { event.preventDefault(); last.focus(); }
    else if(!event.shiftKey && document.activeElement === last && first) { event.preventDefault(); first.focus(); }
  }
}
