import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OwnerLeasesComponent } from './owner-leases.component';

describe('Owner leases list and manual creation', () => {
  let fixture: ComponentFixture<OwnerLeasesComponent>;
  let component: OwnerLeasesComponent;
  let http: HttpTestingController;
  const lease = { id: 1, tenant_name: 'Maria Santos', tenant_email: 'maria@example.com', room_number: '101', room_type: 'bedspace', boarding_house_name: 'Sunset House', start_date: '2026-10-10', monthly_rate: 1500, status: 'active', due_day: 10, current_payment_status: 'paid', billing_month: '2026-10', booking_reference: 'BK-1' };
  beforeEach(async () => {
    TestBed.configureTestingModule({ imports: [OwnerLeasesComponent], providers: [provideHttpClient(), provideHttpClientTesting()] });
    fixture = TestBed.createComponent(OwnerLeasesComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('leases', [lease]); fixture.componentRef.setInput('token', 'owner-token');
    fixture.componentRef.setInput('properties', [{ id: 1, name: 'Sunset House', status: 'approved', rules: 'No smoking.' }, { id: 2, name: 'Pending House', status: 'pending' }]);
    fixture.componentRef.setInput('rooms', [{ id: 3, room_number: '101', room_type: 'bedspace', boarding_house_id: 1, boarding_house_name: 'Sunset House', capacity: 5, available_slots: 4, leased_occupants: 1, monthly_rate: 1500, status: 'available' }, { id: 4, room_number: '102', boarding_house_id: 2, capacity: 1, available_slots: 1, monthly_rate: 2000, status: 'available' }, { id: 5, room_number: '103', boarding_house_id: 1, capacity: 1, available_slots: 1, monthly_rate: 2000, status: 'maintenance' }]);
    http = TestBed.inject(HttpTestingController); await fixture.whenStable();
  });
  afterEach(() => http.verify());
  function fill(): void {
    component.leaseEditor().tenantEmail = ' maria@example.com '; component.leaseEditor().roomId = '3'; component.leaseEditor().selectRoom();
    component.leaseEditor().rentDueTiming = 'lease_start'; component.leaseEditor().startDate = '2026-10-10'; component.leaseEditor().termsConfirmed = true;
  }
  it('requires an explicit schedule and a valid custom date, with a first due preview', async () => {
    component.leaseEditor().openEditor(new Event('click')); await fixture.whenStable(); fill(); component.leaseEditor().rentDueTiming='';
    component.leaseEditor().save(); expect(http.match(()=>true)).toHaveLength(0);
    const select=fixture.nativeElement.querySelector('[name="rentDueTiming"]') as HTMLSelectElement;
    expect([...select.options].map(option=>option.value)).toEqual(['','lease_start','after_first_month','custom']);
    component.leaseEditor().rentDueTiming='lease_start';expect(component.leaseEditor().firstDueDate()).toBe('2026-10-10');
    component.leaseEditor().rentDueTiming='after_first_month';expect(component.leaseEditor().firstDueDate()).toBe('2026-11-10');
    component.leaseEditor().rentDueTiming='custom';component.leaseEditor().save();expect(http.match(()=>true)).toHaveLength(0);
    component.leaseEditor().customRentDueDate='2026-10-09';component.leaseEditor().save();expect(http.match(()=>true)).toHaveLength(0);
    component.leaseEditor().customRentDueDate='2026-11-25';fixture.changeDetectorRef.markForCheck();await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[name="rentDueDate"]')).not.toBeNull();expect(component.leaseEditor().firstDueDate()).toBe('2026-11-25');
    component.leaseEditor().save();const request=http.expectOne('http://localhost:5000/api/leases');expect(request.request.body.rentDueTiming).toBe('custom');expect(request.request.body.rentDueDate).toBe('2026-11-25');request.flush({...lease,rent_due_timing:'custom',rent_due_date:'2026-11-25'});
    component.leaseEditor().openEditor(new Event('click'));expect(component.leaseEditor().rentDueTiming).toBe('');expect(component.leaseEditor().customRentDueDate).toBe('');
  });
  it('sets a separate first rent date for tenants who already live in the property', async () => {
    component.leaseEditor().openEditor(new Event('click'));
    await fixture.whenStable();
    fill();
    const root = fixture.nativeElement as HTMLElement;
    const mode = root.querySelector<HTMLSelectElement>('[name="tenancyType"]')!;
    mode.selectedIndex = 1;
    mode.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(root.querySelector('[name="rentDueTiming"]')).toBeNull();
    expect(root.textContent).toContain('Original lease start date');
    expect(root.textContent).toContain('First rent date to bill in KALIrent');
    expect(root.querySelector('app-upfront-costs')).toBeNull();
    expect(component.leaseEditor().termsConfirmed).toBe(false);

    component.leaseEditor().startDate = '2020-08-01';
    component.leaseEditor().termsConfirmed = true;
    component.leaseEditor().save();
    http.expectNone('http://localhost:5000/api/leases');

    component.leaseEditor().customRentDueDate = '2020-12-01';
    expect(component.leaseEditor().firstDueDate()).toBe('2020-12-01');
    component.leaseEditor().save();
    const request = http.expectOne('http://localhost:5000/api/leases');
    expect(request.request.body).toMatchObject({
      existingTenancy: true,
      startDate: '2020-08-01',
      rentDueTiming: 'custom',
      rentDueDate: '2020-12-01',
    });
    request.flush({ ...lease, start_date: '2020-08-01', first_rent_due_date: '2020-12-01' });
    component.leaseEditor().openEditor(new Event('click'));
    expect(component.leaseEditor().existingTenancy).toBe(false);
    expect(component.leaseEditor().customRentDueDate).toBe('');
  });

  it('shows action feedback outside the card layout with an accessible dismiss button', async () => {
    component.showSuccess('Lease added successfully.'); await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement, toast=root.querySelector('.lease-feedback')!;
    expect(toast.querySelector('[role=status]')?.textContent).toBe('Lease added successfully.');
    expect(toast.closest('.owner-leases-card')).toBeNull();
    expect(root.querySelector('.owner-leases-card>.lease-success')).toBeNull();
    expect(root.querySelector('.owner-leases-card>.lease-invitation-notice')).toBeNull();
    toast.querySelector<HTMLButtonElement>('[aria-label="Close notification"]')!.click();await fixture.whenStable();expect(root.querySelector('.lease-feedback')).toBeNull();
  });
  it('auto-dismisses success after ten seconds, resets its timer and cleans up on destruction', () => {
    vi.useFakeTimers();
    try {
      component.showSuccess('Lease added.');vi.advanceTimersByTime(9000);expect(component.success()).toBe('Lease added.');
      component.showSuccess('Invitation sent.');vi.advanceTimersByTime(9000);expect(component.success()).toBe('Invitation sent.');
      vi.advanceTimersByTime(1000);expect(component.success()).toBe('');
      component.showSuccess('Another lease added.');expect(vi.getTimerCount()).toBe(1);fixture.destroy();expect(vi.getTimerCount()).toBe(0);
    } finally {vi.useRealTimers();}
  });
  it('allows immediate X-button dismissal of email-delivery warnings', async () => {
    component.showSuccess('Lease saved.');component.deliveryWarning.set('Invitation could not be sent. Do not create another lease.');await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.lease-feedback-warning [role=alert]')?.textContent).toContain('Do not create another lease');
    component.success.set('');await fixture.whenStable();expect(root.querySelector('.lease-feedback [role=alert]')).not.toBeNull();
    root.querySelector<HTMLButtonElement>('.lease-feedback-close')!.click();await fixture.whenStable();expect(component.deliveryWarning()).toBe('');expect(root.querySelector('.lease-feedback')).toBeNull();
  });
  it('automatically dismisses delivery warnings after ten seconds too',()=>{
    vi.useFakeTimers();try{component.deliveryWarning.set('Invitation could not be sent.');vi.advanceTimersByTime(9999);expect(component.deliveryWarning()).toContain('could not be sent');vi.advanceTimersByTime(1);expect(component.deliveryWarning()).toBe('');}finally{vi.useRealTimers();}
  });
  it('emphasizes the room, tenant, payment schedule and real current-month status', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.card-heading .dashboard-add-button')?.textContent).toContain('Add lease');
    const cells = root.querySelectorAll('tbody tr:first-child td');
    expect(cells[0].querySelector('strong')?.textContent).toBe('Maria Santos');
    expect(cells[1].querySelector('strong')?.textContent).toBe('Bedspace 101');
    expect(cells[1].querySelector('small')?.textContent).toBe('Sunset House');
    expect(cells[3].classList.contains('lease-amount')).toBe(true);
    expect(cells[4].textContent).toContain('Every 10th');
    expect(cells[5].querySelector('[data-state="paid"]')?.textContent).toBe('Paid');
    expect(cells[6].querySelector('[data-state="active"]')?.textContent).toBe('Active');
    expect(cells[7].querySelector('button')).toBeNull();
    expect(root.querySelector('.lease-view-button')).toBeNull();
    expect(component.dueLabel(21)).toBe('Every 21st'); expect(component.dueLabel(11)).toBe('Every 11th');
    expect(component.roomName({ room_number: 'Room 101' })).toBe('Room 101');
    expect(component.paymentLabel({ ...lease, current_payment_status: undefined })).toBe('Not available');
  });
  it('filters by tenant, room, reference, property and status, with reset', () => {
    for (const query of ['MARIA', '101', 'BK-1']) { component.search.set(query); expect(component.filtered()).toHaveLength(1); }
    component.property.set('Other'); expect(component.filtered()).toHaveLength(0); component.reset();
    component.status.set('ended'); expect(component.filtered()).toHaveLength(0); component.reset();
    component.roomFilter.set('id:unknown'); expect(component.filtered()).toHaveLength(0); component.reset(); expect(component.filtered()).toHaveLength(1);
  });
  it('replaces both date fields with a room dropdown populated from lease records', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('.lease-filter-bar input[type="date"]')).toBeNull();
    const select = root.querySelector<HTMLSelectElement>('[name="lease-room-filter"]')!;
    expect(select.options[0].text).toBe('All rooms');
    expect([...select.options].map(option => option.text)).toContain('Bedspace 101 · Sunset House');
  });
  it('keeps same-named rooms in different properties separate and deduplicates repeated leases', () => {
    fixture.componentRef.setInput('leases', [{ ...lease, room_id: 3 }, { ...lease, id: 2, room_id: 4, boarding_house_name: 'Second House' }, { ...lease, id: 3, room_id: 3, status: 'ended' }]);
    expect(component.roomOptions()).toHaveLength(2);
    component.roomFilter.set('id:3'); expect(component.filtered().map(record => record.id)).toEqual([1, 3]);
    component.status.set('active'); expect(component.filtered().map(record => record.id)).toEqual([1]);
    expect(component.summary()).toContain('Bedspace 101 · Sunset House');
    component.setProperty('Second House'); expect(component.roomFilter()).toBe('all'); expect(component.roomOptions()).toHaveLength(1);
    expect(component.filtered().map(record => record.id)).toEqual([2]);
    component.roomFilter.set('id:4'); component.setProperty('all'); expect(component.roomFilter()).toBe('id:4');
    component.reset(); expect(component.roomFilter()).toBe('all'); expect(component.filtered()).toHaveLength(3);
  });
  it('supports historical room records without IDs and sorts room names naturally', () => {
    fixture.componentRef.setInput('leases', [{ ...lease, room_type: 'single', room_number: '10' }, { ...lease, id: 2, room_type: 'single', room_number: '2' }, { ...lease, id: 3, room_type: 'single', room_number: '2', boarding_house_name: 'Second House' }]);
    expect(component.roomOptions().map(option => option.label)).toEqual(['Room 2 · Second House', 'Room 2 · Sunset House', 'Room 10 · Sunset House']);
    component.roomFilter.set(component.roomKey(component.leases()[1])); expect(component.filtered().map(record => record.id)).toEqual([2]);
  });
  it('applies the room dropdown through the rendered form control', async () => {
    fixture.componentRef.setInput('leases', [{ ...lease, room_id: 3 }, { ...lease, id: 2, room_id: 4, room_number: '102' }]); await fixture.whenStable();
    const select = fixture.nativeElement.querySelector('[name="lease-room-filter"]') as HTMLSelectElement;
    select.value = 'id:4'; select.dispatchEvent(new Event('change', { bubbles: true })); await fixture.whenStable();
    expect(component.filtered().map(record => record.id)).toEqual([2]);
    expect(fixture.nativeElement.querySelectorAll('tbody .lease-record')).toHaveLength(1);
  });
  it('opens desktop and mobile records by click or keyboard without a details button', () => {
    const selected = vi.fn(); component.recordSelected.subscribe(selected);
    const row = fixture.nativeElement.querySelector('tr.lease-record') as HTMLElement;
    row.click(); expect(selected).toHaveBeenCalledTimes(1);
    row.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); expect(selected).toHaveBeenCalledTimes(2);
    const card = fixture.nativeElement.querySelector('.lease-mobile-card') as HTMLElement;
    card.click(); expect(selected).toHaveBeenCalledTimes(3);
    card.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true })); expect(selected).toHaveBeenCalledTimes(4);
    expect(fixture.nativeElement.querySelector('.lease-view-button')).toBeNull();
  });
  it('limits room options to available rooms in the owner’s approved properties', () => {
    expect(component.leaseEditor().availableRooms().map(room => room.id)).toEqual([3]); fill();
    expect(component.leaseEditor().monthlyRate).toBe(1500); expect(component.leaseEditor().propertyRules()).toBe('No smoking.');
  });
  it('hides full and unknown-capacity rooms while keeping partial rooms selectable',async()=>{
    const base={boarding_house_id:1,boarding_house_name:'Sunset House',capacity:5,monthly_rate:1500,status:'available'};
    fixture.componentRef.setInput('rooms',[
      {...base,id:3,room_number:'101',available_slots:2,leased_occupants:3},
      {...base,id:6,room_number:'102',available_slots:0,leased_occupants:5},
      {...base,id:7,room_number:'103',leased_occupants:4},
      {...base,id:8,room_number:'104'},
    ]);
    component.leaseEditor().openEditor(new Event('click'));await fixture.whenStable();
    expect(component.leaseEditor().availableRooms().map(room=>room.id)).toEqual([3,7]);
    const select=fixture.nativeElement.querySelector('[name="roomId"]') as HTMLSelectElement;
    expect([...select.options].map(option=>option.value)).toEqual(['','3','7']);
    select.value='3';select.dispatchEvent(new Event('change',{bubbles:true}));await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.lease-single-tenant small')?.textContent.replace(/\s+/g,' ')).toContain('Capacity: 2 / 5 slots available');
  });
  it('updates capacity and refuses a stale room selection if its last slot fills',async()=>{
    component.leaseEditor().openEditor(new Event('click'));await fixture.whenStable();fill();
    const original=component.rooms()[0];fixture.componentRef.setInput('rooms',[{...original,available_slots:1}]);await fixture.whenStable();
    expect(component.leaseEditor().capacityLabel(component.leaseEditor().availableRooms()[0])).toBe('1 / 5');
    fixture.componentRef.setInput('rooms',[{...original,available_slots:0}]);await fixture.whenStable();
    expect(component.leaseEditor().availableRooms()).toHaveLength(0);expect(component.leaseEditor().selectedRoom()).toBeUndefined();component.leaseEditor().save();
    expect(http.match(request=>request.method==='POST')).toHaveLength(0);expect(component.leaseEditor().error()).toContain('required fields');
  });
  it('groups the compact add form without losing fields, rules, consent or dialog guidance', async () => {
    (fixture.nativeElement.querySelector('.dashboard-add-button') as HTMLButtonElement).click(); await fixture.whenStable();
    const form=fixture.nativeElement.querySelector('.lease-create-form') as HTMLFormElement;
    expect(form.getAttribute('aria-describedby')).toBe('add-lease-description');
    expect(form.querySelector('#add-lease-description')?.textContent).toContain('No payment');
    expect(form.querySelectorAll('.lease-create-sections > fieldset')).toHaveLength(2);
    for(const name of ['tenantEmail','roomId','startDate','endDate','rentDueTiming','monthlyRate','depositMonths','notes','termsConfirmed'])expect(form.querySelector(`[name="${name}"]`)).not.toBeNull();
    expect(form.querySelector('[name="occupants"]')).toBeNull();expect(form.textContent).toContain('1 tenant per lease');
    expect(form.querySelector('[name="notes"]')?.getAttribute('maxlength')).toBe('3000');
    expect(form.querySelector('.lease-create-review [name="termsConfirmed"]')?.hasAttribute('required')).toBe(true);
    const room=form.querySelector<HTMLSelectElement>('[name="roomId"]')!;room.value='3';room.dispatchEvent(new Event('change',{bubbles:true}));await fixture.whenStable();
    expect(form.querySelector('.lease-create-tenant details')?.textContent).toContain('No smoking.');
    expect(form.querySelector('footer [type="submit"]')?.textContent?.trim()).toBe('Create lease');
  });
  it('shows archive actions only on ended records and emits confirmation without opening details twice', async () => {
    const archived = vi.fn(), selected = vi.fn(); component.archiveRequested.subscribe(archived); component.recordSelected.subscribe(selected);
    expect(fixture.nativeElement.querySelector('.lease-archive-button')).toBeNull();
    fixture.componentRef.setInput('leases', [{ ...lease, status: 'ended' }]); await fixture.whenStable();
    const buttons = fixture.nativeElement.querySelectorAll('.lease-archive-button'); expect(buttons.length).toBe(2);
    expect(fixture.nativeElement.querySelector('.lease-view-button')).toBeNull();
    expect(buttons[0].getAttribute('title')).toBe('Archive ended lease'); expect(buttons[0].getAttribute('aria-label')).toBe('Archive ended lease 1');
    buttons[0].click(); expect(archived).toHaveBeenCalledTimes(1); expect(selected).not.toHaveBeenCalled();
  });
  it('separates archived records, preserves summary totals, and offers Restore', async () => {
    const ended={...lease,id:2,status:'ended',owner_archived_at:'2026-11-22T01:00:00Z'};
    fixture.componentRef.setInput('leases',[lease,ended]);await fixture.whenStable();
    expect(component.filtered().map(record=>record.id)).toEqual([1]);expect(component.archivedCount()).toBe(1);expect(component.activeMonthlyRent()).toBe(1500);
    const tabs=fixture.nativeElement.querySelectorAll('.lease-archive-tabs button');tabs[1].click();await fixture.whenStable();
    expect(component.filtered().map(record=>record.id)).toEqual([2]);expect(component.activeMonthlyRent()).toBe(1500);
    expect(fixture.nativeElement.querySelector('.lease-archive-button')?.textContent.trim()).toBe('Restore');
    expect(fixture.nativeElement.querySelector('.lease-delete-button')).toBeNull();
    const restore=vi.fn();component.archiveRequested.subscribe(restore);fixture.nativeElement.querySelector('.lease-archive-button').click();expect(restore.mock.calls[0][0].lease).toEqual(ended);
    tabs[0].click();await fixture.whenStable();expect(component.filtered().map(record=>record.id)).toEqual([1]);
  });
  it('creates one linked lease and requests a dashboard refresh, without fabricating payment', async () => {
    const created = vi.fn(); component.created.subscribe(created);
    (fixture.nativeElement.querySelector('.dashboard-add-button') as HTMLButtonElement).click(); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('[role="dialog"]')).not.toBeNull(); fill();
    component.leaseEditor().save(); component.leaseEditor().save(); component.leaseEditor().closeEditor(); expect(component.leaseEditor().editorOpen()).toBe(true);
    const request = http.expectOne('http://localhost:5000/api/leases'); expect(request.request.method).toBe('POST');
    expect(request.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(request.request.body).toEqual({ roomId: 3, tenantEmail: 'maria@example.com', startDate: '2026-10-10', endDate: null, monthlyRate: 1500, depositMonths: 0, numberOfOccupants: 1, notes: '', termsConfirmed: true, rentDueTiming: 'lease_start', rentDueDate: null });
    request.flush(lease); expect(created).toHaveBeenCalledWith(lease); expect(component.leaseEditor().editorOpen()).toBe(false); expect(component.success()).toContain('Lease added');
  });
  it('does not submit missing consent or non-increasing dates', () => {
    fill(); component.leaseEditor().termsConfirmed = false; component.leaseEditor().save();
    fill(); component.leaseEditor().endDate = component.leaseEditor().startDate; component.leaseEditor().save();
    expect(http.match(() => true)).toHaveLength(0); expect(component.leaseEditor().error()).toContain('required fields');
  });
  it('retains the form and server conflict error for correction and safe retry', () => {
    component.leaseEditor().openEditor(new Event('click')); fill(); component.leaseEditor().save();
    http.expectOne('http://localhost:5000/api/leases').flush({ message: 'Room already has a lease.' }, { status: 409, statusText: 'Conflict' });
    expect(component.leaseEditor().error()).toBe('Room already has a lease.'); expect(component.leaseEditor().saving()).toBe(false); expect(component.leaseEditor().editorOpen()).toBe(true); expect(component.leaseEditor().tenantEmail).toContain('maria');
    component.leaseEditor().save(); http.expectOne('http://localhost:5000/api/leases').flush(lease); expect(component.leaseEditor().editorOpen()).toBe(false);
  });
  it('restores focus on cancel and ignores a late response after the session changes', async () => {
    const trigger = fixture.nativeElement.querySelector('.dashboard-add-button') as HTMLButtonElement;
    trigger.click(); await fixture.whenStable(); component.leaseEditor().closeEditor(); await fixture.whenStable(); expect(document.activeElement).toBe(trigger);
    trigger.click(); await fixture.whenStable(); fill(); const created = vi.fn(); component.created.subscribe(created); component.leaseEditor().save();
    const request = http.expectOne('http://localhost:5000/api/leases'); fixture.componentRef.setInput('token', 'another-session');
    request.flush(lease); expect(created).not.toHaveBeenCalled(); expect(component.leaseEditor().editorOpen()).toBe(false);
  });
  it('turns an unregistered email into a helpful invitation notice without blocking lease creation',async()=>{
    component.leaseEditor().openEditor(new Event('click'));fill();component.leaseEditor().checkTenantEmail();
    http.expectOne(request=>request.url.endsWith('/tenant-status')).flush({status:'invitation',emailConfigured:true});await fixture.whenStable();
    const notice=fixture.nativeElement.querySelector('.lease-editor .lease-invitation-notice') as HTMLElement;
    expect(notice.textContent).toContain('temporary profile');expect(notice.getAttribute('role')).toBe('status');
    component.leaseEditor().save();http.expectOne('http://localhost:5000/api/leases').flush({...lease,status:'pending_verification',invitation:{delivery_status:'sent'}});
    expect(component.success()).toContain('invitation was sent');expect(component.leaseEditor().error()).toBe('');expect(component.leaseEditor().editorOpen()).toBe(false);
  });
  it('reports an email failure as a saved pending lease, never as a failed creation',()=>{
    fill();component.leaseEditor().save();http.expectOne('http://localhost:5000/api/leases').flush({...lease,status:'pending_verification',invitation:{delivery_status:'failed'}});
    expect(component.success()).toContain('Lease saved');expect(component.deliveryWarning()).toContain('Do not create another lease');expect(component.leaseEditor().error()).toBe('');
  });
  it('ignores stale email lookups after the email changes',()=>{
    component.leaseEditor().tenantEmail='old@example.com';component.leaseEditor().checkTenantEmail();const request=http.expectOne(req=>req.url.endsWith('/tenant-status'));
    component.leaseEditor().tenantEmail='new@example.com';component.leaseEditor().tenantEmailChanged();request.flush({status:'registered',emailConfigured:true});expect(component.leaseEditor().tenantLookup()).toBeNull();expect(component.leaseEditor().checkingTenant()).toBe(false);
  });
  it('resends one invitation without creating another lease',()=>{
    const pending={...lease,status:'pending_verification'};component.resendInvitation(pending,new Event('click'));component.resendInvitation(pending,new Event('click'));
    const request=http.expectOne('http://localhost:5000/api/leases/1/invitation');expect(request.request.method).toBe('POST');request.flush({invitation:{delivery_status:'sent'}});
    expect(component.success()).toContain('Invitation sent');expect(component.inviteBusy()).toBeNull();
  });
  it('only cancels an unclaimed invitation after confirmation and preserves pending state on a server error',()=>{
    const pending={...lease,status:'pending_verification'};component.requestCancelInvitation(lease,new Event('click'));expect(component.cancelInvite()).toBeNull();
    component.requestCancelInvitation(pending,new Event('click'));component.keepInvitation();component.confirmCancelInvitation();expect(http.match(()=>true)).toHaveLength(0);
    component.requestCancelInvitation(pending,new Event('click'));component.confirmCancelInvitation();component.confirmCancelInvitation();component.keepInvitation();
    const request=http.expectOne('http://localhost:5000/api/leases/1/invitation/cancel');expect(request.request.body).toEqual({confirmCancel:true});request.flush({message:'Already claimed.'},{status:409,statusText:'Conflict'});
    expect(component.inviteCancelError()).toBe('Already claimed.');expect(component.cancelInvite()?.id).toBe(1);expect(component.inviteCancelling()).toBe(false);
    component.confirmCancelInvitation();http.expectOne('http://localhost:5000/api/leases/1/invitation/cancel').flush({id:1,status:'cancelled'});expect(component.cancelInvite()).toBeNull();expect(component.success()).toContain('Reserved slots were released');
  });
});
