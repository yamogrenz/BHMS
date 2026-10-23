import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LeaseReactivateComponent } from './lease-reactivate.component';

describe('Lease reactivation confirmation', () => {
  let fixture: ComponentFixture<LeaseReactivateComponent>, component: LeaseReactivateComponent, http: HttpTestingController;
  const lease = { id: 1, booking_id: 11, tenant_name: 'Maria Santos', room_number: '101', boarding_house_name: 'Sunset House', start_date: '2026-01-10', monthly_rate: 1500, status: 'ended' };
  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [LeaseReactivateComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    fixture = TestBed.createComponent(LeaseReactivateComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('lease', lease); fixture.componentRef.setInput('token', 'owner-token'); fixture.componentRef.setInput('today', '2026-10-23');
    http = TestBed.inject(HttpTestingController); await fixture.whenStable();
  });
  afterEach(() => http.verify());
  it('explains the effect, keeps the next-day minimum, and requires an explicit action', () => {
    expect(fixture.nativeElement.textContent).toContain('No payment is charged'); expect(component.tomorrow()).toBe('2026-10-24');
    const cancelled = vi.fn(); component.cancelled.subscribe(cancelled); fixture.nativeElement.querySelector('.lease-reactivate-cancel').click(); expect(cancelled).toHaveBeenCalledOnce();
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('rejects invalid and non-future dates locally', () => {
    for (const value of ['2026-02-30', 'bad', '2026-10-23', '2026-10-22']) { component.endDate = value; component.confirm(); expect(component.error()).toContain('future end date'); }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('submits a single confirmed request, preserving open-ended dates and original rent', () => {
    const restored = vi.fn(), busy = vi.fn(); component.restored.subscribe(restored); component.busyChange.subscribe(busy);
    component.confirm(); component.confirm(); const request = http.expectOne('http://localhost:5000/api/leases/1/reactivate');
    expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token'); expect(request.request.body).toEqual({ confirmReactivation: true, endDate: null });
    request.flush({ ...lease, status: 'active', end_date: null }); expect(restored).toHaveBeenCalledWith({ ...lease, status: 'active', end_date: null }); expect(busy.mock.calls).toEqual([[true], [false]]);
  });
  it('uses the chosen future end date and keeps conflict errors available for correction', () => {
    component.endDate = '2026-12-31'; component.confirm();
    const request = http.expectOne('http://localhost:5000/api/leases/1/reactivate'); expect(request.request.body.endDate).toBe('2026-12-31');
    request.flush({ message: 'Room has a conflicting booking.' }, { status: 409, statusText: 'Conflict' }); expect(component.error()).toContain('conflicting booking'); expect(component.saving()).toBe(false);
  });
  it('does not restore a changed authenticated session or an already active lease', () => {
    const restored = vi.fn(); component.restored.subscribe(restored); component.confirm(); const request = http.expectOne('http://localhost:5000/api/leases/1/reactivate');
    fixture.componentRef.setInput('token', 'another-session'); request.flush({ ...lease, status: 'active' }); expect(restored).not.toHaveBeenCalled();
  });
  it('does not submit for an already active record', () => { fixture.componentRef.setInput('lease', { ...lease, status: 'active' }); component.confirm(); expect(http.match(() => true)).toHaveLength(0); });
});
