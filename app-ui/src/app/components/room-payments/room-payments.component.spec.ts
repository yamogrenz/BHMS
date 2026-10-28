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
  const fill = () => { panel.referenceNumber = '1234567890123'; panel.proof.set(payment.proof_image); panel.requestSubmit(); };
  beforeEach(() => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-10T03:00:00Z'));
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    panel = TestBed.runInInjectionContext(() => new RoomPaymentsComponent());
    panel.user = { id: 2, role: 'tenant', full_name: 'Maria', email: 'maria@example.com' }; panel.token = 'tenant-token'; http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { panel.ngOnDestroy(); http.verify(); vi.unstubAllGlobals(); vi.useRealTimers(); });
  it('loads only server-provided eligible rooms and defaults fee/month without making a transfer', () => { openPay(); expect(panel.option()?.monthly_rate).toBe('1500.00'); expect(panel.rentMonth).toBe('2026-10'); expect(panel.accountReady()).toBe(true); expect(http.match(() => true)).toHaveLength(0); });
  it('does not allow payment when the owner has not configured a receiving account', () => { panel.openPay(); http.expectOne(req => req.url.endsWith('/options')).flush([{ ...room, gcash_number: null }]); panel.requestSubmit(); expect(panel.accountReady()).toBe(false); expect(panel.confirming()).toBe(false); expect(panel.error()).toContain('configured'); });
  it('requires valid lease month, reference and receipt', () => {
    openPay(); panel.rentMonth = '2026-09'; panel.requestSubmit(); expect(panel.error()).toContain('lease dates');
    panel.rentMonth = '2026-10'; panel.requestSubmit(); expect(panel.error()).toContain('reference');
    panel.referenceNumber = '1234567890123'; panel.requestSubmit(); expect(panel.error()).toContain('receipt'); expect(panel.confirming()).toBe(false);
  });
  it('requires confirmation of an actual transfer and prevents double submission', () => {
    openPay(); fill(); panel.submit(); expect(http.match(() => true)).toHaveLength(0);
    panel.transferConfirmed = true; const changed = vi.spyOn(panel.changed, 'emit'); panel.submit(); panel.submit(); panel.close();
    expect(panel.mode()).toBe('pay'); expect(panel.busy()).toBe(true);
    const request = http.expectOne(req => req.method === 'POST'); expect(request.request.body).toEqual({ bookingId: 11, amount: 1500, paymentFor: 'rent', paymentMethod: 'gcash', rentMonth: '2026-10', referenceNumber: '1234567890123', proofImage: payment.proof_image, gcashAccountName: room.gcash_account_name, gcashNumber: room.gcash_number }); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    request.flush(payment); expect(panel.mode()).toBeNull(); expect(changed).toHaveBeenCalledWith(expect.stringContaining('pending owner verification'));
  });
  it('keeps duplicate/backend errors visible without clearing the receipt and allows retry', () => {
    openPay(); fill(); panel.transferConfirmed = true; panel.submit();
    http.expectOne(req => req.method === 'POST').flush({ message: 'Already submitted for this month' }, { status: 409, statusText: 'Conflict' });
    expect(panel.busy()).toBe(false); expect(panel.proof()).toBe(payment.proof_image); expect(panel.error()).toContain('Already submitted'); panel.cancelConfirmation(); expect(panel.confirming()).toBe(false);
  });
  it('bounds the default month and clears old transfer evidence when changing rooms', () => {
    panel.openPay(); http.expectOne(req => req.url.endsWith('/options')).flush([{ ...room, start_month: '2026-11' }]); expect(panel.rentMonth).toBe('2026-11');
    panel.proof.set(payment.proof_image); panel.referenceNumber = '1234567'; panel.onRoomChange(); expect(panel.proof()).toBe(''); expect(panel.referenceNumber).toBe('');
  });
  it('rejects unsupported or oversized receipt files', () => {
    openPay(); const select = (file: File) => ({ target: { files: [file], value: 'receipt' } }) as unknown as Event;
    panel.selectProof(select(new File(['svg'], 'receipt.svg', { type: 'image/svg+xml' }))); expect(panel.error()).toContain('JPG');
    panel.selectProof(select(new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'receipt.png', { type: 'image/png' }))); expect(panel.error()).toContain('5 MB');
  });
  it('ignores a late file read after closing the payment card', () => {
    let reader: { result: string; onload: (() => void) | null };
    vi.stubGlobal('FileReader', class { result = payment.proof_image; onload = null; onerror = null; readAsDataURL() { reader = this; } });
    openPay(); panel.selectProof({ target: { files: [new File(['png'], 'receipt.png', { type: 'image/png' })], value: 'receipt' } } as unknown as Event);
    expect(panel.reading()).toBe(true); panel.close(); reader!.onload!(); expect(panel.proof()).toBe(''); expect(panel.reading()).toBe(false);
  });
  it('ignores a late response after logout', () => {
    openPay(); fill(); panel.transferConfirmed = true; panel.submit(); const request = http.expectOne(req => req.method === 'POST'); const changed = vi.spyOn(panel.changed, 'emit');
    panel.token = ''; panel.ngOnChanges({ token: new SimpleChange('tenant-token', '', false) }); request.flush(payment); expect(panel.mode()).toBeNull(); expect(changed).not.toHaveBeenCalled();
  });
  it('loads a receipt through the authenticated details endpoint', () => { panel.openDetails(payment); const request = http.expectOne(req => req.url.endsWith('/1')); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token'); request.flush(payment); expect(panel.details()?.proof_image).toBe(payment.proof_image); expect(panel.canReview()).toBe(false); });
  it('only owners can verify, and requires an explicit review confirmation', () => {
    panel.user = { ...panel.user, id: 7, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    expect(panel.canReview()).toBe(true); panel.review(); expect(http.match(() => true)).toHaveLength(0); panel.requestReview('paid'); panel.review(); expect(http.match(() => true)).toHaveLength(0); expect(panel.error()).toContain('actually received'); panel.receiptReceivedConfirmed = true; panel.review(); panel.review();
    const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.body).toEqual({ paymentStatus: 'paid', reviewNote: '',receiptConfirmed:true }); request.flush({ ...payment, payment_status: 'paid' }); expect(panel.mode()).toBeNull();
  });
  it('requires fresh receipt confirmation after canceling an owner review',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    panel.requestReview('paid'); panel.receiptReceivedConfirmed = true; panel.cancelConfirmation(); panel.requestReview('paid'); expect(panel.receiptReceivedConfirmed).toBe(false); panel.review(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('keeps owner receipt review conflicts visible and does not claim receipt was confirmed',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    const changed = vi.spyOn(panel.changed,'emit'); panel.requestReview('paid'); panel.receiptReceivedConfirmed = true; panel.review();
    http.expectOne(req => req.method === 'PUT').flush({ message:'Already reviewed. Refresh this payment.' },{ status:409,statusText:'Conflict' });
    expect(panel.busy()).toBe(false); expect(panel.mode()).toBe('details'); expect(changed).not.toHaveBeenCalled(); expect(panel.error()).toContain('Already reviewed');
  });
  it('lets the owner confirm a gateway payment only through the provider check, never a manual update',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment,payment_provider:'paymongo',gateway_attempt_id:'attempt-owner' });
    expect(panel.canCheckGateway()).toBe(true); expect(panel.canReview()).toBe(false); panel.checkGateway('another-attempt'); expect(http.match(() => true)).toHaveLength(0);
    const changed = vi.spyOn(panel.changed,'emit'); panel.checkGateway(); panel.checkGateway(); const request = http.expectOne(req => req.url.endsWith('/gateway/attempt-owner')); expect(request.request.method).toBe('GET');
    request.flush({ paymentStatus:'paid',testMode:false }); expect(changed).toHaveBeenCalledWith(expect.stringContaining('automatically verified')); expect(panel.mode()).toBeNull(); expect(http.match(req => req.method === 'PUT')).toHaveLength(0);
  });
  it('does not allow admins, paid payments, or manual receipts to use the owner provider check',() => {
    panel.user = { ...panel.user,role:'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment); expect(panel.canCheckGateway()).toBe(false); panel.checkGateway('attempt-owner');
    panel.details.set({ ...payment,payment_status:'paid',payment_provider:'paymongo',gateway_attempt_id:'attempt-owner' }); expect(panel.canCheckGateway()).toBe(false); panel.checkGateway();
    panel.user = { ...panel.user,role:'admin' }; panel.details.set({ ...payment,payment_provider:'paymongo',gateway_attempt_id:'attempt-owner' }); expect(panel.canCheckGateway()).toBe(false); panel.checkGateway(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('declining requires a reason and sends it to the owner review API', () => {
    panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush(payment);
    panel.requestReview('failed'); panel.review(); expect(panel.error()).toContain('Explain'); panel.reviewNote = 'Reference not found'; panel.review(); const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.body.reviewNote).toBe('Reference not found'); request.flush({});
  });
  it('does not permit review of already paid submissions', () => { panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment, payment_status: 'paid' }); panel.requestReview('paid'); expect(panel.canReview()).toBe(false); expect(panel.reviewAction()).toBeNull(); });
  it('requires a valid receiving account and confirmation before saving it', () => {
    panel.user = { ...panel.user, role: 'owner' }; panel.openSettings(); http.expectOne(req => req.url.endsWith('/settings')).flush([{ id: 1, name: 'Cozy House' }]);
    panel.requestSettingsSave(); expect(panel.confirming()).toBe(false); panel.accountName = 'Owner Account'; panel.accountNumber = '+63 917 123 4567'; panel.requestSettingsSave(); expect(panel.accountNumber).toBe('09171234567');
    panel.saveSettings(); panel.saveSettings(); const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.url).toContain('/settings/1'); expect(request.request.body).toEqual({ accountName: 'Owner Account', accountNumber: '09171234567' }); request.flush({ id: 1, name: 'Cozy House' }); expect(panel.mode()).toBeNull();
  });
  it('Escape cancels the confirmation first, then closes the form', () => { openPay(); fill(); const event = { key: 'Escape', preventDefault: vi.fn() } as unknown as KeyboardEvent; panel.onModalKeydown(event); expect(panel.confirming()).toBe(false); expect(panel.mode()).toBe('pay'); panel.onModalKeydown(event); expect(panel.mode()).toBeNull(); });
  const openGateway = () => { panel.openPay(); http.expectOne(req => req.url.endsWith('/options')).flush([{ ...room, gateway_ready: true, gateway_test_mode: true, gcash_number: null }]); };
  const merchant = { ownerId:7,connected:false,saved:false,source:'platform',mode:'live' as 'live'|'test'|null,canConfigure:true,setupMessage:null as string|null,liveAllowed:true,active:true,invitationStatus:null as string|null,signupUrl:null as string|null };
  const openMerchant = (value = merchant) => { panel.user = { ...panel.user,id:7,role:'owner' }; panel.openMerchant(); http.expectOne(req => req.url.endsWith('/merchant-connection')).flush(value); };
  const fillMerchant = () => { panel.merchantPassword = 'Owner password'; panel.merchantOwnershipConfirmed = true; };
  it('lets owners open onboarding without loading any merchant API key fields', () => {
    panel.openMerchant(); expect(http.match(() => true)).toHaveLength(0); openMerchant(); expect(panel.merchant()?.ownerId).toBe(7); expect('merchantKey' in panel).toBe(false);
  });
  it('requires BHMS password, consent and a separate confirmation before inviting', () => {
    openMerchant(); panel.requestMerchantConnect(); expect(panel.confirming()).toBe(false); fillMerchant(); panel.requestMerchantConnect(); expect(panel.confirming()).toBe(true); expect(panel.merchantAction()).toBe('connect');
  });
  it('blocks invitation when platform onboarding is unavailable', () => {
    openMerchant({...merchant,canConfigure:false}); fillMerchant(); panel.requestMerchantConnect(); expect(panel.confirming()).toBe(false);http.expectNone(()=>true);
  });
  it('sends consent without API keys, clears the password, prevents duplicates and presents onboarding', () => {
    openMerchant(); fillMerchant(); panel.requestMerchantConnect(); const changed = vi.spyOn(panel.changed,'emit'); panel.saveMerchant(); panel.saveMerchant();
    const request=http.expectOne(req=>req.method==='POST' && req.url.endsWith('/merchant-connection'));
    expect(request.request.body).toEqual({password:'Owner password',consent:true});expect(panel.merchantPassword).toBe('');
    request.flush({...merchant,saved:true,invitationStatus:'pending',signupUrl:'https://dashboard.paymongo.com/signup?email=owner%40example.test&invitation_code=lr_example123'});
    expect(panel.mode()).toBe('merchant');expect(panel.confirming()).toBe(false);expect(panel.onboardingUrl()).toContain('dashboard.paymongo.com/signup');expect(changed).toHaveBeenCalled();
  });
  it('keeps uncertain invitation errors visible without retrying or restoring passwords',()=>{
    openMerchant();fillMerchant();panel.requestMerchantConnect();panel.saveMerchant();http.expectOne(req=>req.method==='POST').flush({message:'Invitation awaiting reconciliation'},{status:502,statusText:'Bad Gateway'});
    expect(panel.error()).toContain('reconciliation');expect(panel.merchantPassword).toBe('');expect(panel.confirming()).toBe(false);
  });
  it('requires password and confirmation to disable online payments and preserves pending conflicts',()=>{
    openMerchant({...merchant,connected:true,saved:true});panel.requestMerchantDisconnect();expect(panel.confirming()).toBe(false);panel.merchantPassword='Owner password';panel.requestMerchantDisconnect();panel.saveMerchant();
    const request=http.expectOne(req=>req.method==='DELETE');expect(request.request.body).toEqual({password:'Owner password'});request.flush({message:'Reconcile pending checkouts first'},{status:409,statusText:'Conflict'});expect(panel.error()).toContain('pending');expect(panel.mode()).toBe('merchant');
  });
  it('checks activation and capabilities without claiming that invitation acceptance enables GCash',()=>{
    openMerchant({...merchant,saved:true,invitationStatus:'accepted'});panel.refreshMerchant();http.expectOne(req=>req.url.endsWith('/merchant-connection/refresh')).flush({...merchant,saved:true,connected:false,activationStatus:'activated',gcashEnabled:false});expect(panel.merchant()?.connected).toBe(false);
  });
  it('re-enables the existing linked owner rather than creating another invitation',()=>{
    openMerchant({...merchant,saved:true,active:false});fillMerchant();panel.requestMerchantConnect();panel.saveMerchant();http.expectOne(req=>req.url.endsWith('/merchant-connection/enable')).flush({...merchant,saved:true,connected:true});expect(panel.merchant()?.connected).toBe(true);
  });
  it('only opens official PayMongo onboarding links',()=>{
    openMerchant();for(const signupUrl of ['javascript:alert(1)','https://evil.example/signup','https://dashboard.paymongo.com.evil.example/signup','http://dashboard.paymongo.com/signup','https://user:pass@dashboard.paymongo.com/signup']){panel.merchant.set({...merchant,signupUrl});expect(panel.onboardingUrl()).toBeNull();}
  });
  it('admin invites the selected owner through a scoped endpoint and never sends a merchant key',()=>{
    panel.user={...panel.user,id:1,role:'admin'};panel.openMerchant();http.expectOne(req=>req.url.endsWith('/merchant-connection/owners')).flush({configured:true,live:true,owners:[{id:7,name:'Owner',email:'owner@example.test',connection:merchant}]});
    fillMerchant();panel.requestMerchantConnect();panel.saveMerchant();const request=http.expectOne(req=>req.url.endsWith('/owners/7/invite'));expect(request.request.body).toEqual({password:'Owner password',consent:true});request.flush({...merchant,saved:true});
  });
  it('admin confirms recovery of the existing invitation instead of replacing it',()=>{
    panel.user={...panel.user,id:1,role:'admin'};panel.openMerchant();http.expectOne(req=>req.url.endsWith('/owners')).flush({configured:true,live:true,owners:[{id:7,name:'Owner',email:'owner@example.test',connection:{...merchant,saved:true,invitationStatus:'unknown'}}]});
    panel.merchantPassword='Admin password';panel.recoveryInvitationId='lr_recover123';panel.refreshMerchant();expect(panel.confirming()).toBe(true);panel.saveMerchant();const request=http.expectOne(req=>req.url.endsWith('/owners/7/refresh'));expect(request.request.body.invitationId).toBe('lr_recover123');request.flush({...merchant,saved:true});
  });
  it('protects unsaved approval and ignores late results after logout',()=>{
    openMerchant();fillMerchant();panel.close();expect(panel.discarding()).toBe(true);panel.discardEdits();expect(panel.merchantPassword).toBe('');
    openMerchant();fillMerchant();panel.requestMerchantConnect();panel.saveMerchant();const request=http.expectOne(req=>req.method==='POST');const changed=vi.spyOn(panel.changed,'emit');panel.token='';panel.ngOnChanges({token:new SimpleChange('token','',false)});request.flush({...merchant,connected:true});expect(changed).not.toHaveBeenCalled();expect(panel.merchant()).toBeNull();
  });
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
  it('does not send any credential request when server setup is incomplete', () => { openMerchant({ ...merchant,canConfigure:false,setupMessage:'Public HTTPS URL missing' }); fillMerchant(); panel.requestMerchantConnect(); expect(panel.confirming()).toBe(false); expect(http.match(() => true)).toHaveLength(0); });
  it('prefers automatic checkout without requiring a manual account number or uploaded receipt', () => { openGateway(); expect(panel.gatewayReady()).toBe(true); expect(panel.manualTransfer()).toBe(false); panel.requestSubmit(); expect(panel.confirming()).toBe(false); panel.requestCheckout(); expect(panel.confirming()).toBe(true); });
  it('requires checkout confirmation and posts only the booking/month, never a client fee or paid status', () => {
    openGateway(); const navigate = vi.spyOn(panel, 'navigateToCheckout').mockImplementation(() => {}); panel.checkout(); expect(http.match(() => true)).toHaveLength(0);
    panel.requestCheckout(); panel.checkout(); expect(http.match(() => true)).toHaveLength(0); panel.monthlyPaymentApproved = true; panel.checkout(); panel.checkout(); const request = http.expectOne(req => req.url.endsWith('/gateway/checkout'));
    expect(request.request.body).toEqual({ bookingId: 11, rentMonth: '2026-10',approvalConfirmed:true }); expect(request.request.headers.get('Authorization')).toBe('Bearer tenant-token');
    request.flush({ attemptId: 'test', paymentId: 1, paymentStatus: 'pending', checkoutUrl: 'https://checkout.paymongo.com/cs_test', testMode: true });
    expect(navigate).toHaveBeenCalledWith('https://checkout.paymongo.com/cs_test'); expect(panel.busy()).toBe(true);
  });
  it('rejects a malicious checkout redirect and preserves safe retry errors', () => {
    openGateway(); const navigate = vi.spyOn(panel, 'navigateToCheckout'); panel.requestCheckout(); panel.monthlyPaymentApproved = true; panel.checkout();
    http.expectOne(req => req.url.endsWith('/gateway/checkout')).flush({ paymentStatus: 'pending', checkoutUrl: 'https://evil.example' });
    expect(navigate).not.toHaveBeenCalled(); expect(panel.error()).toContain('second payment'); expect(panel.busy()).toBe(false);
    panel.checkout(); http.expectOne(req => req.url.endsWith('/gateway/checkout')).flush({ message: 'Already submitted' }, { status: 409, statusText: 'Conflict' }); expect(panel.error()).toBe('Already submitted');
  });
  it('validates lease bounds for checkout and can switch to the existing manual flow', () => { openGateway(); panel.rentMonth = '2026-09'; panel.requestCheckout(); expect(panel.confirming()).toBe(false); panel.showManualTransfer(); expect(panel.manualTransfer()).toBe(true); });
  it('does not let owners manually approve a gateway payment', () => { panel.user = { ...panel.user, role: 'owner' }; panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment, payment_provider: 'paymongo' }); expect(panel.canReview()).toBe(false); panel.requestReview('paid'); expect(panel.reviewAction()).toBeNull(); });
  it('checks provider confirmation before telling the tenant a pending gateway payment was paid', () => {
    const changed = vi.spyOn(panel.changed, 'emit'); panel.openDetails(payment); http.expectOne(req => req.url.endsWith('/1')).flush({ ...payment, payment_provider: 'paymongo', gateway_attempt_id: 'attempt-1' });
    panel.checkGateway(); panel.checkGateway(); const request = http.expectOne(req => req.url.endsWith('/gateway/attempt-1')); request.flush({ paymentStatus: 'pending', testMode: false });
    expect(changed).toHaveBeenCalledWith(expect.stringContaining('not confirmed yet'));
  });
  it('clearly labels test payments and announces provider-verified payment updates', () => {
    expect(panel.statusLabel({ ...payment, payment_provider: 'paymongo', gateway_livemode: false })).toBe('TEST · Awaiting GCash payment');
    const changed = vi.spyOn(panel.changed, 'emit'); panel.checkGateway('attempt-1'); http.expectOne(req => req.url.endsWith('/gateway/attempt-1')).flush({ paymentStatus: 'paid', testMode: true });
    expect(changed).toHaveBeenCalledWith(expect.stringContaining('no real rent received'));
  });
  it('does not mistake the success return URL for a paid payment', () => {
    const originalUrl = window.location.href; const id = '00000000-0000-4000-8000-000000000001';
    window.history.replaceState(null, '', `?tab=payments&checkout=${id}&gateway_return=success`);
    const changed = vi.spyOn(panel.changed, 'emit'); panel.ngOnChanges({ token: new SimpleChange('', panel.token, true) });
    expect(changed).not.toHaveBeenCalled(); http.expectOne(req => req.url.endsWith(`/gateway/${id}`)).flush({ paymentStatus: 'pending', testMode: false });
    expect(changed).toHaveBeenCalledWith(expect.stringContaining('not confirmed yet')); expect(window.location.search).not.toContain('gateway_return'); window.history.replaceState(null, '', originalUrl);
  });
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
  it('requires renewed monthly consent after canceling and re-opening confirmation',() => {
    openGateway(); panel.requestCheckout(); panel.monthlyPaymentApproved = true; panel.cancelConfirmation(); panel.requestCheckout(); expect(panel.monthlyPaymentApproved).toBe(false); panel.checkout(); expect(http.match(req => req.method === 'POST')).toHaveLength(0);
  });
});
