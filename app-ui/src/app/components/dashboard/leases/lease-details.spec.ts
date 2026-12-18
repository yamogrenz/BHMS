import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, DeferBlockState } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Compact owner lease details', () => {
  const lease = { id: 1, booking_id: 11, tenant_id: 2, room_id: 3, tenant_name: 'Maria Santos', tenant_email: 'maria@example.com', tenant_phone: '09171234567', room_number: 'Room 101', room_type: 'bedspace', boarding_house_name: 'Sunset House', address_line: 'Main Street', barangay: 'Estancia', municipality: 'Kalibo', province: 'Aklan', start_date: '2026-10-01', end_date: null, monthly_rate: 1500, status: 'active', booking_reference: 'BK-11', booking_status: 'confirmed', notes: 'Please provide a desk.\nFull request details.', number_of_occupants: 2, capacity: 3, property_rules: 'No smoking.\nQuiet hours after 10 PM.', house_rules_accepted: true, deposit_amount: 1500, due_day: 1, current_payment_status: 'paid' };
  beforeEach(async () => {
    HTMLDialogElement.prototype.showModal = function() { this.setAttribute('open', ''); };
    HTMLDialogElement.prototype.close = function() { this.removeAttribute('open'); };
    localStorage.setItem('kalirent:tutorials:v1:7:owner',JSON.stringify({introduced:true,completed:[],steps:{}}));
    TestBed.configureTestingModule({ imports: [DashboardComponent], providers: [provideHttpClient(), provideHttpClientTesting(),
      { provide: Router, useValue: { navigate: vi.fn() } }, { provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap({ tab: 'leases' })) } },
      { provide: MessagingService, useValue: { unreadCount: signal(0), conversations: signal([]), loading: signal(false), inboxError: signal('') } },
    ] });
    await TestBed.compileComponents();
  });
  afterEach(() => TestBed.inject(HttpTestingController).verify());
  const create = (status = 'active') => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user', { id: 7, full_name: 'Owner', email: 'owner@example.com', role: 'owner' });
    fixture.detectChanges(); fixture.componentInstance.viewLease({ ...lease, status }); fixture.detectChanges();
    return fixture;
  };
  it('refreshes the tenant lease from an alert and ignores an older active response', async () => {
    const fixture = TestBed.createComponent(DashboardComponent);
    fixture.componentRef.setInput('user', {id: 2, full_name: 'Maria', email: 'test@example.com', role: 'tenant'});
    fixture.detectChanges();
    const dashboard = fixture.componentInstance;
    const http = TestBed.inject(HttpTestingController);
    const other = {...lease, id: 2, booking_id: 12, monthly_rate: 900};
    dashboard.token = 'tenant-test-session';
    dashboard.leases.set([lease, other]);
    dashboard.load(new Set(['leases']));
    const stale = http.expectOne(req => req.url.endsWith('/leases'));
    dashboard.openDashboardAlert({id: 77, message: 'Your owner ended your lease', createdAt: new Date().toISOString(),
      target:{type:'lease', recordId:1}});
    expect(dashboard.requestedTenantLease()).toBeNull();
    const ended = {...lease, status:'ended', end_date:'2026-12-17', current_payment_status:'not_due',
      settlement:{rent_cents:0,utility_cents:0,balance_cents:0,pending_cents:0,verified_cents:150000}};
    http.expectOne(req => req.url.endsWith('/leases')).flush([ended, other]);
    for (const path of ['/bookings','/payments','/payments/reminders']) http.expectOne(req => req.url.endsWith(path)).flush([]);
    stale.flush([lease,other]);
    expect(dashboard.requestedTenantLease()?.id).toBe(1);
    expect(dashboard.leases().map(item => item.status)).toEqual(['ended','active']);
    fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.tenant-lease-dialog')?.textContent).toContain('Ended · Settled');
    expect(root.querySelector('.lease-summary-active strong')?.textContent).toBe('1');
    expect(root.querySelector('.lease-summary')?.textContent).toContain('900.00');
    expect(root.querySelector('.tenant-lease-dialog .pay-rent')).toBeNull();
    root.querySelector<HTMLButtonElement>('.lease-close')!.click();
    expect(dashboard.requestedTenantLease()).toBeNull();
    fixture.destroy();
  });
  it('organizes every existing lease detail into a compact identity, metrics and labelled information sections', () => {
    const fixture = create(), root = fixture.nativeElement as HTMLElement;
    const dialog = root.querySelector('.lease-details-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog'); expect(dialog.getAttribute('aria-labelledby')).toBe('lease-details-title');
    expect(dialog.querySelector('.lease-tenant-email')?.textContent).toBe(lease.tenant_email);
    expect(dialog.querySelectorAll('.lease-key-metrics > div')).toHaveLength(3);
    expect(dialog.querySelectorAll('.lease-info-columns .lease-detail-section')).toHaveLength(2);
    for (const text of [lease.tenant_name, lease.tenant_phone, lease.room_number, lease.boarding_house_name, 'Main Street', 'Estancia', 'Kalibo', 'Aklan', '1,500.00', 'Open ended', 'BK-11', 'Confirmed', '2 / 3 people', 'Accepted with booking', lease.notes, lease.property_rules, 'Linked payments', 'Received', 'Pending']) expect(dialog.textContent).toContain(text);
    expect(dialog.querySelector('.lease-delete-trigger')).toBeNull(); expect(dialog.querySelector('.lease-end-trigger')).not.toBeNull(); fixture.destroy();
  });
  it('offers archive on ended leases with a focused, reversible confirmation', () => {
    const fixture = create('ended'), root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.lease-archive-trigger')!.click(); fixture.detectChanges();
    const confirmation = root.querySelector('app-action-confirmation')!;
    expect(confirmation.textContent).toContain('Archive this ended lease?'); expect(confirmation.textContent).toContain('restore it later');
    expect(root.querySelector('.lease-end-trigger')).toBeNull();
    root.querySelector<HTMLButtonElement>('.action-cancel')!.click(); fixture.detectChanges();
    expect(root.querySelector('app-action-confirmation')).toBeNull(); expect(root.querySelector('.lease-details-modal')).not.toBeNull(); fixture.destroy();
  });
  it('removes the footer Close action while preserving the top-right close control', () => {
    const fixture = create('ended'), root = fixture.nativeElement as HTMLElement;
    const footerButtons = [...root.querySelectorAll<HTMLButtonElement>('.lease-details-footer button')];
    expect(footerButtons.map(button => button.textContent?.trim())).toEqual(['View payments', 'Edit lease', 'Reactivate lease', 'Archive lease']);
    expect(root.querySelector('header .lease-message-icon')?.getAttribute('aria-label')).toBe('Message tenant');
    root.querySelector<HTMLButtonElement>('.lease-details-close')!.click(); fixture.detectChanges();
    expect(root.querySelector('.lease-details-modal')).toBeNull(); fixture.destroy();
  });
  it('previews unpaid rent before the selected end date plus issued utilities', () => {
    const fixture = create(), dashboard = fixture.componentInstance;
    dashboard.viewLease({...lease, settlement:{rent_cents:300000, utility_cents:8000, pending_cents:8000, verified_cents:0, balance_cents:308000,
      rent_lines:[{due:'2026-10-01',amount_cents:150000},{due:'2026-11-01',amount_cents:150000}]}});
    vi.spyOn(dashboard, 'leaseToday').mockReturnValue('2026-11-02');
    dashboard.requestLeaseEnd(); fixture.detectChanges();
    const preview = () => fixture.nativeElement.querySelector('.lease-end-confirmation').textContent;
    expect(preview()).toContain('3,080.00');
    dashboard.leaseEndDateInput='2026-11-01'; fixture.changeDetectorRef.markForCheck(); fixture.detectChanges();
    expect(preview()).toContain('1,580.00'); fixture.destroy();
  });
  it('shows a clear confirmation before ending and never saves when Keep lease is pressed', () => {
    const fixture = create(), root = fixture.nativeElement as HTMLElement;
    root.querySelector<HTMLButtonElement>('.lease-end-trigger')!.click(); fixture.detectChanges();
    const confirmation = root.querySelector('.lease-end-confirmation')!;
    expect(confirmation.textContent).toContain('End this lease?');
    expect(confirmation.textContent).toContain('Maria Santos'); expect(confirmation.textContent).toContain('history will be kept');
    expect(TestBed.inject(HttpTestingController).match(() => true)).toHaveLength(0);
    root.querySelector<HTMLButtonElement>('.lease-end-cancel')!.click(); fixture.detectChanges();
    expect(root.querySelector('.lease-end-confirmation')).toBeNull(); expect(fixture.componentInstance.selectedLease()?.status).toBe('active'); fixture.destroy();
  });
  it('does not offer deletion for cancelled records', () => {
    const fixture = create('cancelled'); expect(fixture.nativeElement.querySelector('.lease-delete-trigger')).toBeNull(); fixture.destroy();
  });
  it('keeps archive errors visible and prevents double-submit or dismissal while saving', () => {
    const fixture = create('ended'), dashboard = fixture.componentInstance, root = fixture.nativeElement as HTMLElement;
    dashboard.token = 'owner-token'; dashboard.requestLeaseArchive(); dashboard.confirmLeaseArchive(); fixture.detectChanges();
    expect(root.querySelector('.lease-details-modal')?.getAttribute('aria-busy')).toBe('true');
    expect(root.querySelector<HTMLButtonElement>('.lease-details-close')?.disabled).toBe(true);
    expect(root.querySelector<HTMLButtonElement>('.action-confirm')?.disabled).toBe(true);
    dashboard.confirmLeaseArchive();
    TestBed.inject(HttpTestingController).expectOne(req => req.url.endsWith('/leases/1/archive')).flush({ message: 'Archive blocked. History preserved.' }, { status: 500, statusText: 'Error' }); fixture.detectChanges();
    expect(root.querySelector('app-action-confirmation [role="alert"]')?.textContent).toContain('History preserved');
    expect(root.querySelector<HTMLButtonElement>('.action-cancel')?.disabled).toBe(false); fixture.destroy();
  });
  it('shows fixed-term and missing-data fallbacks without hiding written notes', () => {
    const fixture = create(); fixture.componentInstance.viewLease({ ...lease, end_date: '2027-01-01', tenant_phone: '', property_rules: '', notes: '' }); fixture.detectChanges();
    const text = fixture.nativeElement.querySelector('.lease-details-modal').textContent;
    for (const fallback of ['Fixed term', 'Not provided', 'No additional requests.', 'No property rules have been provided.']) expect(text).toContain(fallback); fixture.destroy();
  });
});
