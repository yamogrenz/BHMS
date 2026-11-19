import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NgForm } from '@angular/forms';
import { PropertyCreateComponent } from './property-create.component';
describe('Two-step property creation', () => {
  let http: HttpTestingController;
  const show = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal'),
    close = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  const valid = { valid: true } as NgForm;
  beforeEach(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.setAttribute('open', '');
      },
    });
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {
      configurable: true,
      value: function (this: HTMLDialogElement) {
        this.removeAttribute('open');
      },
    });
    TestBed.configureTestingModule({
      imports: [PropertyCreateComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    TestBed.resetTestingModule();
    if (show) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', show);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
    if (close) Object.defineProperty(HTMLDialogElement.prototype, 'close', close);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
  });
  async function create() {
    const f = TestBed.createComponent(PropertyCreateComponent);
    f.componentRef.setInput('token', 'owner-token');
    await f.whenStable();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush(null);
    await f.whenStable();
    return { f, c: f.componentInstance };
  }
  function fill(c: PropertyCreateComponent) {
    Object.assign(c.property, {
      name: 'Garden House',
      addressLine: 'Test street',
      barangay: 'Estancia',
    });
    Object.assign(c.permit, {
      issuedDate: '2026-01-05',
      expiryDate: '2026-12-31',
      permitNumber: 'BP-2026-123',
      plateNumber: '0042',
      permitYear: '2026',
      classification: 'NEW',
    });
    c.photos.set(['data:image/png;base64,dGVzdA==']);
    c.propertyPhotos.set(['data:image/png;base64,cGhvdG8=']);
  }
  it('keeps the form and unsaved entries when its backdrop is clicked, then closes with X', async () => {
    const {f,c}=await create();c.property.name='Keep this property';c.draftChanged();
    const closed=vi.fn();c.closed.subscribe(closed);
    f.nativeElement.querySelector('dialog').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:-1,clientY:-1}));
    expect(closed).not.toHaveBeenCalled();expect(c.property.name).toBe('Keep this property');
    f.nativeElement.querySelector('.wizard-close').click();expect(closed).toHaveBeenCalledOnce();
  });
  it('requires property details before next, and preserves entries when going back', async () => {
    const { f, c } = await create();
    c.next(valid);
    expect(c.step()).toBe(1);
    fill(c);
    c.next(valid);
    await f.whenStable();
    expect(c.step()).toBe(2);
    expect(f.nativeElement.querySelector('[name=permitNumber]')).not.toBeNull();
    c.back();
    await f.whenStable();
    expect(c.step()).toBe(1);
    expect(c.property.name).toBe('Garden House');
    expect(c.permit.plateNumber).toBe('0042');
    expect(c.photos()).toHaveLength(1);
  });
  it('submits both steps exactly once, waits for success, and uses the owner token', async () => {
    const { c } = await create();
    fill(c);
    const created = vi.fn();
    c.created.subscribe(created);
    c.submit(valid);
    c.submit(valid);
    const r = http.expectOne('http://localhost:5000/api/boarding-houses');
    expect(r.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(r.request.body.permitDetails.permitYear).toBe(2026);
    expect(r.request.body.permitDetails.plateNumber).toBe('0042');
    expect(r.request.body.barangay).toBe('Estancia');
    expect(r.request.body.propertyImages).toEqual(c.propertyPhotos());
    expect(r.request.body.permitImages).toEqual(c.photos());
    expect(created).not.toHaveBeenCalled();
    r.flush({ id: 1 });
    expect(created).toHaveBeenCalledOnce();
    expect(c.busy()).toBe(false);
  });
  it('blocks inverted dates or missing photo, and retains entries on a server failure', async () => {
    const { c } = await create();
    fill(c);
    c.permit.expiryDate = '2025-12-31';
    c.submit(valid);
    http.expectNone(() => true);
    c.permit.expiryDate = '2026-12-31';
    c.photos.set([]);
    c.submit(valid);
    http.expectNone(() => true);
    c.photos.set(['data:image/png;base64,dGVzdA==']);
    c.submit(valid);
    http
      .expectOne('http://localhost:5000/api/boarding-houses')
      .flush({ message: 'Please check the permit.' }, { status: 400, statusText: 'Bad Request' });
    expect(c.property.name).toBe('Garden House');
    expect(c.photos()).toHaveLength(1);
    expect(c.error()).toBe('Please check the permit.');
    expect(c.busy()).toBe(false);
  });
  it('resets both steps and photos when closed and reopened', async () => {
    const first = await create();
    fill(first.c);
    first.c.next(valid);
    const closed = vi.fn();
    first.c.closed.subscribe(closed);
    first.c.close();
    expect(closed).toHaveBeenCalledOnce();
    first.f.destroy();
    const next = await create();
    expect(next.c.step()).toBe(1);
    expect(next.c.property.name).toBe('');
    expect(next.c.permit.permitNumber).toBe('');
    expect(next.c.photos()).toEqual([]);
  });
  it('keeps the selected preview valid when navigating and removing photos', async () => {
    const { c } = await create();
    c.photos.set(['first', 'second', 'third']);
    c.movePhoto(-1);
    expect(c.selectedPhoto()).toBe(2);
    c.movePhoto(1);
    expect(c.selectedPhoto()).toBe(0);
    c.selectedPhoto.set(1);
    c.remove(0);
    expect(c.photos()[c.selectedPhoto()]).toBe('second');
    c.movePhoto(1);
    c.remove(c.selectedPhoto());
    expect(c.photos()[c.selectedPhoto()]).toBe('second');
    c.remove(c.selectedPhoto());
    expect(c.photos()).toEqual([]);
    expect(c.selectedPhoto()).toBe(0);
    c.movePhoto(1);
    expect(c.selectedPhoto()).toBe(0);
  });
  it('saves an incomplete private draft without submitting for review', async()=>{
    const {c}=await create();c.property.name='Draft house';c.saveDraft();
    const r=http.expectOne('http://localhost:5000/api/boarding-houses/draft');expect(r.request.method).toBe('PUT');
    expect(r.request.body.propertyPhotos).toEqual([]);expect(r.request.body.property.name).toBe('Draft house');r.flush({message:'Saved'});
    expect(c.draftStatus()).toBe('✓ Draft saved');expect(c.busy()).toBe(false);
  });
  it('restores a saved draft and keeps the listing and permit photos separate',async()=>{
    const f=TestBed.createComponent(PropertyCreateComponent);f.componentRef.setInput('token','owner-token');await f.whenStable();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({payload:{property:{name:'Saved house',addressLine:'Street',barangay:'Estancia'},permit:{permitNumber:'BP-1'},propertyPhotos:['listing'],permitPhotos:['permit'],step:2}});
    await f.whenStable();expect(f.componentInstance.propertyPhotos()).toEqual(['listing']);expect(f.componentInstance.photos()).toEqual(['permit']);expect(f.componentInstance.step()).toBe(2);
  });
  it('keeps save feedback in the footer and marks text changes as unsaved', async () => {
    const { f, c } = await create();
    const name = f.nativeElement.querySelector('[name=propertyName]') as HTMLInputElement;
    name.value = 'Draft house';name.dispatchEvent(new Event('input'));await f.whenStable();
    expect(c.draftStatus()).toBe('Unsaved changes');
    c.saveDraft();await f.whenStable();
    expect(c.draftStatus()).toBe('Saving…');
    expect(f.nativeElement.querySelector('.draft-footer-status').textContent).toContain('Saving…');
    expect(f.nativeElement.querySelector('.draft-message')).toBeNull();
    expect(f.nativeElement.querySelector('.draft-save').disabled).toBe(true);
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({message:'Saved'});
    await f.whenStable();
    expect(c.draftStatus()).toBe('✓ Draft saved');
    expect(f.nativeElement.querySelector('[aria-label="Draft options"]')).toBeNull();
    expect(f.nativeElement.querySelector('.draft-save').textContent).toContain('Discard draft');
    name.value = 'Changed house';name.dispatchEvent(new Event('input'));await f.whenStable();
    expect(c.draftStatus()).toBe('Unsaved changes');
    expect(f.nativeElement.querySelector('.draft-save').textContent).toContain('Save draft');
    name.value = 'Draft house';name.dispatchEvent(new Event('input'));await f.whenStable();
    expect(c.draftStatus()).toBe('✓ Draft saved');
  });
  it('tracks photo order, removal and permit changes against the saved draft', async () => {
    const { f, c } = await create();fill(c);c.propertyPhotos.set(['front','garden']);
    c.saveDraft();http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});
    c.changePropertyPhotos(['garden','front']);expect(c.draftDirty()).toBe(true);
    c.changePropertyPhotos(['front','garden']);expect(c.draftDirty()).toBe(false);
    c.remove(0);expect(c.draftDirty()).toBe(true);
    c.photos.set(['data:image/png;base64,dGVzdA==']);c.draftChanged();expect(c.draftDirty()).toBe(false);
    c.next(valid);await f.whenStable();
    const year=f.nativeElement.querySelector('[name=permitYear]') as HTMLInputElement;
    year.value='2027';year.dispatchEvent(new Event('input'));await f.whenStable();
    expect(c.permit.expiryDate).toBe('2027-12-31');expect(c.draftStatus()).toBe('Unsaved changes');
  });
  it('does not claim unsent edits were saved when a request completes', async () => {
    const {c}=await create();c.property.name='Sent value';c.saveDraft();
    const request=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    c.property.name='New value';c.draftChanged();request.flush({});
    expect(request.request.body.property.name).toBe('Sent value');
    expect(c.hasSavedDraft()).toBe(true);expect(c.draftStatus()).toBe('Unsaved changes');
  });
  it('retains unsaved entries and does not show saved on a failed request', async () => {
    const {c}=await create();c.property.name='Keep my draft';c.draftChanged();c.saveDraft();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({}, {status:503,statusText:'Unavailable'});
    expect(c.property.name).toBe('Keep my draft');expect(c.hasSavedDraft()).toBe(false);
    expect(c.draftStatus()).toBe('Unsaved changes');expect(c.busy()).toBe(false);
    expect(c.error()).toContain('Could not save');
  });
  it('requires confirmation before discarding and Cancel preserves the draft', async () => {
    const {f,c}=await create();fill(c);c.saveDraft();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});await f.whenStable();
    const closed=vi.fn();c.closed.subscribe(closed);
    f.nativeElement.querySelector('.draft-discard').click();await f.whenStable();
    expect(c.discardConfirmation()).toBe(true);
    expect(f.nativeElement.querySelector('[role=alertdialog]').textContent).toContain('Discard this draft?');
    expect(f.nativeElement.querySelector('.draft-menu-trigger')).toBeNull();
    http.expectNone(request=>request.method==='DELETE');
    c.close();expect(closed).not.toHaveBeenCalled();
    f.nativeElement.querySelector('.action-cancel').click();await f.whenStable();
    expect(c.discardConfirmation()).toBe(false);expect(c.property.name).toBe('Garden House');
    expect(c.photos()).toHaveLength(1);expect(c.hasSavedDraft()).toBe(true);
    expect(document.activeElement).toBe(f.nativeElement.querySelector('.draft-discard'));
    http.expectNone(request=>request.method==='DELETE');
  });
  it('discards only after confirmation, blocks duplicate requests and restores Save draft', async () => {
    const {f,c}=await create();fill(c);c.saveDraft();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});await f.whenStable();
    c.discardDraft();http.expectNone(request=>request.method==='DELETE');
    f.nativeElement.querySelector('.draft-discard').click();await f.whenStable();
    f.nativeElement.querySelector('.action-confirm').click();await f.whenStable();
    c.discardDraft();c.cancelDiscardDraft();
    const request=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(request.request.method).toBe('DELETE');expect(c.discardConfirmation()).toBe(true);
    expect(f.nativeElement.querySelector('.action-confirm').disabled).toBe(true);
    expect(f.nativeElement.querySelector('.action-confirm').textContent).toContain('Discarding…');
    expect(f.nativeElement.querySelector('.action-cancel').disabled).toBe(true);
    request.flush(null);await f.whenStable();
    expect(c.discardConfirmation()).toBe(false);expect(c.property.name).toBe('');
    expect(c.photos()).toEqual([]);expect(c.propertyPhotos()).toEqual([]);
    expect(f.nativeElement.querySelector('.draft-save').textContent).toContain('Save draft');
  });
  it('provides the same Save and Discard actions in the permit step', async () => {
    const {f,c}=await create();fill(c);c.next(valid);await f.whenStable();
    c.saveDraft();http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});await f.whenStable();
    expect(f.nativeElement.querySelector('.permit-footer .draft-discard').textContent).toContain('Discard draft');
    f.nativeElement.querySelector('.draft-discard').click();await f.whenStable();
    f.nativeElement.querySelector('.action-cancel').click();await f.whenStable();
    expect(c.step()).toBe(2);expect(c.permit.permitNumber).toBe('BP-2026-123');
    c.permit.permitNumber='Updated';c.draftChanged();await f.whenStable();
    expect(f.nativeElement.querySelector('.permit-footer .draft-save').textContent).toContain('Save draft');
  });
  it('keeps the saved draft on discard failure and clears it only after success', async () => {
    const {c}=await create();fill(c);c.saveDraft();http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});
    c.requestDiscardDraft();c.discardDraft();expect(c.draftStatus()).toBe('Discarding…');
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({}, {status:503,statusText:'Unavailable'});
    expect(c.property.name).toBe('Garden House');expect(c.hasSavedDraft()).toBe(true);expect(c.photos()).toHaveLength(1);
    expect(c.discardConfirmation()).toBe(true);expect(c.discardError()).toContain('Your entries are still here');
    c.discardDraft();const request=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(c.property.name).toBe('Garden House');request.flush(null);
    expect(c.property.name).toBe('');expect(c.propertyPhotos()).toEqual([]);expect(c.photos()).toEqual([]);
    expect(c.hasSavedDraft()).toBe(false);expect(c.draftStatus()).toBe('');expect(c.step()).toBe(1);
  });
  it('requires a listing photo before continuing or submitting',async()=>{
    const {c}=await create();fill(c);c.propertyPhotos.set([]);c.next(valid);expect(c.step()).toBe(1);c.submit(valid);http.expectNone(r=>r.method==='POST');
  });
});


