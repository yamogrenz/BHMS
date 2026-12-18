import { Component, DestroyRef, inject, input, signal } from '@angular/core';
import { DatePipe, TitleCasePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MessagingService } from '../../../services/messaging.service';
import type { MessageRecord } from './owner-message';

@Component({
  selector: 'app-message-record',
  imports: [DatePipe, TitleCasePipe],
  template: `
    @let item = record();
    @if (preview()) {
      <button type="button" class="link" (click)="open(details)">
        <span>{{titles[item.kind]}} · {{roomLabel(item.room)}}</span>
        <small>{{item.reference || item.property}} · View record ↗</small>
      </button>
      <dialog #details [attr.aria-label]="titles[item.kind]" (close)="current.set(null)">
        <header><strong>Current record</strong><button type="button" aria-label="Close record" (click)="details.close()">×</button></header>
        @if (current(); as live) {
          <app-message-record [record]="live" />
        } @else { <p role="status">{{notice()}}</p> }
      </dialog>
    } @else {
      <div class="summary">
        <header><strong>{{titles[item.kind]}}</strong><span>{{item.status | titlecase}}</span></header>
        <div>{{item.property}} · {{roomLabel(item.room)}}{{item.roomType ? ' · ' + (item.roomType | titlecase) : ''}}</div>
        @if (item.reference) { <div>Reference · {{item.reference}}</div> }
        @switch (item.kind) {
          @case ('visit') {
            <div>{{item.confirmed ? 'Confirmed' : 'Preferred'}} · {{item.date ? (item.date | date:'MMM d, y':'+0800') : 'No date yet'}}{{item.time ? ' · ' + timeLabel(item.time) + ' PHT' : ''}}</div>
          }
          @case ('booking') {
            <div>Move-in · {{item.date | date:'MMM d, y':'+0800'}}</div>
            @if(item.endDate){ <div>Move-out · {{item.endDate | date:'MMM d, y':'+0800'}}</div> }
          }
          @case ('lease') {
            <div>Lease term · {{item.date | date:'MMM d, y':'+0800'}} – {{item.endDate ? (item.endDate | date:'MMM d, y':'+0800') : 'Open-ended'}}</div>
          }
        }
      </div>
    }
  `,
  styles: [`
    :host {display:block;min-width:0;max-width:100%;text-align:left;font:400 14px/1.45 system-ui;color:#183d41;overflow-wrap:anywhere}
    .summary,.link {display:grid;gap:4px;background:#f0f8f6;color:#183d41;border:1px solid #c9e2dc;border-radius:12px;padding:12px;box-sizing:border-box}
    .summary {margin:12px 0}
    .link {width:100%;margin:4px 0;text-align:left;cursor:pointer;font:inherit;font-weight:650;white-space:normal}
    .link:hover,.link:focus-visible {border-color:#127369;background:#e0f4ee}
    small {font-size:12px;color:#11695f;font-weight:500}
    header {display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
    header span {font-size:12px;font-weight:600;color:#185951}
    header button {border:1px solid #cededa;border-radius:10px;background:white;color:#173e40;width:42px;height:42px;font-size:21px;cursor:pointer}
    dialog {border:none;border-radius:16px;padding:18px;color:inherit;width:min(420px,calc(100% - 32px));box-sizing:border-box;max-height:90dvh}
    dialog::backdrop {background:#12353988}
  `],
})
export class MessageRecordComponent {
  readonly record = input.required<MessageRecord>();
  readonly preview = input(false);
  readonly current = signal<MessageRecord|null>(null);
  readonly notice = signal('');
  readonly titles = { visit:'Visit request', booking:'Booking request', lease:'Lease' };
  private readonly service = inject(MessagingService);
  private readonly destroyRef = inject(DestroyRef);
  roomLabel(value:string) { return /^(room|bedspace)\b/i.test(value) ? value : 'Room ' + value; }
  timeLabel(value:string) {
    const [hour,minutes] = value.split(':');
    return (Number(hour)%12 || 12) + ':' + minutes + (Number(hour)<12 ? ' AM' : ' PM');
  }
  open(dialog: HTMLDialogElement) {
    this.current.set(null);
    this.notice.set('Loading record…');
    dialog.showModal();
    this.service.messageRecord(this.record()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: record => this.current.set(record),
      error: () => this.notice.set('This record is unavailable or your access has changed.'),
    });
  }
}
