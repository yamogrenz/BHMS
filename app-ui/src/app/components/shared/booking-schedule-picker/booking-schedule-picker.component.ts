import { CommonModule } from '@angular/common';
import { Component, ChangeDetectorRef, DestroyRef, ElementRef, EventEmitter, Injector, Output, ViewChild, afterNextRender, inject, input } from '@angular/core';

export type ScheduleChoice = { kind: 'date' | 'time'; value: string };
const pad = (value: number) => String(value).padStart(2, '0');
@Component({
  selector: 'app-booking-schedule-picker',
  imports: [CommonModule],
  templateUrl: './booking-schedule-picker.component.html',
  styleUrl: './booking-schedule-picker.component.css',
})
export class BookingSchedulePickerComponent {
  readonly label = input('move-in');
  @Output() readonly picked = new EventEmitter<ScheduleChoice>();
  @ViewChild('popup', {static: true}) private popup!: ElementRef<HTMLDialogElement>;
  private readonly injector = inject(Injector);
  private readonly changes = inject(ChangeDetectorRef);
  private trigger?: HTMLElement;
  kind: 'date' | 'time' = 'date';
  draftDate = '';
  year = 2026;
  month = 0;
  hour = 12;
  minute = 0;
  period: 'AM' | 'PM' = 'AM';
  readonly weekdays = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
  readonly hours = Array.from({length: 12}, (_, i) => i + 1);
  readonly minutes = Array.from({length: 60}, (_, i) => i);
  readonly periods = ['AM', 'PM'] as const;
  readonly pad = pad;
  constructor() { inject(DestroyRef).onDestroy(() => this.popup?.nativeElement.close?.()); }
  private today(): string {
    const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Manila', year:'numeric', month:'2-digit', day:'2-digit'}).formatToParts(new Date());
    return ['year','month','day'].map(type => parts.find(part => part.type === type)!.value).join('-');
  }
  private validDate(value: string): boolean {
    const time = Date.parse(value + 'T00:00:00Z');
    return /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(time) && new Date(time).toISOString().slice(0,10) === value;
  }
  open(kind: 'date' | 'time', value: string, event: Event): void {
    event.preventDefault();
    this.trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : undefined;
    this.kind = kind;
    this.draftDate = this.validDate(value) ? value : this.today();
    this.year = Number(this.draftDate.slice(0,4)); this.month = Number(this.draftDate.slice(5,7)) - 1;
    const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : '12:00';
    const hours = Number(time.slice(0,2)); this.hour = hours % 12 || 12;
    this.minute = Number(time.slice(3,5)); this.period = hours >= 12 ? 'PM' : 'AM';
    this.changes.markForCheck();
    if (!this.popup.nativeElement.open) this.popup.nativeElement.showModal();
    afterNextRender(() => {
      const dialog = this.popup.nativeElement;
      if (!dialog.open) return;
      dialog.querySelectorAll<HTMLElement>('.schedule-time-list [aria-selected="true"]').forEach(item => item.scrollIntoView({block:'center'}));
      dialog.querySelector<HTMLElement>(this.kind === 'date' ? '.schedule-day[aria-pressed="true"],.schedule-day' : '.schedule-hour[aria-selected="true"]')?.focus({preventScroll:true});
    }, {injector:this.injector});
  }
  get monthLabel(): string { return new Intl.DateTimeFormat('en', {month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(Date.UTC(this.year,this.month,1))); }
  get days(): (string | null)[] {
    const start = new Date(Date.UTC(this.year,this.month,1)).getUTCDay();
    const length = new Date(Date.UTC(this.year,this.month+1,0)).getUTCDate();
    return Array.from({length:42}, (_,i) => i >= start && i < start+length ? this.year+'-'+pad(this.month+1)+'-'+pad(i-start+1) : null);
  }
  dateLabel(value: string): string { return new Intl.DateTimeFormat('en', {dateStyle:'full',timeZone:'UTC'}).format(new Date(value+'T00:00:00Z')); }
  changeMonth(delta: number): void { const date=new Date(Date.UTC(this.year,this.month+delta,1));this.year=date.getUTCFullYear();this.month=date.getUTCMonth(); }
  selectToday(): void {this.draftDate=this.today();this.year=Number(this.draftDate.slice(0,4));this.month=Number(this.draftDate.slice(5,7))-1;}
  get timeValue(): string {return pad(this.hour % 12 + (this.period === 'PM' ? 12 : 0))+':'+pad(this.minute);}
  confirm(): void {this.picked.emit({kind:this.kind,value:this.kind==='date'?this.draftDate:this.timeValue});this.close();}
  close(): void {this.popup.nativeElement.close();if(this.trigger?.isConnected)this.trigger.focus({preventScroll:true});}
  backdrop(event: MouseEvent): void {
    // Popup cards are dismissed through their explicit controls.
    event.stopPropagation();
  }
  onKey(event: KeyboardEvent): void {event.stopPropagation();if(event.key==='Escape'){event.preventDefault();this.close();}}
  onDateKey(event: KeyboardEvent): void {
    const offset:Record<string,number>={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7};
    if(!(event.key in offset))return;event.preventDefault();
    const target=event.target as HTMLElement,value=target.dataset['date'];if(!value)return;
    const date=new Date(Date.parse(value+'T00:00:00Z')+offset[event.key]*86400000);this.draftDate=date.toISOString().slice(0,10);this.year=date.getUTCFullYear();this.month=date.getUTCMonth();
    afterNextRender(()=>this.popup.nativeElement.querySelector<HTMLElement>('[data-date="'+this.draftDate+'"]')?.focus(),{injector:this.injector});
  }
  onTimeKey(event: KeyboardEvent, field: 'hour' | 'minute' | 'period'): void {
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;event.preventDefault();
    const list=field==='hour'?this.hours:field==='minute'?this.minutes:this.periods;
    const current=list.findIndex(item=>item===this[field]),last=list.length-1;
    const index=event.key==='Home'?0:event.key==='End'?last:Math.max(0,Math.min(last,current+(event.key==='ArrowDown'?1:-1)));
    if(field==='hour')this.hour=this.hours[index];else if(field==='minute')this.minute=this.minutes[index];else this.period=this.periods[index];
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')[index]?.focus({preventScroll:true});
    (event.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')[index]?.scrollIntoView({block:'nearest'});
  }
}
