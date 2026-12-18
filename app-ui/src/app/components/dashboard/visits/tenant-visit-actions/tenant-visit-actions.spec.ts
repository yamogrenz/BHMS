import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, SimpleChange } from '@angular/core';
import { ComponentFixture, DeferBlockState, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';

describe('Tenant visit selection and confirmed bulk actions', () => {
  let fixture: ComponentFixture<DashboardComponent>, dashboard: DashboardComponent, http: HttpTestingController;
  const rows = ['pending', 'approved', 'declined', 'cancelled'].map((status, i) => ({ id: i + 1, tenant_id: 912, status, room_number: `10${i}`, boarding_house_id: 1, boarding_house_name: 'Main', owner_id: 44, owner_name: 'Alex', created_at: '2026-10-25T08:00:00Z' }));
  beforeEach(async () => {
    vi.useFakeTimers(); localStorage.removeItem('bhms:tenant:912:activity-v1');
    TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ tab: 'visits' })) } },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal(''), startConversation: vi.fn(() => of(55)) } },
    ] });
    await TestBed.compileComponents(); fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user', { id: 912, role: 'tenant', full_name: 'Maria', email: 'maria@example.com' }); fixture.detectChanges();
    dashboard = fixture.componentInstance; dashboard.token = 'tenant-token'; dashboard['setData']('visits', rows); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { fixture.destroy(); http.verify(); vi.useRealTimers(); });
  const flushPoll = (visits = rows) => { for (const req of http.match(() => true)) req.flush(req.request.url.endsWith('/visits') ? visits : []); };
  it('shows room thumbnails on desktop and mobile visit records without intercepting record clicks', async () => {
    dashboard['setData']('visits',[{...rows[0],room_image_urls:['https://images.example.test/room.jpg']}]); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete); fixture.detectChanges();
    for (const selector of ['.tenant-visits-table tbody tr','.tenant-visit-mobile-list article']) {
      const img = fixture.nativeElement.querySelector(selector+' .room-photo-preview img') as HTMLImageElement;
      expect(img.src).toContain('/room.jpg'); img.click(); expect(dashboard.selectedVisitRequest()?.id).toBe(rows[0].id); dashboard.closeVisitRequestDetails(); fixture.detectChanges();
    }
  });
  it('groups the visit heading and its supporting description like the booking heading', () => {
    const copy = fixture.nativeElement.querySelector('.tenant-visits-card .visit-heading-copy');
    expect(copy.querySelector('h3').textContent).toBe('Visit requests'); expect(copy.querySelector('p').textContent).toContain('Your room viewings');
  });
  it('keeps compact action feedback dismissible and live-announced without clearing bell history', () => {
    dashboard.showNotice('1 visit request cancelled. History was kept.'); fixture.detectChanges();
    const notice = fixture.nativeElement.querySelector('.main-content > .notice');
    expect(notice.getAttribute('role')).toBe('status'); expect(notice.getAttribute('aria-atomic')).toBe('true');
    expect(notice.textContent).toContain('History was kept.'); const alerts = dashboard.dashboardAlerts().length;
    notice.querySelector('button[aria-label="Close notification"]').click(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.notice')).toBeNull(); expect(dashboard.dashboardAlerts()).toHaveLength(alerts);
    dashboard.showNotice('Another update'); fixture.detectChanges(); vi.advanceTimersByTime(10000); flushPoll(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.notice')).toBeNull();
  });
  it('names the column Actions and shows only eligible actions on every desktop and mobile record', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('thead th:last-child')?.textContent).toBe('Actions');
    for (const selector of ['.tenant-visits-table tbody tr', '.tenant-visit-mobile-list article']) {
      const records = root.querySelectorAll(selector);
      expect(records[0].querySelector('.visit-cancel-action')).not.toBeNull();
      expect(records[1].querySelector('.visit-cancel-action,.visit-delete-action')).toBeNull();
      expect(records[2].querySelector('.visit-delete-action')).not.toBeNull();
      expect(records[3].querySelector('.visit-delete-action')).not.toBeNull();
      expect([...records].every(record => !record.querySelector('.tenant-visit-view'))).toBe(true);
    }
  });
  it('opens details from the room button and messages the saved owner account, not the tenant', async () => {
    fixture.nativeElement.querySelector('.tenant-visits-table tbody .visit-tenant-link').click(); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete); fixture.detectChanges();
    fixture.nativeElement.querySelector('.visit-message-owner').click();
    expect(dashboard.ownerMessage()).toEqual({
      ownerId: 44,
      context: 'Main · Room 100',
      record: { kind: 'visit', id: 1, property: 'Main', room: '100', status: 'pending', confirmed: false },
    });
    expect(TestBed.inject(MessagingService).startConversation).not.toHaveBeenCalled();
    expect(TestBed.inject(Router).navigate).not.toHaveBeenCalled();
    expect(dashboard.selectedVisitRequest()?.id).toBe(rows[0].id);
  });
  it('opens a single-record cancellation without changing other checkbox selections or sending a request', () => {
    dashboard.toggleVisitSelection(3);
    fixture.nativeElement.querySelector('.tenant-visits-table tbody .visit-cancel-action').click(); fixture.detectChanges();
    expect(dashboard.visitPendingCancelIds()).toEqual([1]); expect([...dashboard.selectedVisitIds()]).toEqual([3]);
    expect(dashboard.selectedVisitRequest()).toBeNull(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('opens single-record deletion from the compact details footer above its inactive details card', async () => {
    dashboard.viewVisitRequest(rows[2]); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.tenant-visit-details .visit-detail-footer .visit-delete-action')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.tenant-visit-details .visit-delete-action')!.click(); fixture.detectChanges();
    expect(dashboard.visitPendingDeleteIds()).toEqual([3]); expect(root.querySelector('.visit-details-overlay')?.hasAttribute('inert')).toBe(true);
    expect(root.querySelector('.delete-visit-confirmation')).not.toBeNull(); expect(http.match(() => true)).toHaveLength(0);
    dashboard.cancelVisitDelete(); fixture.detectChanges();
    expect(root.querySelector('.visit-details-overlay')?.hasAttribute('inert')).toBe(false); expect(dashboard.selectedVisitRequest()?.id).toBe(3);
  });

  it('renders the title, desktop/mobile checkboxes and eligible top-right actions without owner approval', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.tenant-visits-card .visit-record-heading h3')?.textContent).toBe('Visit requests');
    expect(root.querySelector('.visit-bulk-actions')).toBeNull();
    const checks = root.querySelectorAll<HTMLInputElement>('.tenant-visits-table tbody input[type="checkbox"]');
    expect(checks).toHaveLength(4); expect(checks[1].disabled).toBe(true);
    checks[0].click(); fixture.detectChanges(); expect(dashboard.selectedVisitRequest()).toBeNull(); expect(dashboard.someVisibleVisitsSelected()).toBe(true);
    root.querySelector<HTMLInputElement>('.tenant-visits-table thead input')!.click(); fixture.detectChanges();
    expect([...dashboard.selectedVisitIds()]).toEqual([1, 3, 4]); expect(dashboard.allVisibleVisitsSelected()).toBe(true);
    expect(root.querySelector('.visit-bulk-cancel')?.textContent).toContain('(1)'); expect(root.querySelector('.visit-bulk-delete')?.textContent).toContain('(2)');
    expect(root.querySelector('.visit-bulk-approve')).toBeNull(); expect(root.querySelectorAll('.tenant-visit-mobile-list .visit-mobile-card-heading input')).toHaveLength(4);
    root.querySelector<HTMLInputElement>('.tenant-visit-mobile-list .visit-mobile-selection input')!.click(); fixture.detectChanges();
    expect(dashboard.selectedVisitIds().size).toBe(0); expect(root.querySelector('.visit-bulk-actions')).toBeNull();
  });
  it('requires confirmation before cancelling only selected pending visits and preserves history against stale polls', () => {
    dashboard.toggleAllVisitSelections(); dashboard.requestSelectedVisitsCancel(); fixture.detectChanges();
    expect(dashboard.visitPendingCancelIds()).toEqual([1]); expect(http.match(() => true)).toHaveLength(0);
    expect(fixture.nativeElement.querySelector('.cancel-visit-confirmation').textContent).toContain('history will remain');
    dashboard.cancelVisitCancellation(); dashboard.confirmVisitCancellation(); expect(http.match(() => true)).toHaveLength(0);
    dashboard.requestSelectedVisitsCancel(); dashboard.confirmVisitCancellation(); dashboard.confirmVisitCancellation();
    const req = http.expectOne('http://localhost:5000/api/visits/mine/cancel'); expect(req.request.body).toEqual({ ids: [1], confirmAction: true });
    req.flush([{ ...rows[0], status: 'cancelled' }]); flushPoll();
    expect(dashboard.visitRequests()).toHaveLength(4); expect(dashboard.visitRequests()[0].status).toBe('cancelled');
    expect(dashboard.visitRequests()[1].status).toBe('approved'); expect(dashboard.selectedVisitIds().size).toBe(0); expect(dashboard.visitPendingCancelIds()).toEqual([]);
  });
  it('deletes only declined/cancelled records after confirmation and does not resurrect them on stale polls', () => {
    dashboard.toggleAllVisitSelections(); dashboard.requestSelectedVisitsDelete(); expect(dashboard.visitPendingDeleteIds()).toEqual([3, 4]);
    expect(http.match(() => true)).toHaveLength(0); dashboard.confirmVisitDelete(); dashboard.confirmVisitDelete();
    const req = http.expectOne('http://localhost:5000/api/visits/mine/bulk'); expect(req.request.method).toBe('DELETE'); expect(req.request.body).toEqual({ ids: [3, 4], confirmAction: true });
    req.flush([{ id: '3' }, { id: '4' }]); flushPoll();
    expect(dashboard.visitRequests().map(row => row.id)).toEqual([1, 2]); expect(dashboard.selectedVisitIds().size).toBe(0);
    expect(dashboard.visitPendingDeleteIds()).toEqual([]); expect(dashboard.notice()).toContain('2 visit requests deleted');
  });
  it.each(['cancel', 'delete'])('keeps selection and confirmation available after a %s error', action => {
    dashboard.toggleAllVisitSelections();
    if (action === 'cancel') { dashboard.requestSelectedVisitsCancel(); dashboard.confirmVisitCancellation(); }
    else { dashboard.requestSelectedVisitsDelete(); dashboard.confirmVisitDelete(); }
    http.expectOne(req => req.method === (action === 'cancel' ? 'POST' : 'DELETE')).flush({ message: 'Try again.' }, { status: 503, statusText: 'Unavailable' });
    expect(action === 'cancel' ? dashboard.visitCancelError() : dashboard.visitDeleteError()).toBe('Try again.');
    expect(dashboard.selectedVisitIds().size).toBe(3); expect(dashboard.updatingVisits()).toBe(false); expect(dashboard.deletingVisits()).toBe(false);
  });
  it('never selects approved visits, clears hidden selections on filter change and caps selections at 100', () => {
    dashboard.toggleVisitSelection(2); expect(dashboard.selectedVisitIds().size).toBe(0);
    dashboard.toggleVisitSelection(1); fixture.nativeElement.querySelector('.filter-search-button').click(); fixture.detectChanges(); const input = fixture.nativeElement.querySelector('.filter-inline-input') as HTMLInputElement;
    input.value = 'other'; input.dispatchEvent(new Event('input', { bubbles: true })); fixture.detectChanges(); expect(dashboard.selectedVisitIds().size).toBe(0);
    dashboard.visitSearchQuery = ''; dashboard.visitRequests.set(Array.from({ length: 102 }, (_, i) => ({ ...rows[0], id: i + 10 })));
    dashboard.toggleAllVisitSelections(); dashboard.toggleVisitSelection(111); expect(dashboard.selectedVisitIds().size).toBe(100);
  });
  it.each(['cancel', 'delete'])('ignores late %s responses after the signed-in account changes', action => {
    dashboard.toggleAllVisitSelections();
    if (action === 'cancel') { dashboard.requestSelectedVisitsCancel(); dashboard.confirmVisitCancellation(); }
    else { dashboard.requestSelectedVisitsDelete(); dashboard.confirmVisitDelete(); }
    const pending = http.expectOne(req => req.method === (action === 'cancel' ? 'POST' : 'DELETE'));
    dashboard.user = { ...dashboard.user, id: 913 }; dashboard.ngOnChanges({ user: new SimpleChange(null, dashboard.user, false) });
    pending.flush([{ id: 1, status: 'cancelled' }]); expect(http.match(() => true)).toHaveLength(0);
    expect(dashboard.visitRequests()).toEqual(rows); expect(dashboard.visitPendingCancelIds()).toEqual([]); expect(dashboard.visitPendingDeleteIds()).toEqual([]);
  });
  it('archives selected finished visits only after confirmation and restores their persisted history',()=>{
    const active=rows.map(row=>({...row,tenant_archive_eligible:['declined','cancelled'].includes(row.status),tenant_archived_at:null as string|null}));
    dashboard['setData']('visits',active);fixture.detectChanges();dashboard.toggleVisitSelection(3);dashboard.toggleVisitSelection(4);
    expect(dashboard.selectedArchivableVisitIds(true)).toEqual([3,4]);
    dashboard.requestSelectedVisitsArchive(true);expect(dashboard.visitArchiveConfirmation()?.visits.length).toBe(2);
    http.expectNone(req=>req.url.endsWith('/mine/archive'));dashboard.confirmVisitArchive();
    const request=http.expectOne('http://localhost:5000/api/visits/mine/archive');
    expect(request.request.body).toEqual({confirmAction:true,archived:true,visits:[{id:3,expectedStatus:'declined'},{id:4,expectedStatus:'cancelled'}]});
    const archived=active.map(row=>row.id>=3?{...row,tenant_archived_at:'2026-11-16T00:00:00Z'}:row);
    request.flush({archived:true,visits:[{id:3,tenant_archived_at:'2026-11-16T00:00:00Z'},{id:4,tenant_archived_at:'2026-11-16T00:00:00Z'}]});flushPoll(archived);
    expect(dashboard.visitRequests().length).toBe(4);expect(dashboard.filteredVisitRequests().map(row=>row.id)).toEqual([1,2]);
    dashboard.setVisitArchiveView('archived');expect(dashboard.filteredVisitRequests().map(row=>row.id)).toEqual([3,4]);
    dashboard.toggleAllVisitSelections();expect(dashboard.selectedArchivableVisitIds(false)).toEqual([3,4]);
    dashboard.requestSelectedVisitsArchive(false);dashboard.confirmVisitArchive();
    http.expectOne('http://localhost:5000/api/visits/mine/archive').flush({archived:false,visits:[{id:3,tenant_archived_at:null},{id:4,tenant_archived_at:null}]});flushPoll(active);
    expect(dashboard.visitArchiveCount(true)).toBe(0);expect(dashboard.visitRequests()[2].status).toBe('declined');
  });
  it('uses server eligibility for approved visits and shows matching row/detail archive controls',async()=>{
    const visits=[{...rows[1],tenant_archive_eligible:true,preferred_visit_date:'2020-01-01',preferred_visit_time:'12:00'}, {...rows[0],tenant_archive_eligible:false}];
    dashboard['setData']('visits',visits);fixture.detectChanges();
    for(const block of await fixture.getDeferBlocks())await block.render(DeferBlockState.Complete);fixture.detectChanges();
    expect(dashboard.canSelectVisit(visits[0])).toBe(true);
    const record=fixture.nativeElement.querySelector('.tenant-visits-table tbody tr') as HTMLElement;
    expect(record.querySelector('.visit-archive-action')).not.toBeNull();expect(record.querySelector('.visit-delete-action')).toBeNull();
    dashboard.viewVisitRequest(visits[0]);fixture.detectChanges();
    for(const block of await fixture.getDeferBlocks())await block.render(DeferBlockState.Complete);fixture.detectChanges();
    const archive=fixture.nativeElement.querySelector('.visit-detail-footer .visit-archive-action') as HTMLButtonElement;
    expect(archive.textContent).toContain('Archive visit');archive.click();expect(dashboard.visitArchiveConfirmation()?.visits[0].id).toBe(visits[0].id);
    dashboard.cancelVisitArchive();dashboard.requestSelectedVisitsArchive(true,visits[1]);expect(dashboard.visitArchiveConfirmation()).toBeNull();
  });
  it('keeps archive failures visible without hiding records and rejects malformed success responses',()=>{
    const visits=rows.map(row=>({...row,tenant_archive_eligible:row.status==='declined'}));dashboard['setData']('visits',visits);
    dashboard.requestSelectedVisitsArchive(true,visits[2]);dashboard.confirmVisitArchive();
    http.expectOne('http://localhost:5000/api/visits/mine/archive').flush({message:'This visit changed.'},{status:409,statusText:'Conflict'});flushPoll(visits);
    expect(dashboard.visitArchiveError()).toBe('This visit changed.');expect(dashboard.visitArchiveConfirmation()).not.toBeNull();expect(dashboard.visitArchiveCount(true)).toBe(0);
    dashboard.cancelVisitArchive();dashboard.requestSelectedVisitsArchive(true,visits[2]);dashboard.confirmVisitArchive();
    http.expectOne('http://localhost:5000/api/visits/mine/archive').flush({archived:true,visits:[{id:999,tenant_archived_at:'2026-11-16T00:00:00Z'}]});flushPoll(visits);
    expect(dashboard.visitArchiveError()).toContain('could not be confirmed');expect(dashboard.visitArchiveCount(true)).toBe(0);
  });
  it('clears archive selections on view change and ignores responses after an account change',()=>{
    const visits=rows.map(row=>({...row,tenant_archive_eligible:row.status==='cancelled'}));dashboard['setData']('visits',visits);
    dashboard.toggleVisitSelection(4);dashboard.setVisitArchiveView('archived');expect(dashboard.selectedVisitIds().size).toBe(0);
    dashboard.setVisitArchiveView('active');dashboard.requestSelectedVisitsArchive(true,visits[3]);dashboard.confirmVisitArchive();
    const request=http.expectOne('http://localhost:5000/api/visits/mine/archive');flushPoll(visits);
    dashboard.user={...dashboard.user,id:913};dashboard.ngOnChanges({user:new SimpleChange(null,dashboard.user,false)});
    request.flush({archived:true,visits:[{id:4,tenant_archived_at:'2026-11-16T00:00:00Z'}]});
    expect(dashboard.visitArchiveConfirmation()).toBeNull();expect(dashboard.visitArchiveCount(true)).toBe(0);expect(dashboard.updatingVisits()).toBe(false);
  });

});
