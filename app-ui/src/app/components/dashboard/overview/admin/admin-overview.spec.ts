import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { AdminOverviewComponent } from './admin-overview.component';
import { buildAdminOverview, OverviewProperty, OverviewSources } from './admin-overview.data';
import { DashboardComponent } from '../../dashboard.component';
import { MessagingService } from '../../../../services/messaging.service';
import { User } from '../../../../models';

const now = new Date('2026-10-21T04:00:00Z');
const ready: OverviewSources = { users:'ready', properties:'ready' };
const account = (id:number, role:User['role'] = 'tenant', created_at = '2026-10-20T04:00:00Z'):User => ({ id, full_name:'Registered Account '+id, email:`account${id}@example.com`, role, is_active:true, created_at });
const property = (id:number, status = 'pending', created_at = '2026-10-20T04:00:00Z'):OverviewProperty => ({ id, name:'Registered Property '+id, barangay:'Estancia', municipality:'Kalibo', province:'Aklan', status, created_at, owner_name:'Real Owner' });

describe('Admin overview calculations', () => {
  it('handles a genuinely empty system without invented totals, percentages or NaN', () => {
    const data = buildAdminOverview([],[],[],now);
    expect(data.totalAccounts).toBe(0); expect(data.ownerPercent).toBe(0); expect(data.tenantPercent).toBe(0); expect(data.pieBackground).toBe('#e7eeeb'); expect(data.months).toHaveLength(6); expect(data.registrationMax).toBe(2); expect(data.registrationTotal).toBe(0); expect(data.totalProperties).toBe(0); expect(data.totalBookings).toBe(0);
  });
  it('compares registered roles, including inactive accounts and excluding admins and guests', () => {
    const data = buildAdminOverview([account(1),{ ...account(2,'owner'),is_active:false },account(3,'admin'),account(4,'guest')],[],[],now);
    expect(data.totalAccounts).toBe(2); expect(data.tenants).toBe(1); expect(data.owners).toBe(1); expect(data.ownerPercent).toBe(50); expect(data.newAccounts).toBe(2); expect(data.months[5].tenants).toBe(1); expect(data.months[5].owners).toBe(1);
  });
  it('separates managers by account type or application, keeping verification and totals inclusive', () => {
    const users: User[] = [
      account(1), account(2,'owner'),
      { ...account(3,'owner'), account_type:'manager', owner_verification_status:'pending' },
      { ...account(4,'owner','2026-09-30T16:00:00Z'), onboarding_profile:{applicantType:'manager'}, is_active:false },
    ];
    const data = buildAdminOverview(users,[],[],now,7);
    expect(data).toMatchObject({ owners:1, managers:2, tenants:1, totalAccounts:4, ownerPercent:25,
      managerPercent:50, tenantPercent:25, newManagers:1, newOwners:1, newAccounts:3, pendingVerifications:1 });
    expect(data.months[5]).toMatchObject({managers:2, owners:1, tenants:1});
    expect(buildAdminOverview(users,[],[],now,30).newManagers).toBe(2);
  });
  it('scales the chart for months with only managers', () => {
    const users: User[] = [1,2,3].map(id => ({...account(id,'owner'), account_type:'manager'}));
    expect(buildAdminOverview(users,[],[],now)).toMatchObject({
      managerPercent:100, owners:0, registrationMax:4, registrationTotal:3, newManagers:3
    });
    expect(buildAdminOverview([],[],[],now).managerPercent).toBe(0);
  });
  it('uses inclusive Manila calendar-day boundaries and excludes future times', () => {
    const data = buildAdminOverview([account(1,'tenant','2026-09-21T15:59:59Z'),account(2,'tenant','2026-09-21T16:00:00Z'),account(3,'tenant',now.toISOString()),account(4,'tenant','2026-10-21T04:00:01Z')],[],[],now,30);
    expect(new Date(data.start).toISOString()).toBe('2026-09-21T16:00:00.000Z'); expect(data.newTenants).toBe(2); expect(data.recentUsers.map(user => user.id)).toEqual([3,2]); expect(data.undatedAccounts).toBe(1);
  });
  it('supports 7, 30 and 90-day windows without changing all-time account comparisons', () => {
    const users = [account(1),account(2,'owner','2026-09-25T04:00:00Z'),account(3,'tenant','2026-08-20T04:00:00Z')];
    const seven = buildAdminOverview(users,[],[],now,7), thirty = buildAdminOverview(users,[],[],now,30), ninety = buildAdminOverview(users,[],[],now,90);
    expect([seven.newAccounts,thirty.newAccounts,ninety.newAccounts]).toEqual([1,2,3]); expect([seven.totalAccounts,thirty.totalAccounts,ninety.totalAccounts]).toEqual([3,3,3]); expect(seven.months).toEqual(ninety.months); expect(buildAdminOverview(users,[],[],now,-1).period).toBe(30);
  });
  it('places registrations at a UTC month boundary into the correct Manila month', () => {
    const data = buildAdminOverview([account(1,'tenant','2026-07-31T16:00:00Z'),account(2,'owner','2026-07-31T15:59:59Z')],[property(1,'approved','2026-09-30T16:00:00Z')],[],now);
    expect(data.months.find(month => month.key === '2026-08')?.tenants).toBe(1); expect(data.months.find(month => month.key === '2026-07')?.owners).toBe(1); expect(data.months[5].properties).toBe(1);
  });
  it('creates six chronological months across year boundaries', () => {
    expect(buildAdminOverview([],[],[],new Date('2026-01-01T01:00:00Z')).months.map(month => month.key)).toEqual(['2025-08','2025-09','2025-10','2025-11','2025-12','2026-01']);
  });
  it('retains undated records in all-time totals but never invents registration dates', () => {
    const users = [{ ...account(1),created_at:undefined },account(2,'owner','invalid')]; const properties = [{ ...property(1),created_at:undefined }];
    const data = buildAdminOverview(users,properties,[],now); expect(data.totalAccounts).toBe(2); expect(data.totalProperties).toBe(1); expect(data.newAccounts).toBe(0); expect(data.registrationTotal).toBe(0); expect(data.undatedAccounts).toBe(2); expect(data.undatedProperties).toBe(1);
  });
  it('sorts recent records newest-first, limits them to five and never reorders the source arrays', () => {
    const users = Array.from({length:8},(_,i) => account(i+1,'tenant',`2026-10-${String(i+1).padStart(2,'0')}T04:00:00Z`)); const properties = users.map(user => property(user.id,'pending',user.created_at));
    const data = buildAdminOverview(users,properties,[],now); expect(data.recentUsers.map(user => user.id)).toEqual([8,7,6,5,4]); expect(data.recentProperties.map(item => item.id)).toEqual([8,7,6,5,4]); expect(users.map(user => user.id)).toEqual([1,2,3,4,5,6,7,8]); expect(data.newProperties).toBe(8);
  });
  it('keeps pending reviews all-time and never mistakes approved owners or admins for review requests', () => {
    const users = [{ ...account(1,'owner','2020-01-01'),owner_verification_status:'pending' },{ ...account(2,'owner'),owner_verification_status:'approved' },{ ...account(3,'admin'),owner_verification_status:'pending' }];
    const data = buildAdminOverview(users,[property(1,'pending','2020-01-01'),property(2,'approved'),property(3,'suspended')],[],now,7); expect(data.pendingVerifications).toBe(1); expect(data.pendingProperties).toBe(1); expect(data.newOwners).toBe(1); expect(data.newProperties).toBe(2);
  });
  it('accounts for every property and booking status without claiming booking totals are occupancy', () => {
    const data = buildAdminOverview([],[property(1,'approved'),property(2,'pending'),property(3,'suspended'),property(4,'unknown')],['pending','confirmed','checked_in','completed','rejected','cancelled','unknown'].map(status => ({status})),now);
    expect(data.propertyStatuses.map(status => status.count)).toEqual([1,1,1,1]); expect(data.propertyStatuses.reduce((sum,status) => sum+status.percent,0)).toBe(100); expect(data.bookingStatuses.map(status => status.count)).toEqual([1,1,1,1,1,1,1]); expect(data.totalBookings).toBe(7);
  });
  it('renders 100%/0% splits without a false second slice', () => {
    const owners = buildAdminOverview([account(1,'owner')],[],[],now), tenants = buildAdminOverview([account(1)],[],[],now); expect(owners.ownerPercent).toBe(100); expect(owners.tenantPercent).toBe(0); expect(tenants.ownerPercent).toBe(0); expect(tenants.tenantPercent).toBe(100);
  });
});

