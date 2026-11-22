import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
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
