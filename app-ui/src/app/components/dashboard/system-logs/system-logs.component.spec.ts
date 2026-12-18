import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting,HttpTestingController} from '@angular/common/http/testing';
import {TestBed,ComponentFixture} from '@angular/core/testing';
import {SystemLogsComponent,SystemLogEntry} from './system-logs.component';
describe('Admin system logs',()=>{
 let fixture:ComponentFixture<SystemLogsComponent>,component:SystemLogsComponent,http:HttpTestingController;
 const entry:SystemLogEntry={id:'lease_change:1',source:'lease_change',event_id:'1',tab:'activity',category:'leases',created_at:'2026-11-22T00:00:00.123456Z',actor_name:'Sample Owner',actor_reference:'public-account',action:'lease_updated',result:'success',record_reference:'LSE-SAMPLE',details:{'Monthly rent (PHP)':{from:1500,to:1700},'Lease notes':{changed:true}}};
 beforeEach(async()=>{
  vi.useFakeTimers({toFake:['setInterval','clearInterval']});vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(){this.removeAttribute('open');}});
  TestBed.configureTestingModule({imports:[SystemLogsComponent],providers:[provideHttpClient(),provideHttpClientTesting()]});
  fixture=TestBed.createComponent(SystemLogsComponent);component=fixture.componentInstance;http=TestBed.inject(HttpTestingController);
  fixture.componentRef.setInput('user',{id:1,role:'admin'});fixture.componentRef.setInput('token','admin-token');await fixture.whenStable();
 });
 afterEach(()=>{fixture.destroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();});
 const initial=()=>http.expectOne(req=>req.url.endsWith('/system/logs'));
 const flush=(entries:SystemLogEntry[]=[entry],nextCursor:string|null=null)=>initial().flush({entries,nextCursor,from:component.from,to:component.to});
 it('uses authenticated server filters and provides a loading skeleton',async()=>{
  expect(fixture.nativeElement.querySelector('app-loading-skeleton')).not.toBeNull();
  const request=initial();expect(request.request.headers.get('Authorization')).toBe('Bearer admin-token');expect(request.request.params.get('tab')).toBe('activity');expect(request.request.params.get('from')).toBeTruthy();request.flush({entries:[entry],nextCursor:null});await fixture.whenStable();
  expect(fixture.nativeElement.textContent).toContain('Sample Owner');expect(fixture.nativeElement.querySelector('app-loading-skeleton')).toBeNull();
 });
 it('renders only 25-entry server pages and resets cursor when filters change',async()=>{
  flush([entry],'page-two');component.next();let request=initial();expect(request.request.params.get('cursor')).toBe('page-two');request.flush({entries:[],nextCursor:null});expect(component.page()).toBe(2);
  component.q='Sample Owner';component.category='leases';component.apply();request=initial();expect(request.request.params.has('cursor')).toBe(false);expect(request.request.params.get('q')).toBe('Sample Owner');request.flush({entries:[entry],nextCursor:null});expect(component.page()).toBe(1);
 });
 it('switches to separate Security and System errors views',async()=>{
  flush();component.setTab('security');let request=initial();expect(request.request.params.get('tab')).toBe('security');request.flush({entries:[],nextCursor:null});component.setTab('errors');request=initial();expect(request.request.params.get('tab')).toBe('errors');request.flush({entries:[],nextCursor:null});await fixture.whenStable();expect(fixture.nativeElement.textContent).toContain('Error collection starts');
 });
 it('expands grouped views, pages through original events and restores the grouped page',async()=>{
  flush();component.setTab('security');flush([entry],'group-page-2');component.next();
  const group={...entry,source:'access',id:'access:51',event_id:'51',action:'logs_viewed',view_count:32,details:{'Log tab':'security'},record_reference:null};
  flush([group]);await fixture.whenStable();
  const root=fixture.nativeElement as HTMLElement;
  expect(root.querySelector('.view-count')?.textContent).toContain('32');
  root.querySelector<HTMLButtonElement>('.log-action')!.click();
  const raw=initial();expect(raw.request.params.get('group')).toBe('51');expect(raw.request.params.has('cursor')).toBe(false);
  raw.flush({entries:[{...group,view_count:1}],nextCursor:'older'});await fixture.whenStable();
  expect(root.querySelector('.view-count')).toBeNull();
  component.next();const older=initial();expect(older.request.params.get('group')).toBe('51');older.flush({entries:[]});
  component.backToList();const back=initial();expect(back.request.params.has('group')).toBe(false);
  expect(back.request.params.get('cursor')).toBe('group-page-2');back.flush({entries:[group]});
  component.openDetails(group,new Event('click'));flush();component.setTab('activity');const other=initial();
  expect(other.request.params.has('group')).toBe(false);other.flush({entries:[]});
 });
 it('highlights failures and keeps the quick filter during live updates',async()=>{
  flush();component.setTab('security');initial().flush({entries:[],failures:7});await fixture.whenStable();
  const button=fixture.nativeElement.querySelector('.failure-filter');
  expect(button.textContent).toContain('7');button.click();
  for(let i=0;i<2;i++){
    if(i)vi.advanceTimersByTime(10000);
    const req=initial();expect(req.request.params.get('result')).toBe('failure');req.flush({entries:[]});
  }
  component.toggleFailures();const all=initial();expect(all.request.params.get('result')).toBe('all');all.flush({entries:[]});
 });
 it('opens focused read-only details, displays safe changes and ignores backdrop clicks',async()=>{
  flush();await fixture.whenStable();const trigger=fixture.nativeElement.querySelector('.log-action') as HTMLButtonElement;trigger.click();http.expectOne(req=>req.url.endsWith('/lease_change/1')).flush(entry);await fixture.whenStable();
  const dialog=fixture.nativeElement.querySelector('dialog') as HTMLDialogElement;expect(dialog.open).toBe(true);expect(dialog.textContent).toContain('1500 → 1700');expect(dialog.textContent).toContain('content kept private');dialog.click();await fixture.whenStable();expect(component.selected()).toEqual(entry);expect(dialog.querySelectorAll('button')).toHaveLength(1);dialog.querySelector<HTMLButtonElement>('.log-close')!.click();await fixture.whenStable();expect(component.selected()).toBeNull();
 });
 it('cancels old list/details and clears data if an admin session becomes a tenant',async()=>{
  const pending=initial();fixture.componentRef.setInput('user',{id:2,role:'tenant'});fixture.componentRef.setInput('token','tenant-token');await fixture.whenStable();expect(pending.cancelled).toBe(true);expect(component.entries()).toEqual([]);expect(fixture.nativeElement.querySelector('.logs-card')).toBeNull();expect(http.match(()=>true)).toHaveLength(0);
 });
 it('does not erase filters or reload for access-token renewal within the same session',async()=>{
  flush();const token=(tag:string)=>'header.'+btoa(JSON.stringify({sub:1,role:'admin',sid:'same-session',tag}))+'.signature';fixture.componentRef.setInput('token',token('first'));await fixture.whenStable();flush();component.q='Keep filter';fixture.componentRef.setInput('token',token('second'));await fixture.whenStable();expect(component.q).toBe('Keep filter');expect(http.match(()=>true)).toHaveLength(0);
 });
 it('shows a safe recoverable error without rendering server diagnostics',async()=>{
  initial().flush({message:'SECRET database error'},{status:500,statusText:'Failed'});await fixture.whenStable();expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain('Retrying automatically');expect(fixture.nativeElement.textContent).not.toContain('SECRET');vi.advanceTimersByTime(10000);flush([]);await fixture.whenStable();expect(fixture.nativeElement.textContent).toContain('No matching log entries');
 });
 it('escapes actor text and displays Philippine time',async()=>{
  flush([{...entry,actor_name:'<img src=x onerror=alert(1)>'}]);await fixture.whenStable();expect(fixture.nativeElement.querySelector('tbody img')).toBeNull();expect(fixture.nativeElement.textContent).toContain('<img src=x');expect(fixture.nativeElement.textContent).toContain('8:00:00 AM');
 });
 it('rejects invalid dates before sending a request',()=>{flush();component.from='2026-11-23';component.to='2026-11-22';component.apply();expect(component.error()).toContain('valid date range');expect(http.match(()=>true)).toHaveLength(0);});
 it('groups tabs and a single filter icon at the top right and applies popup filters',async()=>{
  flush();await fixture.whenStable();const root=fixture.nativeElement as HTMLElement;expect(root.querySelector('.logs-header .logs-tools .logs-tabs')).not.toBeNull();expect([...root.querySelectorAll('button')].some(button=>button.textContent==='Refresh')).toBe(false);expect(root.querySelector('.logs-filter-panel')).toBeNull();const icon=root.querySelector<HTMLButtonElement>('.filter-summary')!;expect(icon.textContent?.trim()).toBe('');icon.click();await fixture.whenStable();expect(root.querySelector('[role=dialog]')).not.toBeNull();component.q='Sample Owner';root.querySelector<HTMLButtonElement>('.filter-show-results')!.click();const request=initial();expect(request.request.params.get('q')).toBe('Sample Owner');request.flush({entries:[entry],nextCursor:null});await fixture.whenStable();expect(root.querySelector('[role=dialog]')).toBeNull();expect(component.q).toBe('Sample Owner');
 });
 it('updates every ten seconds without clearing records or losing the current page and filters',async()=>{
  flush([entry],'page-two');component.q='Sample';component.apply();flush([entry],'page-two');component.next();flush([entry]);vi.advanceTimersByTime(10000);const request=initial();expect(request.request.params.get('cursor')).toBe('page-two');expect(request.request.params.get('q')).toBe('Sample');expect(component.entries()).toHaveLength(1);expect(component.loading()).toBe(false);expect(component.updating()).toBe(true);request.flush({entries:[{...entry,actor_name:'Updated owner'}],nextCursor:null});expect(component.page()).toBe(2);expect(component.entries()[0].actor_name).toBe('Updated owner');
 });
 it('avoids overlapping refreshes and pauses in hidden tabs, then resumes on return',()=>{
  flush();vi.advanceTimersByTime(10000);const request=initial();vi.advanceTimersByTime(10000);http.expectNone(()=>true);request.flush({entries:[entry],nextCursor:null});vi.spyOn(document,'visibilityState','get').mockReturnValue('hidden');vi.advanceTimersByTime(10000);http.expectNone(()=>true);vi.spyOn(document,'visibilityState','get').mockReturnValue('visible');document.dispatchEvent(new Event('visibilitychange'));flush();
 });
 it('retains records during temporary outages and recovers on the next refresh',()=>{
  flush();vi.advanceTimersByTime(10000);initial().flush(null,{status:503,statusText:'Unavailable'});expect(component.entries()).toEqual([entry]);expect(component.error()).toContain('Retrying automatically');vi.advanceTimersByTime(10000);flush();expect(component.error()).toBe('');
 });
 it('clears protected data and stops automatic requests when authorization is revoked',()=>{
  flush();vi.advanceTimersByTime(10000);initial().flush(null,{status:403,statusText:'Forbidden'});expect(component.entries()).toEqual([]);vi.advanceTimersByTime(30000);http.expectNone(()=>true);
 });
 it('stops automatic requests and visibility listeners after leaving the page',()=>{
  flush();fixture.destroy();vi.advanceTimersByTime(30000);document.dispatchEvent(new Event('visibilitychange'));window.dispatchEvent(new Event('online'));http.expectNone(()=>true);
 });
 it('expands search beside the filter icon and searches while preserving applied filters',async()=>{
  flush();component.category='leases';component.apply();flush([entry],'next');component.next();flush();await fixture.whenStable();
  const root=fixture.nativeElement as HTMLElement;const tools=root.querySelector('.logs-tools')!;expect(tools.querySelector('.filter-inline-input')).toBeNull();
  tools.querySelector<HTMLButtonElement>('.filter-search-button')!.click();await fixture.whenStable();const input=tools.querySelector<HTMLInputElement>('.filter-inline-input')!;expect(input).not.toBeNull();input.value='Sample Owner';input.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(resolve=>setTimeout(resolve,350));
  const request=initial();expect(request.request.params.get('q')).toBe('Sample Owner');expect(request.request.params.get('category')).toBe('leases');expect(request.request.params.has('cursor')).toBe(false);request.flush({entries:[entry],nextCursor:null});expect(component.page()).toBe(1);
  tools.querySelector<HTMLButtonElement>('.filter-search-button')!.click();await fixture.whenStable();expect(tools.querySelector('.filter-inline-input')).toBeNull();expect(component.q).toBe('Sample Owner');
 });
 it('debounces typing, clears a search and cancels pending searches when leaving',()=>{
  flush();vi.useFakeTimers({toFake:['setTimeout','clearTimeout','setInterval','clearInterval']});component.setSearch('S');vi.advanceTimersByTime(100);component.setSearch('Sam');vi.advanceTimersByTime(299);http.expectNone(()=>true);vi.advanceTimersByTime(1);let request=initial();expect(request.request.params.get('q')).toBe('Sam');request.flush({entries:[entry],nextCursor:null});component.setSearch('');vi.advanceTimersByTime(300);request=initial();expect(request.request.params.get('q')).toBe('');request.flush({entries:[entry],nextCursor:null});component.setSearch('Cancelled');fixture.destroy();vi.advanceTimersByTime(1000);http.expectNone(()=>true);
 });
 it('opens full details from a record cell and restores focus to its row',async()=>{
  flush();await fixture.whenStable();const row=fixture.nativeElement.querySelector('.logs-record') as HTMLElement;row.focus();(row.querySelector('td') as HTMLElement).click();http.expectOne(req=>req.url.endsWith('/lease_change/1')).flush(entry);await fixture.whenStable();expect(fixture.nativeElement.querySelector('dialog[open]')).not.toBeNull();fixture.nativeElement.querySelector('.log-close').click();await fixture.whenStable();expect(document.activeElement).toBe(row);
 });
 it('opens full details with Enter or Space without duplicate requests from action buttons',async()=>{
  flush();await fixture.whenStable();for(const key of ['Enter',' ']){const row=fixture.nativeElement.querySelector('.logs-record') as HTMLElement;row.dispatchEvent(new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true}));http.expectOne(req=>req.url.endsWith('/lease_change/1')).flush(entry);await fixture.whenStable();component.closeDetails();await fixture.whenStable();}
  fixture.nativeElement.querySelector('.log-action').click();http.expectOne(req=>req.url.endsWith('/lease_change/1')).flush(entry);await fixture.whenStable();expect(fixture.nativeElement.querySelector('dialog[open]')).not.toBeNull();
 });

 it('shows the current page, filtered total and remaining pages, and updates the count on refresh',async()=>{
  initial().flush({entries:[entry],nextCursor:'page-two',totalEntries:375,totalPages:15,pageSize:25});await fixture.whenStable();
  let counter=fixture.nativeElement.querySelector('.logs-pagination span') as HTMLElement;
  expect(counter.textContent).toContain('Page 1 / 15');expect(counter.getAttribute('aria-label')).toContain('14 pages remaining');
  component.next();initial().flush({entries:[entry],nextCursor:'page-three',totalEntries:375,totalPages:15,pageSize:25});await fixture.whenStable();
  expect(counter.textContent).toContain('Page 2 / 15');expect(counter.title).toContain('13 pages remaining');
  vi.advanceTimersByTime(10000);initial().flush({entries:[entry],nextCursor:null,totalEntries:50,totalPages:2,pageSize:25});await fixture.whenStable();
  expect(counter.textContent).toContain('Page 2 / 2');expect(counter.title).toContain('0 pages remaining');
  component.category='leases';component.apply();initial().flush({entries:[],nextCursor:null,totalEntries:0,totalPages:1,pageSize:25});await fixture.whenStable();
  expect(counter.textContent).toContain('Page 1 / 1');expect(component.page()).toBe(1);
 });
});
