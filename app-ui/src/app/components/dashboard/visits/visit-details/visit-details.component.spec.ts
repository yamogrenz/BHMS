import { DeferBlockBehavior, DeferBlockState, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { VisitDetailsComponent } from './visit-details.component';

describe('Compact tenant visit details', () => {
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'), close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  const scrollIntoView = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollIntoView');
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() });
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterEach(() => {
    if (scrollIntoView) Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', scrollIntoView);
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollIntoView');
    if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  beforeEach(async () => { await TestBed.configureTestingModule({ deferBlockBehavior:DeferBlockBehavior.Playthrough, imports: [VisitDetailsComponent], providers: [provideHttpClient(), provideHttpClientTesting()] }).compileComponents(); });
  const visit = { id: 1, room_number: 'Room 101', room_type: 'double', boarding_house_name: 'Main property', owner_id: 44, owner_name: 'Alex Owner', owner_email: 'alex@example.com', status: 'pending', preferred_visit_date: '2026-10-30', preferred_visit_time: '17:52:00', created_at: '2026-10-25T08:00:00Z', message: 'Please share viewing instructions.\nThank you.' };
  it('keeps visit details open after an outside click for both owners and tenants',async()=>{
    const fixture=TestBed.createComponent(VisitDetailsComponent);fixture.componentRef.setInput('visit',visit);await fixture.whenStable();
    const closed=vi.fn();fixture.componentInstance.closed.subscribe(closed);
    fixture.nativeElement.querySelector('.visit-details-overlay').click();expect(closed).not.toHaveBeenCalled();
    fixture.componentRef.setInput('owner',true);await fixture.whenStable();fixture.nativeElement.querySelector('.visit-details-overlay').click();expect(closed).not.toHaveBeenCalled();
    fixture.nativeElement.querySelector('.modal-close').click();expect(closed).toHaveBeenCalledOnce();
  });
  it('shows the requested room photos for both tenant and owner details', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent); fixture.componentRef.setInput('visit',{...visit,room_image_urls:['https://images.example.test/room.jpg']}); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.room-photo-stage img').getAttribute('src')).toContain('/room.jpg');
    fixture.componentRef.setInput('owner',true); await fixture.whenStable(); expect(fixture.nativeElement.querySelector('.owner-visit-details .room-photo-gallery')).not.toBeNull();
  });
  it.each(['pending', 'approved', 'declined', 'cancelled'])('shows complete facts and only the permitted %s action', async status => {
    const fixture = TestBed.createComponent(VisitDetailsComponent); fixture.componentRef.setInput('visit', { ...visit, status }); await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement, dialog = root.querySelector('.tenant-visit-details')!;
    expect(dialog.getAttribute('role')).toBe('dialog'); expect(dialog.querySelector('h2')?.textContent).toBe('Room 101');
    for (const text of ['Main property', 'Alex Owner', 'alex@example.com', 'Oct 30, 2026', '5:52 PM', visit.message]) expect(dialog.textContent).toContain(text);
    expect(dialog.querySelector('.visit-cancel-action') !== null).toBe(status === 'pending');
    expect(dialog.querySelector('.visit-edit-action') !== null).toBe(status === 'pending');
    expect(dialog.querySelector('.visit-delete-action') !== null).toBe(['declined', 'cancelled'].includes(status));
    expect(dialog.querySelector('.visit-detail-decision-actions')).toBeNull(); expect(dialog.querySelector('.visit-detail-close')).toBeNull();
    expect(dialog.querySelector('header .visit-message-owner')?.getAttribute('aria-label')).toBe('Message property'); expect(dialog.querySelector('footer .visit-message-owner')).toBeNull(); expect(dialog.querySelectorAll('.modal-close')).toHaveLength(1);
    fixture.componentRef.setInput('busy', true); fixture.detectChanges();
    expect([...root.querySelectorAll<HTMLButtonElement>('.visit-cancel-action,.visit-delete-action')].every(button => button.disabled)).toBe(true);
  });
  it('emits an action request without performing a mutation, keeps messages intact and closes accessibly', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent); fixture.componentRef.setInput('visit', visit); await fixture.whenStable();
    const cancel = vi.fn(), close = vi.fn(), message = vi.fn(); fixture.componentInstance.cancelRequested.subscribe(cancel); fixture.componentInstance.closed.subscribe(close); fixture.componentInstance.messageRequested.subscribe(message);
    fixture.nativeElement.querySelector('.visit-cancel-action').click(); expect(cancel).toHaveBeenCalledOnce(); expect(fixture.componentInstance.visit()).toEqual(visit);
    fixture.nativeElement.querySelector('.visit-message-owner').click(); expect(message).toHaveBeenCalledWith(44);
    fixture.nativeElement.querySelector('.modal-close').click(); expect(close).toHaveBeenCalledOnce();
    fixture.componentRef.setInput('inactive', true); fixture.detectChanges(); expect(fixture.nativeElement.querySelector('.visit-details-overlay').hasAttribute('inert')).toBe(true);
  });
  it('disables messaging when a legacy response has no owner ID instead of guessing a recipient', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent); fixture.componentRef.setInput('visit', { ...visit, owner_id: undefined }); await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.visit-message-owner').disabled).toBe(true);
  });
  it('opens the editor beside Cancel, then displays the saved values and requests a list refresh', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent); fixture.componentRef.setInput('visit', visit); fixture.componentRef.setInput('token', 'tenant-token'); await fixture.whenStable();
    const changed = vi.fn(); fixture.componentInstance.changed.subscribe(changed);
    const button = fixture.nativeElement.querySelector('.visit-edit-action'); expect(button.nextElementSibling.classList.contains('visit-cancel-action')).toBe(true); button.click(); fixture.detectChanges();
    for (const block of await fixture.getDeferBlocks()) await block.render(DeferBlockState.Complete);
    await fixture.whenStable(); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.visit-details-overlay').hasAttribute('inert')).toBe(true);
    const message = fixture.nativeElement.querySelector('textarea'); message.value = 'Updated viewing message'; message.dispatchEvent(new Event('input')); await fixture.whenStable();
    fixture.nativeElement.querySelector('.editor-save').click();
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.editor-confirmation[open]')).not.toBeNull();
    fixture.nativeElement.querySelector('.editor-confirm-action').click();
    TestBed.inject(HttpTestingController).expectOne('http://localhost:5000/api/visits/mine/1').flush({ ...visit, message: 'Updated viewing message' }); await fixture.whenStable(); fixture.detectChanges();
    expect(changed).toHaveBeenCalledOnce(); expect(fixture.nativeElement.querySelector('.visit-editor')).toBeNull(); expect(fixture.nativeElement.textContent).toContain('Updated viewing message');
    fixture.componentRef.setInput('visit', { ...visit, status: 'approved' }); await fixture.whenStable(); expect(fixture.nativeElement.querySelector('.visit-edit-action')).toBeNull();
    TestBed.inject(HttpTestingController).verify();
  });
  it.each([
    ['declined',undefined,true], ['cancelled',undefined,true],
    ['approved','2020-01-01',true], ['approved','2099-01-01',false],
    ['approved',undefined,false], ['pending','2020-01-01',false],
  ])('owner %s visit with date %s only offers eligible actions', async (status,date,deletable) => {
    const fixture=TestBed.createComponent(VisitDetailsComponent);
    fixture.componentRef.setInput('owner',true);
    fixture.componentRef.setInput('visit',{...visit,status,preferred_visit_date:date,tenant_id:2,tenant_name:'Maria Tenant',tenant_email:'maria@example.test'});
    await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement, dialog=root.querySelector('.owner-visit-details')!;
    expect(dialog.querySelector('.visit-detail-tenant,.visit-detail-email,.visit-detail-status')).toBeNull();
    expect(dialog.querySelector('.visit-detail-body')?.firstElementChild?.classList.contains('booking-detail-grid')).toBe(true);
    expect(dialog.querySelector('h2')?.textContent).toBe('Maria Tenant');
    expect(dialog.querySelector('.visit-detail-contact')?.textContent).toBe('maria@example.test');
    expect(!!dialog.querySelector('.visit-delete-action')).toBe(deletable);
    expect(!!dialog.querySelector('.visit-detail-decision-actions')).toBe(status==='pending');
    if(deletable){const deleted=vi.fn();fixture.componentInstance.deleteRequested.subscribe(deleted);dialog.querySelector<HTMLButtonElement>('.visit-delete-action')!.click();expect(deleted).toHaveBeenCalledOnce();fixture.componentRef.setInput('busy',true);fixture.detectChanges();expect(dialog.querySelector<HTMLButtonElement>('.visit-delete-action')!.disabled).toBe(true);}
  });
  it('offers alternate scheduling for a blocked owner and requires tenant acceptance', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent);
    const changed = vi.fn();
    fixture.componentInstance.changed.subscribe(changed);
    fixture.componentRef.setInput('visit', { ...visit, schedule_conflict: true });
    fixture.componentRef.setInput('owner', true);
    await fixture.whenStable();
    const root = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    expect(root.textContent).toContain('Time already booked');
    expect(root.querySelector<HTMLButtonElement>('.visit-detail-decision-actions .approve')?.disabled).toBe(true);
    const propose = root.querySelector<HTMLButtonElement>('.visit-detail-footer .propose-time-action')!;
    expect(propose.textContent).toContain('Propose another time');
    propose.click();
    await fixture.whenStable();
    const proposalDialog = root.querySelector<HTMLDialogElement>('.proposal-dialog')!;
    expect(proposalDialog.open).toBe(true);
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    proposalDialog.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    await fixture.whenStable();
    expect(root.querySelector('.proposal-dialog')).toBeNull();
    expect(document.activeElement).toBe(propose);
    propose.click();
    await fixture.whenStable();
    expect(root.querySelector<HTMLDialogElement>('.proposal-dialog')?.open).toBe(true);
    const dateTrigger = root.querySelector<HTMLButtonElement>('.proposal-dialog .date-trigger')!;
    const timeTrigger = root.querySelector<HTMLButtonElement>('.time-trigger')!;
    expect(document.activeElement).toBe(dateTrigger);
    expect(propose.getAttribute('aria-expanded')).toBe('true');
    const submit = root.querySelector<HTMLButtonElement>('app-visit-schedule button[type=submit]')!;
    expect(submit.disabled).toBe(true);

    dateTrigger.click();
    await fixture.whenStable();
    const picker = root.querySelector<HTMLDialogElement>('app-booking-schedule-picker dialog')!;
    expect(picker.open).toBe(true);
    const day = picker.querySelector<HTMLButtonElement>('.schedule-day')!;
    const date = day.dataset['date'];
    day.click();
    picker.querySelector<HTMLButtonElement>('.schedule-done')!.click();
    expect(document.activeElement).toBe(dateTrigger);
    expect(root.querySelector<HTMLDialogElement>('.proposal-dialog')?.open).toBe(true);

    timeTrigger.click();
    await fixture.whenStable();
    picker.querySelector<HTMLButtonElement>('.schedule-hour')!.click();
    picker.querySelectorAll<HTMLButtonElement>('.schedule-period')[1].click();
    picker.querySelector<HTMLButtonElement>('.schedule-done')!.click();
    await fixture.whenStable();
    expect(timeTrigger.textContent).toContain('1:00 PM');
    expect(submit.disabled).toBe(false);
    root.querySelector('app-visit-schedule form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const sent = http.expectOne('http://localhost:5000/api/visits/1/proposal');
    expect(sent.request.body).toEqual({ date, time: '13:00' });
    sent.flush({
      message: 'This time overlaps a confirmed visit. Choose another time.',
      suggestion: { date, time: '13:30', minutesLater: 30 },
    }, { status: 409, statusText: 'Conflict' });
    await fixture.whenStable();
    const alert = root.querySelector('.proposal-dialog [role=alert]')!;
    expect(alert.textContent).toContain('1:30 PM');
    expect(alert.textContent).toContain('30 minutes later');
    root.querySelector<HTMLButtonElement>('.proposal-feedback button')!.click();
    await fixture.whenStable();
    expect(timeTrigger.textContent).toContain('1:30 PM');
    http.expectNone('http://localhost:5000/api/visits/1/proposal');
    root.querySelector('app-visit-schedule form')!.dispatchEvent(new Event('submit', { cancelable: true }));
    const retried = http.expectOne('http://localhost:5000/api/visits/1/proposal');
    expect(retried.request.body).toEqual({ date, time: '13:30' });
    retried.flush({ message: 'New time sent to the tenant.' });
    await fixture.whenStable();
    expect(root.querySelector('.proposal-dialog')).toBeNull();
    expect(document.activeElement).toBe(propose);
    fixture.componentRef.setInput('owner', false);
    fixture.componentRef.setInput('visit', { ...visit, visit_proposal_id: 'offer', proposed_visit_date: '2099-12-31', proposed_visit_time: '13:00:00' });
    await fixture.whenStable();
    expect(root.querySelector('.visit-edit-action')).toBeNull();
    root.querySelector<HTMLButtonElement>('app-visit-schedule .proposal .primary')!.click();
    await fixture.whenStable();
    const route = 'http://localhost:5000/api/visits/mine/1/proposal';
    http.expectNone(route);
    const confirmation = root.querySelector<HTMLDialogElement>('app-action-confirmation dialog[open]')!;
    expect(confirmation.textContent).toContain('Accept this visit time?');
    expect(confirmation.textContent).toContain('Dec 31, 2099 · 1:00 PM PHT');
    confirmation.querySelector<HTMLButtonElement>('.action-confirm')!.click();
    const accepted = http.expectOne(route);
    expect(accepted.request.body).toEqual({ proposalId: 'offer', accept: true });
    accepted.flush({ message: 'Visit time confirmed.' });
    await fixture.whenStable();
    expect(changed).toHaveBeenCalledTimes(2);
    http.verify();
  });
  it('confirms declining a proposal and prevents a response to a replaced offer', async () => {
    const fixture = TestBed.createComponent(VisitDetailsComponent);
    const offeredVisit = { ...visit, status: 'approved', visit_proposal_id: 'first', proposed_visit_date: '2099-12-31', proposed_visit_time: '13:00:00' };
    fixture.componentRef.setInput('visit', offeredVisit);
    await fixture.whenStable();

    const root = fixture.nativeElement as HTMLElement;
    const http = TestBed.inject(HttpTestingController);
    const route = 'http://localhost:5000/api/visits/mine/1/proposal';
    const decline = root.querySelector<HTMLButtonElement>('app-visit-schedule .proposal .actions button')!;
    decline.click();
    await fixture.whenStable();
    let dialog = root.querySelector<HTMLDialogElement>('app-action-confirmation dialog[open]')!;
    expect(dialog.textContent).toContain('Decline this visit time?');
    expect(dialog.textContent).toContain('Your current visit stays scheduled.');
    expect(dialog.textContent).toContain('Dec 31, 2099 · 1:00 PM PHT');

    fixture.componentRef.setInput('visit', { ...offeredVisit, visit_proposal_id: 'replacement' });
    await fixture.whenStable();
    expect(dialog.querySelector<HTMLButtonElement>('.action-confirm')?.disabled).toBe(true);
    expect(dialog.textContent).toContain('The proposed time changed.');
    dialog.querySelector<HTMLButtonElement>('.action-cancel')!.click();
    await fixture.whenStable();
    expect(document.activeElement).toBe(decline);
    http.expectNone(route);

    decline.click();
    await fixture.whenStable();
    dialog = root.querySelector<HTMLDialogElement>('app-action-confirmation dialog[open]')!;
    dialog.querySelector<HTMLButtonElement>('.action-confirm')!.click();
    const rejected = http.expectOne(route);
    expect(rejected.request.body).toEqual({ proposalId: 'replacement', accept: false });
    rejected.flush({ message: 'Proposed time declined.' });
    await fixture.whenStable();
    expect(root.querySelector('app-action-confirmation')).toBeNull();
    expect(root.textContent).toContain('Proposed time declined.');
    http.verify();
  });
});
