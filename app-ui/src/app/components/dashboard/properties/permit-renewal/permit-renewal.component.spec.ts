import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { AuthSessionService } from '../../../../services/auth-session.service';
import { PermitRenewalComponent } from './permit-renewal.component';
describe('Permit renewal controls', () => {
  const showModal = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
  const closeDialog = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
  beforeAll(() => {
    Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {configurable:true,writable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype, 'close', {configurable:true,writable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
  });
  afterAll(() => {
    if(showModal)Object.defineProperty(HTMLDialogElement.prototype,'showModal',showModal);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
    if(closeDialog)Object.defineProperty(HTMLDialogElement.prototype,'close',closeDialog);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');
  });
  let fixture: ComponentFixture<PermitRenewalComponent>, http: HttpTestingController;
  const year = new Date().getFullYear(),
    url = 'http://localhost:5000/api/boarding-houses/1/permit';
  const data = {
    property_id: 1,
    property_name: 'Test house',
    property_status: 'approved',
    revision: 0,
    status: 'expired',
    renewal_status: null,
    expires_on: year - 1 + '-12-31',
    days_remaining: -1,
    can_accept_new_requests: false,
    can_review: false,
    permit_details: {
      issuedDate: year - 1 + '-01-01',
      expiryDate: year - 1 + '-12-31',
      permitYear: year - 1,
      permitNumber: 'OLD',
      plateNumber: 'PLATE',
      classification: 'NEW',
    },
    submissions: [],
    history: [],
  };
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PermitRenewalComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthSessionService, useValue: { token: signal('test-token') } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(PermitRenewalComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('propertyId', 1);
    fixture.detectChanges();
    http.expectOne(url).flush(data);
    fixture.detectChanges();
  });
  afterEach(() => {
    fixture.destroy();
    http.verify();
  });
  it('uses one concise missing-permit explanation in the compact admin view',()=>{
    fixture.componentRef.setInput('compact',true);
    fixture.componentInstance.record.set({...data,status:'needs_verification',expires_on:null,can_review:true,permit_details:null});fixture.detectChanges();
    const root=fixture.nativeElement as HTMLElement;
    expect(root.querySelector('h3')?.textContent).toContain('Permit verification needed');
    expect(root.textContent).not.toContain('No verified permit');expect(root.querySelectorAll('.permit-state')).toHaveLength(1);
    expect(root.querySelector<HTMLDetailsElement>('.permit-history')?.open).toBe(false);
  });
  it('shows expiry and the pause on new bookings without losing existing tenancy access', () => {
    expect(fixture.nativeElement.textContent).toContain('Expired');
    expect(fixture.nativeElement.textContent).toContain('Dec 31');
    expect(fixture.nativeElement.textContent).toContain(
      'Existing tenancies and payment records stay accessible',
    );
  });
  it('shows Review history directly while keeping renewal upload available inside it for owners', () => {
    const c = fixture.componentInstance;
    c.record.set({ ...data, status: 'valid', can_accept_new_requests: true });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Permit valid');
    expect(fixture.nativeElement.querySelector('.permit-toggle')).toBeNull();
    const history = fixture.nativeElement.querySelector('.permit-history') as HTMLDetailsElement;
    expect(history).not.toBeNull(); expect(history.open).toBe(false);
    expect(fixture.nativeElement.querySelector('.permit-renewal > .permit-upload-action')).toBeNull();
    history.querySelector<HTMLElement>('summary')!.click(); fixture.detectChanges();
    expect(history.open).toBe(true);
    history.querySelector<HTMLButtonElement>('.permit-upload-action')!.click(); fixture.detectChanges();
    expect(c.editing()).toBe(true);
    expect(fixture.nativeElement.querySelector('.permit-upload-form')).not.toBeNull();
    http.expectNone(url + '/submissions');
  });
  it('lets admins read verified permit history and retained documents without a management toggle', () => {
    const c=fixture.componentInstance;
    c.record.set({...data,status:'valid',can_review:true,can_accept_new_requests:true,history:[{id:7,action:'permit_verified',note:'Verified current permit.',created_at:year+'-01-01T00:00:00Z',has_documents:true}]});
    fixture.detectChanges();
    const history=fixture.nativeElement.querySelector('.permit-history') as HTMLDetailsElement;
    expect(history).not.toBeNull(); expect(fixture.nativeElement.querySelector('.permit-toggle')).toBeNull();
    expect(history.querySelector('.permit-upload-action')).toBeNull();
    history.querySelector<HTMLElement>('summary')!.click(); fixture.detectChanges();
    history.querySelector<HTMLButtonElement>('.permit-link')!.click();
    const request=http.expectOne(url+'/history/7'); expect(request.request.method).toBe('GET');
    request.flush({permit_details:data.permit_details,permit_images:[]}); fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.permit-historical')).not.toBeNull();
    expect(history.textContent).toContain('Verified current permit.');
  });
  it('opens and focuses upload from the property card without reopening a cancelled draft on refresh', () => {
    const c = fixture.componentInstance;
    fixture.componentRef.setInput('openUpload', true);
    fixture.componentRef.setInput('propertyId', 2);
    fixture.detectChanges();
    http
      .expectOne('http://localhost:5000/api/boarding-houses/2/permit')
      .flush({ ...data, property_id: 2, status: 'needs_verification', permit_details: null });
    fixture.detectChanges();
    expect(c.editing()).toBe(true);
    expect(c.form.permitYear).toBe(c.currentYear());
    expect(document.activeElement).toBe(
      fixture.nativeElement.querySelector('.permit-field-grid input'),
    );
    c.editing.set(false);
    c.load();
    http
      .expectOne('http://localhost:5000/api/boarding-houses/2/permit')
      .flush({ ...data, property_id: 2 });
    fixture.detectChanges();
    expect(c.editing()).toBe(false);
  });
  it('shows a correction action after a declined submission and an under-review state while pending', () => {
    const c = fixture.componentInstance;
    const submission = {
      id: 2,
      status: 'declined',
      permit_year: year,
      permit_details: data.permit_details,
      permit_images: [],
      review_note: 'Upload a clear copy',
      created_at: '',
    };
    c.record.set({ ...data, submissions: [submission] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.permit-upload-action').textContent).toContain(
      'Update permit',
    );
    c.record.set({ ...data, status:'valid', can_accept_new_requests:true, submissions:[submission] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.permit-renewal > .permit-upload-action').textContent).toContain('Update permit');
    c.record.set({ ...data, submissions: [{ ...submission, status: 'pending' }] });
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('.permit-upload-action')).toBeNull();
    expect(fixture.nativeElement.querySelector('h3').textContent).toContain('Mayor’s permit');
    expect(fixture.nativeElement.querySelector('h3').textContent).toContain(String(year));
    expect(fixture.nativeElement.querySelector('.permit-renewal > header small')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('.permit-state[data-status=under_review]')).toHaveLength(1);
  });
  it('uses December 31 of the selected year in a readonly expiry field', () => {
    const c = fixture.componentInstance;
    c.open();
    c.form.permitYear = year + 1;
    fixture.detectChanges();
    expect(c.expiry()).toBe(year + 1 + '-12-31');
    expect(fixture.nativeElement.querySelector('input[readonly]').value).toBe(year + 1 + '-12-31');
  });
  it('keeps initial verification on the current year instead of accidentally selecting the next year', () => {
    const c = fixture.componentInstance;
    c.record.set({
      ...data,
      status: 'needs_verification',
      permit_details: { ...data.permit_details, permitYear: year },
    });
    c.open();
    expect(c.form.permitYear).toBe(year);
  });
  it('submits a complete permit with photos and an idempotency key', () => {
    const c = fixture.componentInstance;
    c.open();
    c.form = {
      permitYear: year,
      issuedDate: year + '-01-01',
      permitNumber: 'NEW',
      plateNumber: 'PLATE',
      classification: 'RENEWAL',
    };
    c.photos.set(['photo']);
    c.submit();
    const r = http.expectOne(url + '/submissions');
    expect(r.request.body.permitDetails.expiryDate).toBe(year + '-12-31');
    expect(r.request.body.clientRequestId).toMatch(/^[0-9a-f-]{36}$/);
    r.flush({ saved: true });
    http.expectOne(url).flush({ ...data, renewal_status: 'under_review' });
    expect(c.editing()).toBe(false);
  });
  it('requires document verification before approval and preserves the current revision', () => {
    const c = fixture.componentInstance,
      s = {
        id: 2,
        status: 'pending',
        permit_year: year,
        permit_details: { ...data.permit_details, permitYear: year },
        permit_images: [],
        review_note: '',
        created_at: '',
      };
    c.startReview(s, 'approve');
    expect(c.validReview()).toBe(false);
    c.checked = true;
    c.saveReview();
    const r = http.expectOne(url + '/submissions/2/review');
    expect(r.request.body).toMatchObject({
      documentsChecked: true,
      confirmReview: true,
      expectedRevision: 0,
    });
    r.flush({ saved: true });
    http.expectOne(url).flush({ ...data, status: 'valid' });
  });
  it('requires a correction reason and retains the confirmation after a stale decision', () => {
    const c = fixture.componentInstance,
      s = {
        id: 2,
        status: 'pending',
        permit_year: year,
        permit_details: data.permit_details,
        permit_images: [],
        review_note: '',
        created_at: '',
      };
    c.startReview(s, 'decline');
    expect(c.validReview()).toBe(false);
    c.note = 'Provide a legible document';
    c.confirming.set(true);
    c.saveReview();
    http
      .expectOne(url + '/submissions/2/review')
      .flush({ message: 'Already reviewed.' }, { status: 409, statusText: 'Conflict' });
    expect(c.confirming()).toBe(true);
    expect(c.error()).toBe('Already reviewed.');
  });
  it('handles missing submission details without a template error or allowing verification', () => {
    const c = fixture.componentInstance;
    const submission = {
      id: 3,
      status: 'pending',
      permit_year: year,
      permit_details: null,
      permit_images: [],
      review_note: '',
      created_at: '',
    };
    c.record.set({ ...data, can_review: true, submissions: [submission] });
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('Permit details unavailable');
    const verify = Array.from(
      fixture.nativeElement.querySelectorAll('button') as NodeListOf<HTMLButtonElement>,
    ).find((button) => button.textContent?.includes('Verify permit'));
    expect(verify?.disabled).toBe(true);
    c.startReview(submission, 'approve');
    c.checked = true;
    expect(c.validReview()).toBe(false);
    c.saveReview();
    http.expectNone(url + '/submissions/3/review');
    c.startReview(submission, 'decline');
    c.note = 'Please provide the missing permit details';
    expect(c.validReview()).toBe(true);
  });
  it('rejects document photos over the 100 MB source cap before creating a submission', async () => {
    const c = fixture.componentInstance,
      el = document.createElement('input');
    Object.defineProperty(el, 'files', {
      value: [Object.defineProperty(new File(['photo'], 'large.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1})],
    });
    await c.choose({ target: el } as unknown as Event);
    expect(c.error()).toMatch(/valid|100 MB/);
    expect(c.photos()).toEqual([]);
    http.expectNone(url + '/submissions');
  });
  it('opens verification in a popup, requires the document check and cancels without a write', async () => {
    const c=fixture.componentInstance;
    const submission={id:2,status:'pending',permit_year:year,permit_details:data.permit_details,permit_images:[],review_note:'',created_at:''};
    c.record.set({...data,can_review:true,submissions:[submission]});
    c.startReview(submission,'approve'); await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement,dialog=root.querySelector<HTMLDialogElement>('app-action-confirmation dialog')!;
    expect(dialog.open).toBe(true);
    expect(root.querySelector('.permit-renewal .permit-review')).toBeNull();
    expect(dialog.textContent).toContain('Verify permit?');
    expect(dialog.querySelector<HTMLButtonElement>('.action-confirm')!.disabled).toBe(true);
    c.confirmReview(); http.expectNone(url+'/submissions/2/review');
    dialog.querySelector<HTMLInputElement>('input[type=checkbox]')!.click(); await fixture.whenStable();
    expect(dialog.querySelector<HTMLButtonElement>('.action-confirm')!.disabled).toBe(false);
    dialog.querySelector<HTMLButtonElement>('.action-cancel')!.click(); await fixture.whenStable();
    expect(c.review()).toBeNull(); expect(root.querySelector('dialog')).toBeNull();
    http.expectNone(url+'/submissions/2/review');
  });
  it('keeps the correction reason in its popup on an error and blocks duplicate sends', async () => {
    const c=fixture.componentInstance;
    const submission={id:2,status:'pending',permit_year:year,permit_details:data.permit_details,permit_images:[],review_note:'',created_at:''};
    c.record.set({...data,can_review:true,submissions:[submission]});
    c.startReview(submission,'decline'); await fixture.whenStable();
    const root=fixture.nativeElement as HTMLElement,dialog=root.querySelector<HTMLDialogElement>('app-action-confirmation dialog')!;
    const reason=dialog.querySelector<HTMLTextAreaElement>('textarea')!;
    expect(dialog.open).toBe(true); expect(dialog.querySelector<HTMLButtonElement>('.action-confirm')!.disabled).toBe(true);
    reason.value='Provide a clearer permit photo'; reason.dispatchEvent(new Event('input',{bubbles:true})); await fixture.whenStable();
    dialog.querySelector<HTMLButtonElement>('.action-confirm')!.click(); c.confirmReview(); c.cancelReview();
    const request=http.expectOne(url+'/submissions/2/review');
    expect(request.request.body).toMatchObject({decision:'decline',note:'Provide a clearer permit photo',confirmReview:true,expectedRevision:0});
    expect(c.review()).not.toBeNull();
    request.flush({message:'The permit changed. Refresh before reviewing again.'},{status:409,statusText:'Conflict'}); await fixture.whenStable();
    expect(dialog.open).toBe(true); expect(reason.value).toBe('Provide a clearer permit photo');
    expect(dialog.querySelector('[role=alert]')?.textContent).toContain('The permit changed');
    expect(root.querySelector('.permit-renewal [role=alert]')).toBeNull();
    dialog.querySelector<HTMLButtonElement>('.action-cancel')!.click(); await fixture.whenStable();
    expect(c.review()).toBeNull(); expect(c.note).toBe('');
  });

});
