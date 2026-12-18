import { backgroundRefresh } from '../../../services/background-refresh';
import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { Component, ElementRef, Injector, Input, OnChanges, OnDestroy, SimpleChanges, ViewChild, afterNextRender, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription, timeout } from 'rxjs';
import { LoadingSkeletonComponent } from '../../shared/loading-skeleton/loading-skeleton.component';
import { sessionInputChanges } from '../../../services/session-identity';
import { ResponsiveFiltersComponent } from '../shared/responsive-filters/responsive-filters.component';

export interface SystemLogEntry {
  view_count?: number;
  id: string; source: string; event_id: string; tab: string; category: string;
  created_at: string; actor_reference: string | null; actor_name: string;
  action: string; result: string; record_reference: string | null; details: Record<string, unknown>;
}
interface LogPage { failures?: number; totalEntries: number; totalPages: number; pageSize: number; entries: SystemLogEntry[]; nextCursor: string | null; from: string; to: string; }
type LogTab = 'activity' | 'security' | 'errors';
@Component({
  selector: 'app-system-logs', imports: [CommonModule, FormsModule, LoadingSkeletonComponent, ResponsiveFiltersComponent],
  templateUrl: './system-logs.component.html', styleUrl: './system-logs.component.css',
})
export class SystemLogsComponent implements OnChanges, OnDestroy {
  @Input({required:true}) token = '';
  @Input({required:true}) user!: {id:number;role:string};
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);
  private readonly api = 'http://localhost:5000/api/system/logs';
  readonly tab = signal<LogTab>('activity');
  readonly entries = signal<SystemLogEntry[]>([]);
  readonly loading = signal(false);
  readonly updating = signal(false);
  readonly error = signal('');
  readonly nextCursor = signal<string | null>(null);
  readonly page = signal(1);
  readonly failures = signal<number | null>(null);
  readonly group = signal<SystemLogEntry | null>(null);
  private previousList?: {page:number; cursors:(string | null)[]};
  readonly totalPages = signal<number | null>(null);
  readonly selected = signal<SystemLogEntry | null>(null);
  readonly detailLoading = signal(false);
  readonly detailError = signal('');
  readonly categories: Record<LogTab,string[]> = {activity:['payments','reservations','permits','owner_verification','maintenance','leases','property_management'],security:['authentication','log_access'],errors:['system']};
  q = ''; category = 'all'; result = 'all'; from = ''; to = '';
  private applied = {q:'',category:'all',result:'all',from:'',to:''};
  private cursors: (string | null)[] = [null];
  private listRequest?: Subscription;
  private detailRequest?: Subscription;
  private version = 0;
  private detailVersion = 0;
  private pollTimer?: ReturnType<typeof setInterval>;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private busy = false;
  private pollingBlocked = false;
  private followToday = true;
  private readonly resumeUpdates = () => backgroundRefresh(() => this.load(true));
  @ViewChild(ResponsiveFiltersComponent) private filterTools?: ResponsiveFiltersComponent;
  private opener?: HTMLElement;
  private dialog?: HTMLDialogElement;
  @ViewChild('detailDialog') set detailDialog(ref: ElementRef<HTMLDialogElement> | undefined) {
    this.dialog = ref?.nativeElement;
    if (this.dialog) {
      const dialog = this.dialog;
      afterNextRender(() => { if (dialog.isConnected && this.selected()) { dialog.showModal(); dialog.querySelector<HTMLButtonElement>('.log-close')?.focus(); } }, {injector:this.injector});
    }
  }
  ngOnChanges(changes: SimpleChanges): void {
    const relevant = sessionInputChanges(changes,this.token,this.user);
    if (!relevant || !Object.keys(relevant).length) return;
    this.stopUpdates();this.listRequest?.unsubscribe();this.version++;this.closeDetails();this.filterTools?.close();this.filterTools?.closeSearch();this.entries.set([]);this.busy=false;this.pollingBlocked=false;
    this.tab.set('activity');this.q='';this.category='all';this.result='all';this.resetDates();this.apply();
    if(this.user?.role==='admin' && this.token){
      this.pollTimer=setInterval(this.resumeUpdates,10000);
      document.addEventListener('visibilitychange',this.resumeUpdates);
      window.addEventListener('online',this.resumeUpdates);
    }
  }
  private stopUpdates(): void { clearInterval(this.pollTimer);this.pollTimer=undefined;clearTimeout(this.searchTimer);this.searchTimer=undefined;document.removeEventListener('visibilitychange',this.resumeUpdates);window.removeEventListener('online',this.resumeUpdates); }
  ngOnDestroy(): void { this.stopUpdates();this.version++;this.detailVersion++;this.listRequest?.unsubscribe();this.detailRequest?.unsubscribe();this.dialog?.close(); }
  private resetDates(): void {
    Object.assign(this,this.defaultDates());
  }
  setTab(tab: LogTab): void { if(this.tab()===tab)return;this.tab.set(tab);this.category='all';this.result='all';this.apply(); }
  reset(): void { this.category='all';this.result='all';this.resetDates();this.apply(); }
  setSearch(value: string): void {
    this.q=value.slice(0,80);clearTimeout(this.searchTimer);
    this.searchTimer=setTimeout(()=>{
      this.searchTimer=undefined;
      if(this.applied.q===this.q.trim())return;
      this.clearGroup();
      this.applied={...this.applied,q:this.q.trim()};this.cursors=[null];this.page.set(1);this.load();
    },300);
  }
  apply(): void {
    clearTimeout(this.searchTimer);this.searchTimer=undefined;
    if (!this.from || !this.to || this.from > this.to || Date.parse(this.to)-Date.parse(this.from)>366*86400000) {this.error.set('Choose a valid date range of up to 366 days.');return;}
    this.clearGroup();
    this.applied={q:this.q.trim(),category:this.category,result:this.result,from:this.from,to:this.to};
    const dates=this.defaultDates();this.followToday=this.from===dates.from && this.to===dates.to;
    this.cursors=[null];this.page.set(1);this.load();
  }
  private clearGroup(): void {
    this.group.set(null);
    this.previousList=undefined;
  }
  backToList(): void {
    if (!this.previousList) return;
    this.page.set(this.previousList.page);
    this.cursors=this.previousList.cursors;
    this.clearGroup();
    this.load();
  }
  logTab(entry: SystemLogEntry): string {
    const tab = entry.details['Log tab'];
    return typeof tab==='string' ? this.label(tab) + ' tab' : '';
  }
  groupingViews(): boolean { return this.applied.category!=='authentication' && !this.failuresOnly(); }
  countingFailures(): boolean { return this.applied.result==='all'; }
  failuresOnly(): boolean { return this.applied.result==='failure'; }
  toggleFailures(): void {
    this.result=this.failuresOnly() ? 'all' : 'failure';
    this.applied={...this.applied,result:this.result};
    this.cursors=[null];
    this.page.set(1);
    this.load();
  }
  hasActiveFilters(): boolean { return this.applied.category!=='all' || this.applied.result!=='all' || this.applied.from!==this.defaultDates().from || this.applied.to!==this.defaultDates().to; }
  private defaultDates(): {from:string;to:string} {const to=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());return {from:new Date(Date.parse(to)-29*86400000).toISOString().slice(0,10),to};}
  paginationLabel(): string {
    const total=this.totalPages();
    if(total===null)return 'Loading page count';
    const remaining=Math.max(0,total-this.page());
    return 'Page '+this.page()+' of '+total+', '+remaining+' '+(remaining===1?'page':'pages')+' remaining';
  }
  next(): void { const cursor=this.nextCursor();if(!cursor || this.loading())return;this.cursors[this.page()]=cursor;this.page.update(value=>value+1);this.load(); }
  previous(): void { if(this.page()<=1 || this.loading())return;this.page.update(value=>value-1);this.load(); }
  private load(background = false): void {
    if(background && (this.busy || this.searchTimer!==undefined || this.pollingBlocked || document.visibilityState==='hidden'))return;
    this.listRequest?.unsubscribe();const version=++this.version;
    if(!background){this.failures.set(null);this.totalPages.set(null);this.entries.set([]);this.nextCursor.set(null);this.error.set('');}
    this.busy=false;this.loading.set(false);this.updating.set(false);
    if(this.user?.role!=='admin' || !this.token)return;
    if(background && this.followToday){const dates=this.defaultDates();if(this.applied.to!==dates.to){if(this.from===this.applied.from && this.to===this.applied.to){this.from=dates.from;this.to=dates.to;}this.applied={...this.applied,...dates};}}
    let params=new HttpParams({fromObject:{...this.applied,tab:this.tab()}});
    const group=this.group();
    if(group)params=params.set('group',group.event_id);
    const cursor=this.cursors[this.page()-1];if(cursor)params=params.set('cursor',cursor);
    this.busy=true;this.loading.set(!background && !this.entries().length);this.updating.set(background);
    this.listRequest=this.http.get<LogPage>(this.api,{params,headers:new HttpHeaders({Authorization:`Bearer ${this.token}`})}).pipe(timeout(15000)).subscribe({
      next:response=>{if(version!==this.version)return;this.busy=false;this.failures.set(response.failures ?? null);this.totalPages.set(response.totalPages ?? null);this.entries.set(response.entries);this.nextCursor.set(response.nextCursor);this.loading.set(false);this.updating.set(false);this.error.set('');},
      error:error=>{if(version!==this.version)return;this.busy=false;this.loading.set(false);this.updating.set(false);if([401,403].includes(error.status)){this.pollingBlocked=true;this.clearGroup();this.failures.set(null);this.totalPages.set(null);this.entries.set([]);this.nextCursor.set(null);this.closeDetails();this.error.set('Your access to system logs has changed. Sign in again to continue.');}else this.error.set('Could not update system logs. Retrying automatically.');},
    });
  }
  openRecord(entry: SystemLogEntry, event: Event): void {
    if(event.target instanceof Element && event.target.closest('button,a,input,select,textarea'))return;
    if(event.type==='keydown' && event.target!==event.currentTarget)return;
    if(event.type==='keydown')event.preventDefault();
    this.openDetails(entry,event);
  }
  openDetails(entry: SystemLogEntry, event: Event): void {
    if(this.user?.role!=='admin')return;
    if ((entry.view_count ?? 1)>1) {
      this.previousList={page:this.page(),cursors:this.cursors};
      this.group.set(entry);
      this.cursors=[null];
      this.page.set(1);
      this.load();
      return;
    }
    this.closeDetails();this.opener=event.currentTarget instanceof HTMLElement?event.currentTarget:undefined;
    this.selected.set(entry);this.detailLoading.set(true);const version=++this.detailVersion;
    this.detailRequest=this.http.get<SystemLogEntry>(`${this.api}/${entry.source}/${entry.event_id}`,{headers:new HttpHeaders({Authorization:`Bearer ${this.token}`})}).pipe(timeout(15000)).subscribe({
      next:response=>{if(version!==this.detailVersion)return;this.selected.set(response);this.detailLoading.set(false);},
      error:()=>{if(version!==this.detailVersion)return;this.detailLoading.set(false);this.detailError.set('Could not load log details. Close this card and try again.');},
    });
  }
  closeDetails(): void {
    this.detailVersion++;this.detailRequest?.unsubscribe();this.dialog?.close();this.selected.set(null);this.detailLoading.set(false);this.detailError.set('');
    if(this.opener?.isConnected)this.opener.focus({preventScroll:true});this.opener=undefined;
  }
  label(value: string): string {
    const labels:Record<string,string>={owner_verification:'Owner verification',log_access:'Log access',log_access_denied:'System log access denied',mfa_enabled:'Authenticator enabled',mfa_disabled:'Authenticator disabled',mfa_failed:'Authenticator verification failed',mfa_recovery_used:'Authenticator recovery used',logs_viewed:'System logs viewed',log_details_viewed:'Log details viewed',request_failed:'Server request failed',auth_mail_failed:'Email delivery failed',owner_mail_failed:'Owner review email failed',reservation_worker_failed:'Reservation processing failed',permit_worker_failed:'Permit processing failed',waitlist_worker_failed:'Availability notification failed'};
    return labels[value] || value.replaceAll('_',' ').replace(/^./,character=>character.toUpperCase());
  }
  detailRows(): {label:string;value:string}[] { return Object.entries(this.selected()?.details || {}).map(([label,value])=>({label,value:this.formatValue(value)})); }
  private formatValue(value: unknown): string {
    if(value===null || value===undefined)return 'Not set';
    if(typeof value==='object') {
      const change=value as {from?:unknown;to?:unknown;changed?:boolean};
      if(change.changed)return 'Updated (content kept private)';
      return `${this.formatValue(change.from)} → ${this.formatValue(change.to)}`;
    }
    return String(value);
  }
}