describe('Property creation when draft loading fails',()=>{
  it('keeps the form usable and submits separate listing photos after a draft API error',async()=>{
    const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value(){}});
    const close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value(){}});
    TestBed.configureTestingModule({imports:[PropertyCreateComponent],providers:[provideHttpClient(),provideHttpClientTesting()]});
    const http=TestBed.inject(HttpTestingController),f=TestBed.createComponent(PropertyCreateComponent);
    f.componentRef.setInput('token','owner-token');await f.whenStable();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({message:'Invalid boarding house id.'},{status:400,statusText:'Bad Request'});
    await f.whenStable();const c=f.componentInstance;
    expect(c.loadingDraft()).toBe(false);expect(c.error()).toBe('');expect(c.draftWarning()).toContain('can still add');
    expect(f.nativeElement.querySelector('form').inert).toBeFalsy();
    Object.assign(c.property,{name:'House',addressLine:'Street',barangay:'Estancia'});
    Object.assign(c.permit,{issuedDate:'2026-01-01',expiryDate:'2026-12-31',permitNumber:'BP-1',plateNumber:'1',permitYear:'2026',classification:'NEW'});
    c.propertyPhotos.set(['listing-photo']);c.photos.set(['private-permit']);c.next({valid:true} as NgForm);
    expect(c.step()).toBe(2);c.submit({valid:true} as NgForm);
    const request=http.expectOne('http://localhost:5000/api/boarding-houses');
    expect(request.request.body.propertyImages).toEqual(['listing-photo']);expect(request.request.body.permitImages).toEqual(['private-permit']);
    request.flush({id:90});http.verify();f.destroy();if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');TestBed.resetTestingModule();
  });
});
