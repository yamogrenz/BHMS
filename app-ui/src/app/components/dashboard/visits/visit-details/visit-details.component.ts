import { ManagerActivityComponent } from '../../../shared/manager-activity.component';
import {visitIsArchived,visitCanArchive} from '../visit-archive';
import { ProfileAvatarComponent } from '../../../shared/profile-avatar/profile-avatar.component';
import { CommonModule } from '@angular/common';
import { Component, ElementRef, afterNextRender, computed, effect, input, output, signal, viewChild } from '@angular/core';
import type { VisitRequest } from '../visit-request';
import { ownerCanDeleteVisit } from '../visit-deletion';
import { VisitRequestEditorComponent } from '../visit-request-editor/visit-request-editor.component';
import { VisitScheduleComponent } from '../visit-schedule.component';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';

@Component({
  selector: 'app-visit-details', imports: [ManagerActivityComponent, VisitScheduleComponent, ProfileAvatarComponent,CommonModule, VisitRequestEditorComponent, RoomPhotosComponent],
  templateUrl: './visit-details.component.html', styleUrls: ['./visit-details.component.css','./tenant-visit-details-refresh.css','./owner-visit-refresh.css','../../shared/detail-header-actions.css'],
})
export class VisitDetailsComponent {
  readonly visit = input.required<VisitRequest>();
  readonly token = input('');
  readonly owner = input(false);
  readonly busy = input(false);
  readonly inactive = input(false);
  readonly closed = output<void>();
  readonly messageRequested = output<number>();
  readonly statusRequested = output<'approved' | 'declined'>();
  readonly cancelRequested = output<void>();
  readonly visitIsArchived=visitIsArchived;
  readonly visitCanArchive=visitCanArchive;
  readonly archiveRequested=output<boolean>();
  readonly deleteRequested = output<void>();
  readonly changed = output<void>();
  readonly editing = signal(false);
  private readonly savedVisit = signal<VisitRequest | null>(null);
  readonly currentVisit = computed(() => {
    const visit = this.visit(), saved = this.savedVisit();
    return saved?.id === visit.id ? {...visit, preferred_visit_date:saved.preferred_visit_date, preferred_visit_time:saved.preferred_visit_time, message:saved.message} : visit;
  });
  readonly visitSchedule = viewChild(VisitScheduleComponent);
  private readonly closeControl = viewChild<ElementRef<HTMLButtonElement>>('closeControl');
  constructor() {
    afterNextRender(() => this.closeControl()?.nativeElement.focus());
    effect(() => {
      const visit = this.visit(), saved = this.savedVisit();
      if (saved && (saved.id !== visit.id || saved.preferred_visit_date === visit.preferred_visit_date && saved.preferred_visit_time === visit.preferred_visit_time && saved.message === visit.message)) this.savedVisit.set(null);
    });
  }
  onEdited(visit: VisitRequest): void { this.savedVisit.set(visit); this.editing.set(false); this.changed.emit(); }
  canDelete(): boolean { return ownerCanDeleteVisit(this.currentVisit()); }
  roomName(): string {
    const number = this.visit().room_number;
    return /^(room|bedspace)\b/i.test(number) ? number : `Room ${number}`;
  }
}