describe('Admin overview controls and accessible chart content', () => {
  let fixture:ComponentFixture<AdminOverviewComponent>;
  const element = () => fixture.nativeElement as HTMLElement;
  beforeEach(() => { TestBed.configureTestingModule({imports:[AdminOverviewComponent]}); fixture = TestBed.createComponent(AdminOverviewComponent); fixture.componentRef.setInput('now',now); });
  const populate = () => { fixture.componentRef.setInput('sources',ready); fixture.componentRef.setInput('users',[account(1),{ ...account(2,'owner'),owner_verification_status:'pending' }]); fixture.componentRef.setInput('properties',[property(1)]); fixture.detectChanges(); };
  it('shows loading placeholders, not false zero totals or a fake pie chart', () => { fixture.detectChanges(); expect(element().querySelector('.overview-role-pie')).toBeNull(); expect(element().querySelector('.overview-metric strong')?.textContent).toBe('—'); expect(element().textContent).toContain('Loading user registrations'); });
  it('shows the three remaining charts without a booking chart or top-right refresh button', () => { populate(); expect(element().querySelector('.overview-role-pie')?.getAttribute('aria-label')).toContain('Owners: 1 (50%)'); expect(element().querySelectorAll('.overview-growth-month')).toHaveLength(6); expect(element().querySelectorAll('.overview-chart-data tbody tr')).toHaveLength(6); expect(element().textContent).toContain('Admins and guests are excluded'); expect(element().querySelectorAll('.overview-chart-card')).toHaveLength(3); expect(element().querySelector('#overview-booking-status-title')).toBeNull(); expect(element().querySelector('.overview-header button')).toBeNull(); });
  it('shows managers in the metric, role chart, monthly bars and exact values', () => {
    populate();
    fixture.componentRef.setInput('users',[{...account(1,'owner'),account_type:'manager'}]);
    fixture.detectChanges();
    expect(element().querySelector('.overview-metric-icon.managers + div strong')?.textContent).toBe('1');
    expect(element().querySelector('.overview-role-pie')?.getAttribute('aria-label')).toContain('Managers: 1 (100%)');
    expect(element().querySelectorAll('.overview-growth-bars .managers')).toHaveLength(6);
    expect(element().querySelector('.overview-growth-month:last-child')?.getAttribute('aria-label')).toContain('1 new manager,');
    expect(element().querySelector('.overview-chart-data tbody tr:last-child td:nth-child(4)')?.textContent).toBe('1');
  });
  it('updates recent activity when the selected window changes', () => { populate(); fixture.componentRef.setInput('users',[account(1,'tenant','2026-09-25T00:00:00Z')]); fixture.detectChanges(); expect(element().querySelectorAll('.overview-account-record')).toHaveLength(1); const select = element().querySelector('select')!; select.value = '7'; select.dispatchEvent(new Event('change')); fixture.detectChanges(); expect(fixture.componentInstance.periodDays()).toBe(7); expect(element().querySelectorAll('.overview-account-record')).toHaveLength(0); expect(element().textContent).toContain('No new registrations'); });
  it('emits navigation, refresh and full-detail events without changing any record', () => {
    populate(); const component = fixture.componentInstance; const navigate = vi.fn(), refresh = vi.fn(), user = vi.fn(), listing = vi.fn(); component.navigateRequested.subscribe(navigate); component.refreshRequested.subscribe(refresh); component.accountSelected.subscribe(user); component.propertySelected.subscribe(listing);
    element().querySelector<HTMLButtonElement>('.overview-review-owners')!.click(); element().querySelector<HTMLButtonElement>('.overview-account-record')!.click(); element().querySelector<HTMLButtonElement>('.overview-property-record')!.click(); fixture.componentRef.setInput('sources',{...ready,users:'error'}); fixture.detectChanges(); element().querySelector<HTMLButtonElement>('.overview-error button')!.click(); expect(navigate).toHaveBeenCalledWith('pendingOwners'); expect(refresh).toHaveBeenCalledOnce(); expect(user).toHaveBeenCalledWith({ ...account(2,'owner'),owner_verification_status:'pending' }); expect(listing).toHaveBeenCalledWith(property(1));
  });
  it('keeps error retry available but prevents repeated retries while requests are in flight', () => { populate(); fixture.componentRef.setInput('sources',{...ready,users:'error'}); fixture.componentRef.setInput('refreshing',true); fixture.detectChanges(); expect(element().querySelector<HTMLButtonElement>('.overview-error button')?.disabled).toBe(true); expect(element().querySelector('.overview-refresh')).toBeNull(); expect(element().textContent).toContain('Updating live records'); });
  it('reports failed sources and withholds affected charts instead of showing misleading zeroes', () => { populate(); fixture.componentRef.setInput('sources',{ ...ready,users:'error' }); fixture.detectChanges(); expect(element().querySelector('[role="alert"]')?.textContent).toContain('users'); expect(element().querySelector('.overview-role-pie')).toBeNull(); expect(element().querySelector('.overview-metric strong')?.textContent).toBe('—'); expect(element().querySelectorAll('.overview-growth-month')).toHaveLength(0); expect(element().querySelectorAll('.overview-property-record')).toHaveLength(1); });
  it('renders honest empty states once both API requests succeed with empty arrays', () => { fixture.componentRef.setInput('sources',ready); fixture.detectChanges(); expect(element().querySelector('.overview-metric strong')?.textContent).toBe('0'); expect(element().textContent).toContain('No registered accounts yet'); expect(element().textContent).toContain('No property listings yet'); });
});

