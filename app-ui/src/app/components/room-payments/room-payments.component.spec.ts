import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SimpleChange } from '@angular/core';
import { RoomPaymentsComponent } from './room-payments.component';

describe('Manual GCash room payments', () => {
  let panel: RoomPaymentsComponent;
  let http: HttpTestingController;
  const room = { booking_id: 11, booking_reference: 'BK-11', room_number: '101', boarding_house_name: 'Cozy House', monthly_rate: '1500.00', gcash_account_name: 'Owner Account', gcash_number: '09171234567', start_month: '2026-10' };
  const payment = { id: 1, booking_id: 11, amount: 1500, payment_for: 'rent', payment_method: 'gcash', payment_status: 'pending', submitted_by_role: 'tenant', rent_month: '2026-10', created_at: '2026-10-10', reference_number: '1234567890123', proof_image: 'data:image/png;base64,aGVsbG8=' };
  const openPay = () => { panel.openPay(); http.expectOne(req => req.url.endsWith('/options')).flush([room]); };
  const fill = () => { panel.referenceNumber = '1234567890123'; panel.proof.set(payment.proof_image); };
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-10T03:00:00Z'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    panel = TestBed.runInInjectionContext(() => new RoomPaymentsComponent());
    panel.user = { id: 2, role: 'tenant', full_name: 'Maria', email: 'maria@example.com' }; panel.token = 'tenant-token'; http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { panel.ngOnDestroy(); http.verify(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('opens and cancels a separate refund form without changing the payment', () => {
    panel.user={...panel.user,role:'owner'};const paid={...payment,payment_status:'paid'};panel.openDetails(paid);http.expectOne(req=>req.url.endsWith('/1')).flush(paid);
    panel.openRefund();expect(panel.refunding()).toBe(true);expect(panel.refundConfirmed).toBe(false);http.expectNone(req=>req.method==='POST');
    panel.refundReason='Returned to tenant';panel.closeRefundForm();expect(panel.refunding()).toBe(false);expect(panel.refundReason).toBe('');expect(panel.mode()).toBe('details');expect(panel.details()?.payment_status).toBe('paid');
  });
  it('requires a final confirmation before documenting a refund and keeps cancellation harmless', () => {
    panel.user={...panel.user,role:'owner'};const paid={...payment,payment_status:'paid',paid_at:'2026-10-10'};
    panel.openDetails(paid);http.expectOne(req=>req.url.endsWith('/1')).flush(paid);
    panel.refundConfirmed=true;panel.refundReason='Returned to tenant';
    panel.refund();http.expectNone(req=>req.method==='POST');
    panel.requestRefund();expect(panel.refundConfirmation()).toBe(true);http.expectNone(req=>req.method==='POST');
    panel.cancelRefund();panel.refund();http.expectNone(req=>req.method==='POST');expect(panel.mode()).toBe('details');
    panel.requestRefund();panel.refund();panel.refund();
    const request=http.expectOne(req=>req.url.endsWith('/1/refund'));expect(request.request.body).toEqual({confirmRefund:true,reason:'Returned to tenant'});
    panel.cancelRefund();expect(panel.refundConfirmation()).toBe(true);
    request.flush({message:'Please retry'},{status:500,statusText:'Failure'});
    expect(panel.refundConfirmation()).toBe(true);expect(panel.error()).toBe('Please retry');expect(panel.details()?.payment_status).toBe('paid');
    panel.refund();http.expectOne(req=>req.url.endsWith('/1/refund')).flush({...paid,payment_status:'refunded'});
    http.expectOne(req=>req.url.endsWith('/1')).flush({...paid,payment_status:'refunded'});
    expect(panel.refundConfirmation()).toBe(false);expect(panel.details()?.payment_status).toBe('refunded');
  });
  it('does not offer refund confirmation to tenants or without returned-money consent', () => {
    const paid={...payment,payment_status:'paid'};panel.openDetails(paid);http.expectOne(req=>req.url.endsWith('/1')).flush(paid);
    panel.refundConfirmed=true;panel.refundReason='Money returned';panel.requestRefund();expect(panel.refundConfirmation()).toBe(false);
    panel.user={...panel.user,role:'owner'};panel.refundConfirmed=false;panel.requestRefund();expect(panel.refundConfirmation()).toBe(false);
    http.expectNone(req=>req.method==='POST');
  });
  it('loads only server-provided eligible rooms and defaults fee/month without making a transfer', () => { openPay(); expect(panel.option()?.monthly_rate).toBe('1500.00'); expect(panel.rentMonth).toBe('2026-10'); expect(panel.accountReady()).toBe(true); expect(http.match(() => true)).toHaveLength(0); });
  it('allows receipt uploads without a configured GCash account',()=>{panel.openPay();http.expectOne(req=>req.url.endsWith('/options')).flush([{...room,gcash_number:null}]);panel.proof.set(payment.proof_image);panel.requestSubmit();expect(panel.confirming()).toBe(false);http.expectOne(req=>req.method==='POST').flush(payment);});
  it('requires valid lease month, reference and receipt', () => {
    openPay(); panel.rentMonth = '2026-09'; panel.requestSubmit(); expect(panel.error()).toContain('lease dates');
    panel.rentMonth = '2026-10'; panel.requestSubmit(); expect(panel.error()).toContain('receipt');
    panel.referenceNumber = '1234567890123'; panel.requestSubmit(); expect(panel.error()).toContain('receipt'); expect(panel.confirming()).toBe(false);
  });
  it('submits directly after validation and prevents double submission', () => {
    openPay(); fill(); const changed = vi.spyOn(panel.changed, 'emit'); panel.requestSubmit(); panel.requestSubmit(); panel.close();
    expect(panel.confirming()).toBe(false);
    expect(panel.mode()).toBe('pay'); expect(panel.busy()).toBe(true);
    const request = http.expectOne(req => req.method === 'POST'); expect(request.request.body).toEqual({ bookingId: 11, amount: 1500, paymentFor: 'rent', paymentMethod: 'gcash', rentMonth: '2026-10', referenceNumber: '1234567890123', proofImage: payment.proof_image }); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    request.flush(payment); expect(panel.mode()).toBeNull(); expect(changed).toHaveBeenCalledWith(expect.stringContaining('pending owner verification'));
  });
  it('keeps duplicate/backend errors visible without clearing the receipt and allows retry', () => {
    openPay(); fill(); panel.requestSubmit();
    http.expectOne(req => req.method === 'POST').flush({ message: 'Already submitted for this month' }, { status: 409, statusText: 'Conflict' });
    expect(panel.busy()).toBe(false); expect(panel.proof()).toBe(payment.proof_image); expect(panel.error()).toContain('Already submitted'); panel.requestSubmit(); http.expectOne(req => req.method === 'POST').flush(payment); expect(panel.mode()).toBeNull();
  });
  it('bounds the default month and clears old transfer evidence when changing rooms', () => {
    panel.openPay(); http.expectOne(req => req.url.endsWith('/options')).flush([{ ...room, start_month: '2026-11' }]); expect(panel.rentMonth).toBe('2026-11');
    panel.proof.set(payment.proof_image); panel.referenceNumber = '1234567'; panel.onRoomChange(); expect(panel.proof()).toBe(''); expect(panel.referenceNumber).toBe('');
  });
  it('rejects unsupported or oversized receipt files', () => {
    openPay(); const select = (file: File) => ({ target: { files: [file], value: 'receipt' } }) as unknown as Event;
    panel.selectProof(select(new File(['svg'], 'receipt.svg', { type: 'image/svg+xml' }))); expect(panel.error()).toContain('JPG');
    panel.selectProof(select(Object.defineProperty(new File(['photo'], 'receipt.png', {type:'image/png'}), 'size', {value:100 * 1024 * 1024 + 1}))); expect(panel.error()).toMatch(/valid|100 MB/);
  });
  it('ignores a late file read after closing the payment card', () => {
    let reader: { result: string; onload: (() => void) | null };
    vi.stubGlobal('FileReader', class { result = payment.proof_image; onload = null; onerror = null; readAsDataURL() { reader = this; } });
    openPay(); panel.selectProof({ target: { files: [new File(['png'], 'receipt.png', { type: 'image/png' })], value: 'receipt' } } as unknown as Event);
    expect(panel.reading()).toBe(true); panel.close(); reader!.onload!(); expect(panel.proof()).toBe(''); expect(panel.reading()).toBe(false);
  });
  it('ignores a late response after logout', () => {
    openPay(); fill(); panel.requestSubmit(); const request = http.expectOne(req => req.method === 'POST'); const changed = vi.spyOn(panel.changed, 'emit');
    panel.token = ''; panel.ngOnChanges({ token: new SimpleChange('tenant-token', '', false) }); request.flush(payment); expect(panel.mode()).toBeNull(); expect(changed).not.toHaveBeenCalled();
  });
  it('loads a receipt through the authenticated details endpoint', () => { panel.openDetails(payment); const request = http.expectOne(req => req.url.endsWith('/1')); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token'); request.flush(payment); expect(panel.details()?.proof_image).toBe(payment.proof_image); expect(panel.canReview()).toBe(false); });
  it('only owners can verify, and requires an explicit review confirmation', () => {
    panel.user = { ...panel.user, id: 7, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    expect(panel.canReview()).toBe(true); panel.review(); expect(http.match(() => true)).toHaveLength(0); panel.requestReview('paid'); panel.review(); expect(http.match(() => true)).toHaveLength(0); expect(panel.error()).toContain('received this payment'); panel.receiptReceivedConfirmed = true; panel.review(); panel.review();
    const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.body).toEqual({ paymentStatus: 'paid', reviewNote: '',receiptConfirmed:true }); const closed = vi.spyOn(panel.recordClosed, 'emit'), changed = vi.spyOn(panel.changed, 'emit'), reviewed = vi.spyOn(panel.reviewed, 'emit');
    request.flush({ ...payment, payment_status: 'paid', rent_month: '2026-10-01', paid_at:'2026-10-10T03:00:00Z', reviewed_at:'2026-10-10T03:00:00Z' });
    expect(panel.mode()).toBe('details'); expect(panel.reviewAction()).toBeNull(); expect(panel.receiptReceivedConfirmed).toBe(false); expect(panel.canReview()).toBe(false);
    expect(panel.details()).toEqual(expect.objectContaining({ payment_status:'paid', rent_month:'2026-10', paid_at:'2026-10-10T03:00:00Z' }));
    expect(closed).not.toHaveBeenCalled(); expect(changed).not.toHaveBeenCalled(); expect(reviewed).toHaveBeenCalledWith('Payment verified and marked paid.');
  });
  it('requires fresh receipt confirmation after canceling an owner review',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    panel.requestReview('paid'); panel.receiptReceivedConfirmed = true; panel.cancelConfirmation(); panel.requestReview('paid'); expect(panel.receiptReceivedConfirmed).toBe(false); panel.review(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('keeps owner receipt review conflicts visible and does not claim receipt was confirmed',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    const changed = vi.spyOn(panel.changed,'emit'), reviewed = vi.spyOn(panel.reviewed,'emit'); panel.requestReview('paid'); panel.receiptReceivedConfirmed = true; panel.review();
    http.expectOne(req => req.method === 'PUT').flush({ message:'Already reviewed. Refresh this payment.' },{ status:409,statusText:'Conflict' });
    expect(panel.busy()).toBe(false); expect(panel.mode()).toBe('details'); expect(changed).not.toHaveBeenCalled(); expect(panel.error()).toContain('Already reviewed'); expect(panel.reviewAction()).toBe('paid'); expect(reviewed).not.toHaveBeenCalled();
  });
  it('declining requires a reason and sends it to the owner review API', () => {
    panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    panel.requestReview('failed'); panel.review(); expect(panel.error()).toContain('Explain'); panel.reviewNote = 'Reference not found'; panel.review(); const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.body.reviewNote).toBe('Reference not found'); request.flush({...payment,payment_status:'failed',review_note:'Reference not found'}); expect(panel.mode()).toBe('details'); expect(panel.reviewAction()).toBeNull(); expect(panel.details()?.review_note).toBe('Reference not found'); expect(panel.canReview()).toBe(false);
  });
  it('does not permit review of already paid submissions', () => { panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment, payment_status: 'paid' }); panel.requestReview('paid'); expect(panel.canReview()).toBe(false); expect(panel.reviewAction()).toBeNull(); });
  it('requires a valid receiving account and confirmation before saving it', () => {
    panel.user = { ...panel.user, role: 'owner' }; panel.openSettings(); http.expectOne(req => req.url.endsWith('/settings')).flush([{ id: 1, name: 'Cozy House' }]);
    panel.requestSettingsSave(); expect(panel.confirming()).toBe(false); panel.accountName = 'Owner Account'; panel.accountNumber = '+63 917 123 4567'; panel.requestSettingsSave(); expect(panel.accountNumber).toBe('09171234567');
    panel.saveSettings(); panel.saveSettings(); expect(panel.verifyingReceiving()).toBe(true); http.expectNone(r=>r.method==='PUT'); panel.verifiedReceiving('verified-grant'); panel.verifiedReceiving('verified-grant'); const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.url).toContain('/settings/1'); expect(request.request.body).toEqual({ grant:'verified-grant', accountName: 'Owner Account', accountNumber: '09171234567', bankName:'',bankAccountName:'',bankAccountNumber:'',cashEnabled:true,preferredMethod:'cash' }); request.flush({ id: 1, name: 'Cozy House' }); expect(panel.mode()).toBeNull();
  });
  it('Escape closes the receipt form without a submission confirmation', () => { openPay(); fill(); const event = { key: 'Escape', preventDefault: vi.fn() } as unknown as KeyboardEvent; panel.onModalKeydown(event); expect(panel.mode()).toBeNull(); http.expectNone(req => req.method === 'POST'); });
  it('does not submit while a receipt is being read or outside the tenant form', () => { openPay(); fill(); panel.reading.set(true); panel.requestSubmit(); http.expectNone(req => req.method === 'POST'); panel.reading.set(false); panel.user = {...panel.user,role:'owner'}; panel.requestSubmit(); http.expectNone(req => req.method === 'POST'); panel.user = {...panel.user,role:'tenant'}; panel.close(); panel.requestSubmit(); http.expectNone(req => req.method === 'POST'); });
  it('does not save an unchanged receiving account and treats equivalent mobile formats as unchanged',()=>{
    panel.user={...panel.user,role:'owner'};panel.openSettings();http.expectOne(req=>req.url.endsWith('/settings')).flush([{id:1,name:'Cozy',gcash_account_name:'Owner Account',gcash_number:'09171234567'}]);
    expect(panel.editChanges()).toEqual([]);panel.requestSettingsSave();panel.saveSettings();expect(panel.confirming()).toBe(false);http.expectNone(()=>true);
    panel.accountNumber='+63 917 123 4567';panel.accountName=' Owner Account ';expect(panel.editChanges()).toEqual([]);
    panel.accountName='New owner';expect(panel.editChanges()).toEqual(['Account name']);panel.accountName='Owner Account';expect(panel.editChanges()).toEqual([]);
  });
  it('requires discard before closing changed receiving details, and keeps edits on Keep editing',()=>{
    panel.user={...panel.user,role:'owner'};panel.openSettings();http.expectOne(req=>req.url.endsWith('/settings')).flush([{id:1,name:'Cozy'}]);
    panel.accountName='Draft account';panel.close();expect(panel.mode()).toBe('settings');expect(panel.discarding()).toBe(true);
    panel.keepEditing();expect(panel.accountName).toBe('Draft account');expect(panel.discarding()).toBe(false);panel.close();panel.discardEdits();expect(panel.mode()).toBeNull();http.expectNone(()=>true);
  });
  it('protects an unsaved receiving account when switching properties and loads the new baseline only after discard',()=>{
    panel.user={...panel.user,role:'owner'};panel.openSettings();http.expectOne(req=>req.url.endsWith('/settings')).flush([{id:1,name:'First',gcash_account_name:'First owner'},{id:2,name:'Second',gcash_account_name:'Second owner'}]);
    panel.accountName='Unsaved';panel.requestPropertyChange('2');expect(panel.propertyId).toBe('1');expect(panel.discarding()).toBe(true);panel.keepEditing();expect(panel.accountName).toBe('Unsaved');
    panel.requestPropertyChange('2');panel.discardEdits();expect(panel.propertyId).toBe('2');expect(panel.accountName).toBe('Second owner');expect(panel.editChanges()).toEqual([]);http.expectNone(()=>true);
  });
  it('does not let owners manually approve a gateway payment', () => { panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment, payment_provider: 'paymongo' }); expect(panel.canReview()).toBe(false); panel.requestReview('paid'); expect(panel.reviewAction()).toBeNull(); });
  it('ignores old checkout return URLs without calling a provider or claiming payment',()=>{const original=window.location.href;window.history.replaceState(null,'','?tab=payments&checkout=00000000-0000-4000-8000-000000000001&gateway_return=success');const changed=vi.spyOn(panel.changed,'emit');panel.ngOnChanges({token:new SimpleChange('',panel.token,true)});expect(http.match(()=>true)).toHaveLength(0);expect(changed).not.toHaveBeenCalled();window.history.replaceState(null,'',original);});
  it('preselects the reminder booking and billing month without creating a checkout',() => {
    panel.requestedPayment = { requestId:1,bookingId:12,rentMonth:'2026-11' }; panel.ngOnChanges({ requestedPayment:new SimpleChange(null,panel.requestedPayment,true) });
    http.expectOne(req => req.url.endsWith('/options')).flush([room,{ ...room,booking_id:12,start_month:'2026-10',end_month:'2026-12' }]);
    expect(panel.bookingId).toBe('12'); expect(panel.rentMonth).toBe('2026-11'); expect(panel.confirming()).toBe(false); expect(http.match(req => req.method === 'POST')).toHaveLength(0);
    const closed = vi.spyOn(panel.paymentRequestClosed,'emit'); panel.close(); expect(closed).toHaveBeenCalled();
  });
  it('does not silently substitute a different room or month for a stale reminder',() => {
    panel.openPay({ requestId:1,bookingId:99,rentMonth:'2026-11' }); http.expectOne(req => req.url.endsWith('/options')).flush([room]); expect(panel.bookingId).toBe(''); expect(panel.error()).toContain('no longer eligible');
    panel.openPay({ requestId:2,bookingId:11,rentMonth:'2026-09' }); http.expectOne(req => req.url.endsWith('/options')).flush([room]); expect(panel.rentMonth).toBe(''); expect(panel.error()).toContain('within this lease');
  });

  it('submits a one-time deposit with the server balance and no billing month',()=>{
    panel.openDeposit({requestId:1,bookingId:11});
    http.expectOne(req=>req.url.endsWith('/deposits/11')).flush({...room,amount:'3000.00',can_pay:true});
    expect(panel.depositBooking()).toBe(11);expect(panel.rentMonth).toBe('');expect(panel.option()?.monthly_rate).toBe('3000.00');
    panel.proof.set(payment.proof_image);panel.requestSubmit();panel.requestSubmit();
    const request=http.expectOne(req=>req.url.endsWith('/deposits/11/receipt'));
    expect(request.request.body).toMatchObject({bookingId:11,amount:3000,paymentFor:'deposit',rentMonth:'',proofImage:payment.proof_image});
    const changed=vi.spyOn(panel.changed,'emit');request.flush({...payment,payment_for:'deposit',rent_month:null});
    expect(panel.mode()).toBeNull();expect(changed).toHaveBeenCalledWith(expect.stringContaining('Deposit receipt submitted'));
  });
  it('blocks a settled or pending deposit and ignores a response after closing',()=>{
    panel.openDeposit({requestId:1,bookingId:11});http.expectOne(req=>req.url.endsWith('/deposits/11')).flush({...room,amount:'0.00',can_pay:false});
    panel.requestSubmit();http.expectNone(req=>req.method==='POST');expect(panel.error()).toContain('Select your leased room');expect(panel.options()).toEqual([]);
    panel.openDeposit({requestId:2,bookingId:11});const request=http.expectOne(req=>req.url.endsWith('/deposits/11'));panel.close();request.flush({...room,amount:'3000.00',can_pay:true});expect(panel.mode()).toBeNull();expect(panel.options()).toEqual([]);
  });
  it('reviews a tenant deposit receipt without treating it as monthly rent',()=>{
    panel.user={...panel.user,role:'owner'};const deposit={...payment,payment_for:'deposit',rent_month:null};
    panel.openDetails(deposit);http.expectOne(req=>req.url.endsWith('/1')).flush(deposit);expect(panel.canReview()).toBe(true);
    panel.requestReview('paid');panel.receiptReceivedConfirmed=true;panel.review();
    http.expectOne(req=>req.method==='PUT').flush({...deposit,payment_status:'paid'});expect(panel.details()?.payment_for).toBe('deposit');expect(panel.details()?.rent_month).toBeNull();expect(panel.mode()).toBe('details');expect(panel.reviewAction()).toBeNull();
  });


 it('uploads one receipt for the current monthly total without a rent month selection',()=>{
   const invoice={key:'7:account',owner_id:7,total:'2000.00',items:[{id:'rent:11:2026-11',type:'rent' as const,booking_id:11,room_number:'106',boarding_house_name:'Garden House',month:'2026-11',amount:'1500.00',status:'due_today',can_pay:true},{id:'utility:51',type:'utility' as const,booking_id:12,room_number:'101',boarding_house_name:'Garden House',month:'2026-10',amount:'500.00',status:'unpaid',can_pay:true}]};
   panel.requestedMonthly={requestId:1,invoice};panel.openMonthly(panel.requestedMonthly);http.expectOne(req=>req.url.endsWith('/monthly-bills')).flush([invoice]);expect(panel.rentMonth).toBe('');expect(panel.option()?.monthly_rate).toBe('2000.00');panel.proof.set(payment.proof_image);panel.requestSubmit();panel.requestSubmit();const request=http.expectOne(req=>req.url.endsWith('/monthly-bills/receipt'));expect(request.request.body).toMatchObject({itemIds:['rent:11:2026-11','utility:51'],amount:2000,paymentFor:'combined',proofImage:payment.proof_image});const close=vi.spyOn(panel.paymentRequestClosed,'emit');request.flush({id:91,payment_for:'combined',payment_status:'pending'});expect(panel.mode()).toBeNull();expect(close).toHaveBeenCalledOnce();
 });
});
