import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal, SimpleChange } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from './dashboard.component';
import { MessagingService } from '../../services/messaging.service';

describe('Tenant visit selection and confirmed bulk actions', () => {
  let fixture: ComponentFixture<DashboardComponent>, dashboard: DashboardComponent, http: HttpTestingController;
  const rows = ['pending', 'approved', 'declined', 'cancelled'].map((status, i) => ({ id: i + 1, tenant_id: 912, status, room_number: `10${i}`, boarding_house_id: 1, boarding_house_name: 'Main', owner_name: 'Alex', created_at: '2026-10-25T08:00:00Z' }));
  beforeEach(async () => {
    vi.useFakeTimers(); localStorage.removeItem('bhms:tenant:912:activity-v1');
    TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ tab: 'visits' })) } },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), inboxError: signal('') } },
    ] });
    await TestBed.compileComponents(); fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user', { id: 912, role: 'tenant', full_name: 'Maria', email: 'maria@example.com' }); fixture.detectChanges();
    dashboard = fixture.componentInstance; dashboard.token = 'tenant-token'; dashboard['setData']('visits', rows); fixture.detectChanges();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { fixture.destroy(); http.verify(); vi.useRealTimers(); });
  const flushPoll = (visits = rows) => { for (const req of http.match(() => true)) req.flush(req.request.url.endsWith('/visits') ? visits : []); };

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
    dashboard.toggleVisitSelection(1); const input = fixture.nativeElement.querySelector('.visit-search input') as HTMLInputElement;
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
});