describe('Admin overview API refresh integration', () => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const navigate = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(now); navigate.mockReset();
    TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]}); dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = account(9,'admin'); dashboard.token = 'admin-token'; http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  const finish = () => { for (const req of http.match(() => true)) req.flush(req.request.url.endsWith('/users') ? [account(1)] : req.request.url.endsWith('/boarding-houses/manage') ? [property(1)] : []); };
  it('loads only user and property data and waits for both analytics sources', () => {
    dashboard.load(); expect(dashboard.adminOverviewRefreshing()).toBe(true); const requests = http.match(() => true); expect(requests.map(req => req.request.url).sort()).toEqual(['http://localhost:5000/api/boarding-houses/manage','http://localhost:5000/api/users']);
    for (const req of requests.filter(req => !req.request.url.endsWith('/users'))) req.flush(req.request.url.endsWith('/boarding-houses/manage') ? [property(1)] : []); expect(dashboard.adminOverviewRefreshing()).toBe(true); expect(dashboard.adminOverviewUpdatedAt()).toBeNull(); requests.find(req => req.request.url.endsWith('/users'))!.flush([account(1)]); expect(dashboard.adminOverviewSources()).toEqual(ready); expect(dashboard.adminOverviewRefreshing()).toBe(false); expect(dashboard.adminOverviewUpdatedAt()).toBe(now.toISOString());
  });
  it('recovers a failed user source without confusing it with an empty database', () => {
    dashboard.load(); for (const req of http.match(() => true)) { if (req.request.url.endsWith('/users')) req.flush({message:'Unavailable'},{status:503,statusText:'Unavailable'}); else req.flush([]); }
    expect(dashboard.adminOverviewSources()).toEqual({...ready,users:'error'}); expect(dashboard.adminOverviewUpdatedAt()).toBeNull(); expect(dashboard.adminOverviewRefreshing()).toBe(false); dashboard.load(); finish(); expect(dashboard.adminOverviewSources()).toEqual(ready); expect(dashboard.users()).toHaveLength(1);
  });
  it('ignores older out-of-order polling responses and keeps the newest registration snapshot', () => {
    dashboard.load(); const old = http.match(() => true); dashboard.load(); finish(); for (const req of old) req.flush([]); expect(dashboard.users()).toHaveLength(1); expect(dashboard.properties()).toHaveLength(1); expect(dashboard.adminOverviewSources()).toEqual(ready);
  });
  it('clears overview readiness on logout and ignores late responses from the previous session', () => {
    dashboard.load(); const old = http.match(() => true); dashboard.token = ''; dashboard.ngOnChanges({token:{currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false}}); for (const req of old) req.flush([]); expect(dashboard.adminOverviewSources()).toEqual({users:'loading',properties:'loading'}); expect(dashboard.adminOverviewUpdatedAt()).toBeNull(); expect(dashboard.adminOverviewRefreshing()).toBe(false);
  });
  it('still displays successful results on connections slower than the polling interval', () => {
    dashboard.load(); const first = http.match(() => true); dashboard.load(); const second = http.match(() => true);
    for (const req of first) req.flush(req.request.url.endsWith('/users') ? [account(1)] : req.request.url.endsWith('/boarding-houses/manage') ? [property(1)] : []);
    expect(dashboard.users()).toHaveLength(1); expect(dashboard.adminOverviewSources()).toEqual(ready); expect(dashboard.adminOverviewRefreshing()).toBe(true);
    for (const req of second) req.flush(req.request.url.endsWith('/users') ? [account(1),account(2)] : []);
    expect(dashboard.users()).toHaveLength(2); expect(dashboard.adminOverviewRefreshing()).toBe(false);
  });
  it('navigates pending-owner reviews with the correct filters instead of inherited stale searches', () => {
    dashboard.userSearchQuery = 'old search'; dashboard.userRoleFilter = 'tenant'; dashboard.userAccountFilter = 'inactive'; dashboard.onAdminOverviewNavigate('pendingOwners'); expect(dashboard.userSearchQuery).toBe(''); expect(dashboard.userRoleFilter).toBe('all'); expect(dashboard.userVerificationFilter).toBe('pending'); expect(dashboard.userAccountFilter).toBe('all'); expect(navigate).toHaveBeenCalledWith([],expect.objectContaining({queryParams:{tab:'users'}}));
    dashboard.onAdminOverviewNavigate('users'); expect(dashboard.userRoleFilter).toBe('all'); expect(dashboard.userVerificationFilter).toBe('all');
  });
  it('keeps owner and tenant dashboards out of the new admin-navigation flow', () => { for (const role of ['owner','tenant'] as const) { dashboard.user = account(1,role); dashboard.onAdminOverviewNavigate('pendingOwners'); } expect(navigate).not.toHaveBeenCalled(); });
  it('limits admin navigation to overview, users and properties while preserving member payments', () => {
    expect(dashboard.nav().map(tab => tab.id)).toEqual(['overview','users','properties','support','reviews','system-logs']);
    dashboard.go('bookings'); expect(navigate.mock.calls.every(call => !call[1].queryParams.tab)).toBe(true); dashboard.go('payments'); expect(navigate.mock.calls.at(-1)?.[1].queryParams).toEqual({});
    for (const role of ['owner','tenant'] as const) { dashboard.user = account(1,role); expect(dashboard.nav().map(tab => tab.id)).toContain('bookings'); expect(dashboard.nav().map(tab => tab.id)).toContain('payments'); dashboard.load(); const requests = http.match(() => true); expect(requests.some(req => req.request.url.endsWith('/bookings'))).toBe(true); expect(requests.some(req => req.request.url.endsWith('/payments'))).toBe(true); for (const req of requests) req.flush([]); }
  });
});
