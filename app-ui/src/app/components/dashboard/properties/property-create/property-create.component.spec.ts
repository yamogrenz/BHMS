import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NgForm } from '@angular/forms';
import { PropertyCreateComponent } from './property-create.component';
describe('Property creation', () => {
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
  async function create(draft: unknown = null) {
    const f = TestBed.createComponent(PropertyCreateComponent);
    f.componentRef.setInput('token', 'owner-token');
    await f.whenStable();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush(draft as object | null);
    await f.whenStable();
    return { f, c: f.componentInstance };
  }
  function fill(c: PropertyCreateComponent) {
    Object.assign(c.property, {
      name: 'Garden House',
      addressLine: 'Test street',
      barangay: 'Estancia',
    });
    c.propertyPhotos.set(['data:image/png;base64,cGhvdG8=']);
  }
  it('keeps unsaved entries on backdrop click and offers to continue editing after X', async () => {
    const {f,c}=await create();c.property.name='Keep this property';c.draftChanged();
    const closed=vi.fn();c.closed.subscribe(closed);
    f.nativeElement.querySelector('dialog').dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:-1,clientY:-1}));
    expect(closed).not.toHaveBeenCalled();expect(c.property.name).toBe('Keep this property');
    f.nativeElement.querySelector('.wizard-close').click();
    await f.whenStable();
    expect(closed).not.toHaveBeenCalled();
    expect(f.nativeElement.querySelector('[role=alertdialog]').textContent).toContain('Close Add property?');
    f.nativeElement.querySelector('.action-cancel').click();
    await f.whenStable();
    expect(c.property.name).toBe('Keep this property');
    expect(closed).not.toHaveBeenCalled();
    http.expectNone(request => request.method === 'PUT');
  });
  it('shows no permit step and requires property details before submitting', async () => {
    const { f, c } = await create();
    expect(f.nativeElement.querySelectorAll('.property-wizard form')).toHaveLength(1);
    expect(f.nativeElement.querySelector('[name=permitNumber]')).toBeNull();
    expect(f.nativeElement.querySelector('.wizard-footer .primary').disabled).toBe(true);
    c.submit(valid);
    http.expectNone(request => request.method === 'POST');
  });
  it('submits without a permit exactly once, waits for success, and uses the owner token', async () => {
    const { c } = await create();
    fill(c);
    const created = vi.fn();
    c.created.subscribe(created);
    c.submit(valid);
    c.submit(valid);
    const r = http.expectOne('http://localhost:5000/api/boarding-houses');
    expect(r.request.headers.get('Authorization')).toBe('Bearer owner-token');
    expect(r.request.body).not.toHaveProperty('permitDetails');
    expect(r.request.body).not.toHaveProperty('permitImages');
    expect(r.request.body.barangay).toBe('Estancia');
    expect(r.request.body.propertyImages).toEqual(c.propertyPhotos());
    expect(created).not.toHaveBeenCalled();
    r.flush({ id: 1 });
    expect(created).toHaveBeenCalledOnce();
    expect(c.busy()).toBe(false);
  });
  it('blocks a missing listing photo, and retains entries on a server failure', async () => {
    const { c } = await create();
    fill(c);
    c.propertyPhotos.set([]);
    c.submit(valid);
    http.expectNone(() => true);
    c.propertyPhotos.set(['data:image/png;base64,cGhvdG8=']);
    c.submit(valid);
    http
      .expectOne('http://localhost:5000/api/boarding-houses')
      .flush({ message: 'Please check the property details.' }, { status: 400, statusText: 'Bad Request' });
    expect(c.property.name).toBe('Garden House');
    expect(c.propertyPhotos()).toHaveLength(1);
    expect(c.error()).toBe('Please check the property details.');
    expect(c.busy()).toBe(false);
  });
  it('closes an empty form immediately with the default location filled', async () => {
    const {c}=await create();
    const closed = vi.fn();
    c.closed.subscribe(closed);
    c.close();
    expect(closed).toHaveBeenCalledOnce();
    expect(c.closeConfirmation()).toBe(false);
    http.expectNone(request => request.method === 'PUT');
  });
  it('reopens with the latest entries after Save and close and can retry a failed save', async () => {
    const {f,c}=await create();
    c.property.email='partial-email';
    c.changePropertyPhotos(['data:image/png;base64,cGhvdG8=']);
    const closed=vi.fn();
    c.closed.subscribe(closed);
    c.close();
    c.confirmClose();
    const failed=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(failed.request.method).toBe('PUT');
    failed.flush({}, {status:503,statusText:'Unavailable'});
    expect(c.closeConfirmation()).toBe(true);
    expect(c.error()).toContain('Could not save');
    expect(closed).not.toHaveBeenCalled();
    c.confirmClose();
    c.confirmClose();
    const saved=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(saved.request.body.property.email).toBe('partial-email');
    saved.flush({});
    expect(closed).toHaveBeenCalledOnce();
    f.destroy();
    const next=await create({payload:saved.request.body});
    expect(next.c.property.email).toBe('partial-email');
    expect(next.c.propertyPhotos()).toEqual(['data:image/png;base64,cGhvdG8=']);
    next.c.close();
    expect(next.c.closeConfirmation()).toBe(true);
    next.c.confirmClose();
    http.expectNone(request => request.method === 'PUT');
  });
  it('saves an incomplete private draft without submitting for review', async()=>{
    const {c}=await create();c.property.name='Draft house';c.saveDraft();
    const r=http.expectOne('http://localhost:5000/api/boarding-houses/draft');expect(r.request.method).toBe('PUT');
    expect(r.request.body.propertyPhotos).toEqual([]);expect(r.request.body.property.name).toBe('Draft house');r.flush({message:'Saved'});
    expect(c.draftStatus()).toBe('✓ Draft saved');expect(c.busy()).toBe(false);
  });
  it('restores a legacy draft in the single form and preserves its private documents on resave',async()=>{
    const f=TestBed.createComponent(PropertyCreateComponent);f.componentRef.setInput('token','owner-token');await f.whenStable();
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({payload:{property:{name:'Saved house',addressLine:'Street',barangay:'Estancia'},permit:{permitNumber:'BP-1'},propertyPhotos:['listing'],permitPhotos:['permit'],step:2}});
    await f.whenStable();
    const c = f.componentInstance;
    expect(c.propertyPhotos()).toEqual(['listing']);
    expect(f.nativeElement.querySelector('[name=propertyName]').value).toBe('Saved house');
    expect(f.nativeElement.querySelector('[name=permitNumber]')).toBeNull();
    c.property.name = 'Updated house';
    c.saveDraft();
    const save = http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(save.request.body.permitPhotos).toEqual(['permit']);
    expect(save.request.body.permit).toEqual({permitNumber:'BP-1'});
    save.flush({});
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
  it('tracks listing photo order and removal against the saved draft', async () => {
    const { f, c } = await create();fill(c);c.propertyPhotos.set(['front','garden']);
    c.saveDraft();http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});
    c.changePropertyPhotos(['garden','front']);expect(c.draftDirty()).toBe(true);
    c.changePropertyPhotos(['front','garden']);expect(c.draftDirty()).toBe(false);
    c.changePropertyPhotos(['garden']);expect(c.draftDirty()).toBe(true);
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
    expect(c.propertyPhotos()).toHaveLength(1);expect(c.hasSavedDraft()).toBe(true);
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
    expect(c.propertyPhotos()).toEqual([]);
    expect(f.nativeElement.querySelector('.draft-save').textContent).toContain('Save draft');
  });
  it('keeps the saved draft on discard failure and clears it only after success', async () => {
    const {c}=await create();fill(c);c.saveDraft();http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({});
    c.requestDiscardDraft();c.discardDraft();expect(c.draftStatus()).toBe('Discarding…');
    http.expectOne('http://localhost:5000/api/boarding-houses/draft').flush({}, {status:503,statusText:'Unavailable'});
    expect(c.property.name).toBe('Garden House');expect(c.hasSavedDraft()).toBe(true);expect(c.propertyPhotos()).toHaveLength(1);
    expect(c.discardConfirmation()).toBe(true);expect(c.discardError()).toContain('Your entries are still here');
    c.discardDraft();const request=http.expectOne('http://localhost:5000/api/boarding-houses/draft');
    expect(c.property.name).toBe('Garden House');request.flush(null);
    expect(c.property.name).toBe('');expect(c.propertyPhotos()).toEqual([]);expect(c.propertyPhotos()).toEqual([]);
    expect(c.hasSavedDraft()).toBe(false);expect(c.draftStatus()).toBe('');
  });
  it('requires a listing photo before submitting',async()=>{
    const {c}=await create();fill(c);c.propertyPhotos.set([]);c.submit(valid);http.expectNone(r=>r.method==='POST');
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
    c.propertyPhotos.set(['listing-photo']);
    c.submit({valid:true} as NgForm);
    const request=http.expectOne('http://localhost:5000/api/boarding-houses');
    expect(request.request.body.propertyImages).toEqual(['listing-photo']);expect(request.request.body).not.toHaveProperty('permitImages');
    request.flush({id:90});http.verify();f.destroy();if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');TestBed.resetTestingModule();
  });
});
