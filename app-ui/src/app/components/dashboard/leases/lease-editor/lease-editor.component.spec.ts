import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { LeaseEditorComponent } from './lease-editor.component';

describe('Owner lease editor', () => {
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'), close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  let fixture: ComponentFixture<LeaseEditorComponent>, component: LeaseEditorComponent, http: HttpTestingController;
  const lease = { id: 1, booking_id: 11, tenant_id: 2, tenant_name: 'Maria Santos', room_number: '101', boarding_house_name: 'Sunset House', start_date: '2026-01-10', end_date: null, monthly_rate: 1500, deposit_amount: 500, number_of_occupants: 1, capacity: 5, notes: 'Original note', status: 'active', edit_version: 'a'.repeat(32) };
  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [LeaseEditorComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    await TestBed.compileComponents();
    fixture = TestBed.createComponent(LeaseEditorComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('lease', lease); fixture.componentRef.setInput('token', 'owner-token'); fixture.componentRef.setInput('today', '2026-10-24');
    http = TestBed.inject(HttpTestingController); await fixture.whenStable();
  });
  afterEach(() => http.verify());
  it('initializes a stable draft and preserves all non-editable lease identity fields', async () => {
    expect(component.ready()).toBe(true); expect(component.form).toEqual({ rentDueTiming: 'lease_start', rentDueDate: '', monthlyRate: 1500, depositMonths: null, endDate: '', notes: 'Original note' });
    expect(fixture.nativeElement.querySelector('[name="leaseOccupants"]')).toBeNull();
    fixture.componentRef.setInput('lease', { ...lease, monthly_rate: 9999, edit_version: 'b'.repeat(32) }); await fixture.whenStable();
    expect(component.original.edit_version).toBe(lease.edit_version); expect(component.form.monthlyRate).toBe(1500);
    expect(fixture.nativeElement.querySelector('[name="tenantId"]')).toBeNull(); expect(fixture.nativeElement.textContent).toContain('original start date stay fixed');
  });
  it('requires changed, valid fields and an explicit review before any request', () => {
    component.save(); component.review(); expect(component.confirming()).toBe(false); expect(component.error()).toContain('No changes');
    component.form.monthlyRate = 1800; component.review(); expect(component.confirming()).toBe(true);
    expect(component.changes()).toEqual([{ label: 'Monthly rent', before: '₱1,500.00', after: '₱1,800.00' }]);
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('reviews schedule changes, protects a dirty schedule and sends the reviewed choice', () => {
    component.form.rentDueTiming='month_end';expect(component.hasChanges()).toBe(true);
    component.cancel();expect(component.discarding()).toBe(true);component.keepEditing();component.review();
    expect(component.changes()).toContainEqual({label:'Rent due schedule',before:'Day 10 monthly',after:'End of month (last day)'});
    component.save();const request=http.expectOne('http://localhost:5000/api/leases/1');expect(request.request.body.rentDueTiming).toBe('month_end');request.flush({...lease,rent_due_timing:'month_end'});
  });
  it('requires a custom date, reviews its exact value and clears it when choosing a different schedule', async () => {
    component.form.rentDueTiming='custom';component.review();expect(component.confirming()).toBe(false);
    component.form.rentDueDate='2026-01-09';component.review();expect(component.confirming()).toBe(false);
    component.form.rentDueDate='2026-12-25';fixture.changeDetectorRef.markForCheck();await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[name="leaseRentDueDate"]')).not.toBeNull();
    component.review();expect(component.changes().some(change=>change.after.includes('Dec 25, 2026'))).toBe(true);
    component.save();const request=http.expectOne('http://localhost:5000/api/leases/1');expect(request.request.body.rentDueDate).toBe('2026-12-25');request.flush({...lease,rent_due_timing:'custom',rent_due_date:'2026-12-25'});
  });
  it('Back and Cancel never save changes', () => {
    const cancelled = vi.fn(); component.cancelled.subscribe(cancelled); component.form.notes = 'Changed'; component.review(); component.back();
    expect(component.confirming()).toBe(false); expect(component.form.notes).toBe('Changed'); component.cancel(); expect(component.discarding()).toBe(true); expect(cancelled).not.toHaveBeenCalled(); component.discard(); expect(cancelled).toHaveBeenCalledOnce(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('sends only the reviewed snapshot, authenticated and versioned, once', () => {
    const saved = vi.fn(), busy = vi.fn(); component.saved.subscribe(saved); component.busyChange.subscribe(busy);
    component.form.monthlyRate = 1800; component.form.notes = ' New desk '; component.review(); component.form.monthlyRate = 9999;
    component.save(); component.save(); component.cancel(); component.back();
    const request = http.expectOne('http://localhost:5000/api/leases/1'); expect(request.request.method).toBe('PUT'); expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(request.request.body).toEqual({ confirmEdit: true, expectedVersion: lease.edit_version, monthlyRate: 1800, rentDueTiming: 'lease_start', rentDueDate: null, numberOfOccupants: 1, endDate: null, notes: 'New desk' });
    request.flush({ ...lease, monthly_rate: 1800, notes: 'New desk' }); expect(saved).toHaveBeenCalledOnce(); expect(busy.mock.calls).toEqual([[true], [false]]);
  });
  it('retains the reviewed changes and displays backend conflicts without reporting success', async () => {
    const saved = vi.fn(); component.saved.subscribe(saved); component.form.monthlyRate = 1800; component.review(); component.save();
    http.expectOne('http://localhost:5000/api/leases/1').flush({ message: 'This lease changed. Refresh before editing.' }, { status: 409, statusText: 'Conflict' }); await fixture.whenStable();
    expect(component.saving()).toBe(false); expect(component.confirming()).toBe(true); expect(component.error()).toContain('Refresh'); expect(saved).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[role="alert"]').textContent).toContain('Refresh');
  });
  it('validates money and actual calendar dates before review', () => {
    for (const changed of [{ monthlyRate: -1 }, { monthlyRate: 1.001 }, { depositMonths: 3 }, { endDate: '2026-02-30' }, { endDate: '2026-10-24' }, { endDate: 'invalid' }, { notes: 'x'.repeat(3001) }]) {
      component.form = { rentDueTiming: 'lease_start', rentDueDate: '', monthlyRate: 1800, depositMonths: null, endDate: '', notes: '', ...changed }; component.review(); expect(component.confirming()).toBe(false); expect(component.error()).not.toBe('');
    }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('allows unchanged historical occupants even if capacity was reduced', () => { component.original.capacity = 0; component.form.notes = 'Updated'; component.review(); expect(component.confirming()).toBe(true); });
  it('preserves a historical multi-occupant count when correcting other lease terms',()=>{
    component.original.number_of_occupants=3;component.form.notes='Updated';component.review();component.save();
    const request=http.expectOne('http://localhost:5000/api/leases/1');expect(request.request.body.numberOfOccupants).toBe(3);request.flush({...lease,number_of_occupants:3});
  });
  it('protects an ended lease actual end date but allows corrections to rent and notes', async () => {
    fixture.destroy(); fixture = TestBed.createComponent(LeaseEditorComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('lease', { ...lease, status: 'ended', end_date: '2026-10-01' }); fixture.componentRef.setInput('token', 'owner-token'); fixture.componentRef.setInput('today', '2026-10-24'); await fixture.whenStable();
    component.form.notes = 'Corrected';
    expect((fixture.nativeElement.querySelector('[name="leaseEndDate"]') as HTMLInputElement).disabled).toBe(true);
    component.form.endDate = ''; component.review(); expect(component.confirming()).toBe(false);
    component.form.endDate = '2026-10-01'; component.review(); expect(component.confirming()).toBe(true);
  });
  it('requires a fresh version and ignores responses after the session changes', () => {
    component.original.edit_version = ''; component.form.notes = 'New'; component.review(); expect(component.error()).toContain('refresh');
    component.original.edit_version = lease.edit_version; component.review(); component.save(); const saved = vi.fn(); component.saved.subscribe(saved);
    fixture.componentRef.setInput('token', 'another-session'); http.expectOne('http://localhost:5000/api/leases/1').flush({ ...lease, notes: 'New' }); expect(saved).not.toHaveBeenCalled();
  });
  it('Escape returns from confirmation to editing before closing the editor', () => {
    const cancelled = vi.fn(); component.cancelled.subscribe(cancelled); component.form.notes = 'New'; component.review();
    component.onKey(new KeyboardEvent('keydown', { key: 'Escape' })); expect(component.confirming()).toBe(false); expect(cancelled).not.toHaveBeenCalled();
    component.onKey(new KeyboardEvent('keydown', { key: 'Escape' })); expect(component.discarding()).toBe(true); expect(cancelled).not.toHaveBeenCalled(); component.discard(); expect(cancelled).toHaveBeenCalledOnce();
  });
  it('disables review for unchanged values and after reverting each field', async () => {
    const original={...component.form};
    expect(fixture.nativeElement.querySelector('.lease-edit-review').disabled).toBe(true);
    for(const change of [{rentDueTiming:'month_end' as const},{monthlyRate:1800},{depositMonths:2},{endDate:'2027-01-01'},{notes:'New note'}]) {
      Object.assign(component.form,change); fixture.changeDetectorRef.markForCheck(); await fixture.whenStable(); expect(component.hasChanges()).toBe(true); expect(fixture.nativeElement.querySelector('.lease-edit-review').disabled).toBe(false);
      Object.assign(component.form,original); fixture.changeDetectorRef.markForCheck(); await fixture.whenStable(); expect(component.hasChanges()).toBe(false); expect(fixture.nativeElement.querySelector('.lease-edit-review').disabled).toBe(true);
    }
    component.form.notes=' Original note '; expect(component.hasChanges()).toBe(false);
  });
  it('keeps an edited lease intact until discard is explicitly confirmed', async () => {
    const cancelled=vi.fn();component.cancelled.subscribe(cancelled);component.form.notes='Unsaved note';component.cancel();await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.editor-confirmation[open]')).not.toBeNull();
    fixture.nativeElement.querySelector('.editor-keep-editing').click();await fixture.whenStable();expect(component.form.notes).toBe('Unsaved note');expect(cancelled).not.toHaveBeenCalled();
    component.cancel();await fixture.whenStable();fixture.nativeElement.querySelector('.editor-confirm-action').click();expect(cancelled).toHaveBeenCalledOnce();expect(http.match(()=>true)).toHaveLength(0);
  });
  it('closes an untouched lease without a prompt and warns on refresh only for unsaved changes',()=>{
    const cancelled=vi.fn();component.cancelled.subscribe(cancelled);component.cancel();expect(cancelled).toHaveBeenCalledOnce();expect(component.discarding()).toBe(false);
    const clean=new Event('beforeunload',{cancelable:true});component.protectDraft(clean as BeforeUnloadEvent);expect(clean.defaultPrevented).toBe(false);
    component.form.notes='Draft';const dirty=new Event('beforeunload',{cancelable:true});component.protectDraft(dirty as BeforeUnloadEvent);expect(dirty.defaultPrevented).toBe(true);
  });
});
