import { CurrencyPipe, TitleCasePipe } from '@angular/common';
import { Component, ViewEncapsulation, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { DashboardComponent } from '../../dashboard.component';
import type { Room } from '../room';

export type RoomEditFields = Pick<DashboardComponent,
  'savingRoom' | 'readingRoomPhotos' | 'confirmingRoomSave' | 'editRoomForm' | 'onEditRoomTypeChange' | 'legacyRoomDeposit' | 'editReservation' | 'editorRoomPhotos' | 'editRoomPhotoPreviews' | 'roomPublicationNeedsPhoto' | 'onEditRoomPhotosSelected' | 'openOwnerPhotos' | 'editRoomViewerPhotos' | 'removeExistingRoomPhoto' | 'removeNewRoomPhoto' | 'removedRoomPhotoUrls'
>;

@Component({
  selector: 'app-room-edit-fields',
  imports: [CurrencyPipe, TitleCasePipe, FormsModule],
  templateUrl: './room-edit-fields.component.html',
  encapsulation: ViewEncapsulation.None,
  styleUrls: ['../styles/owner-room-editor.css', '../styles/edit-room-layout.css'],
  styles: ['app-room-edit-fields { display: block; min-width: 0; }'],
})
export class RoomEditFieldsComponent {
  readonly editor = input.required<RoomEditFields>();
  readonly room = input.required<Room>();
}
