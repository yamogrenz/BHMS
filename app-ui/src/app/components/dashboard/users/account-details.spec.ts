import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute,Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';
import { User } from '../../../models';

describe('Admin account details and document previews',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const owner:User = { id:2,full_name:'Alex Property Owner',email:'alex.owner@example.com',phone_number:'09171234567',role:'owner',is_active:true,owner_verification_status:'pending',government_id_image:'data:image/png;base64,aWQ=',business_documents:['data:image/png;base64,b25l','data:image/png;base64,dHdv'],created_at:'2026-10-01T04:30:00Z' };
  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:9,full_name:'Admin',email:'admin@example.com',role:'admin' }; dashboard.token = 'admin-token'; dashboard.users.set([owner]); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  it('opens the full registered account without mutating records or making extra requests',() => {
    dashboard.viewAccount(owner); expect(dashboard.selectedAccount()).toEqual(owner); expect(dashboard.users()).toEqual([owner]); expect(http.match(() => true)).toHaveLength(0);
  });
  it('keeps owner and tenant roles out of the admin details and preview flow',() => {
    for (const role of ['owner','tenant'] as const) { dashboard.user = { ...dashboard.user,role }; dashboard.viewAccount(owner); dashboard.openDocument(owner.government_id_image!); expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.selectedDocument()).toBeNull(); }
  });
  it('deduplicates business documents and includes legacy permit images',() => {
    expect(dashboard.accountBusinessDocuments({ ...owner,permit_image:owner.business_documents![0] })).toEqual(owner.business_documents);
    expect(dashboard.accountBusinessDocuments({ ...owner,business_documents:[],permit_image:'legacy-permit' })).toEqual(['legacy-permit']);
    expect(dashboard.accountDocumentCount(owner)).toBe(3); expect(dashboard.accountDocumentCount({ ...owner,government_id_image:undefined,business_documents:[] })).toBe(0);
  });
  it('provides safe fallback names, verification labels and registration dates',() => {
    expect(dashboard.accountInitials(owner)).toBe('AO'); expect(dashboard.accountInitials({ ...owner,full_name:'' })).toBe('AL'); expect(dashboard.accountInitials({ ...owner,full_name:'Single' })).toBe('SI');
    expect(dashboard.accountRegistrationDate(owner)).toBe(owner.created_at); expect(dashboard.accountRegistrationDate({ ...owner,created_at:'not-a-date' })).toBeNull(); expect(dashboard.accountRegistrationDate({ ...owner,created_at:undefined })).toBeNull();
    expect(dashboard.accountVerificationLabel({ ...owner,owner_verification_status:'not_required' })).toBe('not required'); expect(dashboard.accountVerificationLabel({ ...owner,owner_verification_status:undefined })).toBe('Not provided');
  });
  it('opens a named full-size preview and returns to details on Escape',() => {
    dashboard.viewAccount(owner); dashboard.openDocument(owner.government_id_image!,'Government-issued ID'); expect(dashboard.selectedDocumentLabel()).toBe('Government-issued ID'); expect(dashboard.selectedDocument()).toBe(owner.government_id_image);
    dashboard.onNavigationEscape(); expect(dashboard.selectedDocument()).toBeNull(); expect(dashboard.selectedAccount()).toEqual(owner);
    dashboard.onNavigationEscape(); expect(dashboard.selectedAccount()).toBeNull();
  });
  it('closes the document viewer together with its parent account card',() => {
    dashboard.viewAccount(owner); dashboard.openDocument(owner.government_id_image!); dashboard.closeAccountDetails(); expect(dashboard.selectedDocument()).toBeNull(); expect(dashboard.selectedAccount()).toBeNull();
  });
  it('shows fallback preview state without modifying uploaded image records',() => {
    dashboard.viewAccount(owner); dashboard.markAccountImageFailed(owner.government_id_image!); expect(dashboard.failedAccountImages().has(owner.government_id_image!)).toBe(true); expect(dashboard.selectedAccount()?.government_id_image).toBe(owner.government_id_image);
    dashboard.openDocument(owner.government_id_image!); dashboard.documentPreviewFailed.set(true); dashboard.closeDocument(); expect(dashboard.documentPreviewFailed()).toBe(false); dashboard.viewAccount(owner); expect(dashboard.failedAccountImages().size).toBe(0);
  });
  it('updates an open account from fresh database responses without changing its documents',() => {
    dashboard.viewAccount(owner); dashboard.load(); for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/users') ? [{ ...owner,owner_verification_status:'approved',is_active:false }] : []);
    expect(dashboard.selectedAccount()?.owner_verification_status).toBe('approved'); expect(dashboard.selectedAccount()?.is_active).toBe(false); expect(dashboard.canReviewOwner(dashboard.selectedAccount()!)).toBe(false); expect(dashboard.selectedAccount()?.business_documents).toEqual(owner.business_documents);
  });
  it('closes open account and document views if the account is removed from the directory',() => {
    dashboard.viewAccount(owner); dashboard.openDocument(owner.government_id_image!); dashboard.load(); for (const request of http.match(() => true)) request.flush([]); expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.selectedDocument()).toBeNull();
  });
  it('hands pending-owner decisions to the existing confirmation card without submitting immediately',() => {
    dashboard.viewAccount(owner); dashboard.verifyOwner(owner,'approved'); expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.ownerReview()?.accounts[0]).toEqual(owner); expect(http.match(() => true)).toHaveLength(0);
  });
  it('clears all account and document content on logout',() => {
    dashboard.viewAccount(owner); dashboard.openDocument(owner.government_id_image!); dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); expect(dashboard.selectedAccount()).toBeNull(); expect(dashboard.selectedDocument()).toBeNull();
  });
});
