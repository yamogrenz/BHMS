import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute,Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';
import { User } from '../../../models';

describe('Admin scrollable user records and search',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const accounts:User[] = [
    { id:1,full_name:'Maria Santos',email:'maria.santos@example.com',role:'tenant',is_active:true },
    { id:2,full_name:'Alex Property Owner',email:'alex.owner@example.com',role:'owner',is_active:true,owner_verification_status:'pending' },
    { id:3,full_name:'Alex Admin',email:'admin@example.com',role:'admin',is_active:false },
    { id:4,full_name:'',email:'unnamed@example.com',role:'tenant',is_active:true },
  ];
  const finishDeletionCheck = (counts:Record<number,Record<string,number>> = {}) => {
    const checked = dashboard.pendingUserDeletion()!.map(account => ({ ...account,linkedRecords:Object.keys(counts[Number(account.id)] || {}).filter(key => counts[Number(account.id)][key] > 0),linkedRecordCounts:counts[Number(account.id)] || {} }));
    const request = http.expectOne(req => req.url.endsWith('/users/deletion-check')); expect(request.request.method).toBe('GET');
    request.flush({ accounts:checked,canDelete:checked.every(account => !account.linkedRecords.length) });
  };
  const openDeletion = (selected:User[]) => { dashboard.requestUserDeletion(selected); finishDeletionCheck(); };
  const refreshUsers = (records:User[] = accounts) => {
    dashboard.load(); for (const request of http.match(() => true)) request.flush(request.request.url.endsWith('/users') ? records : []);
  };
  beforeEach(() => {
    vi.useFakeTimers();
    localStorage.removeItem('bhms:admin:9:users-seen-ids'); localStorage.removeItem('bhms:admin:10:users-seen-ids');
    TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:9,full_name:'Admin',email:'admin@example.com',role:'admin' }; dashboard.token = 'admin-token'; dashboard.users.set(accounts); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  it('uses public UUIDs for owner reviews and account deletion while keeping internal selection IDs',()=>{
    const owner={...accounts[1],public_id:'3ca7cb6b-1f64-42ec-8c1d-3911659d24ca'};
    dashboard.verifyOwner(owner,'approved');dashboard.confirmOwnerReview();
    const review=http.expectOne(req=>req.url.endsWith('/users/owner-verifications'));
    expect(review.request.body.owners[0].id).toBe(owner.public_id);review.flush([{...owner,owner_verification_status:'approved'}]);
    const tenant={...accounts[0],public_id:'9a28c5d8-0588-477d-88d2-8c99526778a4'};
    dashboard.requestUserDeletion([tenant]);const preview=http.expectOne(req=>req.url.endsWith('/users/deletion-check'));
    expect(preview.request.params.get('ids')).toBe(tenant.public_id);preview.flush({accounts:[{...tenant,linkedRecords:[],linkedRecordCounts:{}}],canDelete:true});
    dashboard.userDeleteAcknowledged=true;dashboard.confirmUserDeletion();
    const deletion=http.expectOne(req=>req.url.endsWith('/users/bulk-delete'));
    expect(deletion.request.body.userIds).toEqual([tenant.public_id]);deletion.flush({deletedIds:[tenant.id]});
  });
  it('filters invited managers separately and keeps pending identity reviews available', () => {
    const manager:User={...accounts[1],id:5,full_name:'Invited Manager',account_type:'manager',owner_onboarding_required:true,owner_application_status:'pending'};
    dashboard.users.set([...accounts,manager]);
    dashboard.userRoleFilter='manager'; expect(dashboard.filteredUsers().map(account=>account.id)).toEqual([5]);
    dashboard.userRoleFilter='owner'; expect(dashboard.filteredUsers().map(account=>account.id)).toEqual([2]);
    dashboard.userRoleFilter='all'; dashboard.userVerificationFilter='pending'; expect(dashboard.filteredUsers().map(account=>account.id)).toEqual([2,5]);
    expect(dashboard.canReviewOwner(manager)).toBe(true);
    dashboard.userVerificationFilter='all'; dashboard.userRoleFilter='manager'; dashboard.users.set([{...manager,owner_application_status:'approved',owner_verification_status:'approved'}]);
    expect(dashboard.filteredUsers()[0].id).toBe(5); expect(manager.role).toBe('owner');
  });
  it('matches partial names without case sensitivity',() => { dashboard.userSearchQuery = 'MARIA'; expect(dashboard.filteredUsers().map(account => account.id)).toEqual([1]); });
  it('establishes a baseline without announcing existing accounts as new registrations',() => {
    refreshUsers(); expect(dashboard.newUserCount()).toBe(0); expect(JSON.parse(localStorage.getItem('bhms:admin:9:users-seen-ids')!)).toEqual(['1','2','3','4']);
  });
  it('counts each new account once across polls, regardless of its role or verification status',() => {
    refreshUsers(); const newAccounts:User[] = [{ ...accounts[0],id:5 },{ ...accounts[1],id:6,owner_verification_status:'approved' }];
    refreshUsers([...accounts,...newAccounts]); expect(dashboard.newUserCount()).toBe(2);
    refreshUsers([...accounts,{ ...newAccounts[1],is_active:false },newAccounts[0]]); expect(dashboard.newUserCount()).toBe(2);
    refreshUsers([...accounts,...newAccounts,{ ...accounts[0],id:7,role:'guest' }]); expect(dashboard.newUserCount()).toBe(3);
  });
  it('clears the badge when opening Users and counts subsequent registrations separately',() => {
    refreshUsers(); refreshUsers([...accounts,{ ...accounts[0],id:5 }]); expect(dashboard.newUserCount()).toBe(1);
    dashboard.go('users'); expect(dashboard.newUserCount()).toBe(0); expect(JSON.parse(localStorage.getItem('bhms:admin:9:users-seen-ids')!)).toContain('5');
    refreshUsers([...accounts,{ ...accounts[0],id:5 },{ ...accounts[0],id:6 }]); expect(dashboard.newUserCount()).toBe(1);
  });
  it('does not generate registration notifications for edits, review decisions, deactivation or deletion',() => {
    refreshUsers(); refreshUsers([{ ...accounts[0],full_name:'Updated Name' },{ ...accounts[1],is_active:false,owner_verification_status:'approved' }]); expect(dashboard.newUserCount()).toBe(0);
    dashboard.go('users'); expect(JSON.parse(localStorage.getItem('bhms:admin:9:users-seen-ids')!)).toEqual(['1','2','3','4']); refreshUsers(accounts); expect(dashboard.newUserCount()).toBe(0);
  });
  it('keeps unread registrations across refreshes and isolates read state for each administrator',() => {
    refreshUsers(); const updated = [...accounts,{ ...accounts[0],id:5 }]; refreshUsers(updated); expect(dashboard.newUserCount()).toBe(1);
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:9,full_name:'Admin',email:'admin@example.com',role:'admin' }; dashboard.token = 'admin-token'; refreshUsers(updated); expect(dashboard.newUserCount()).toBe(1);
    dashboard.user = { ...dashboard.user,id:10 }; dashboard.ngOnChanges({ user:{ currentValue:dashboard.user,previousValue:{ id:9 },firstChange:false,isFirstChange:() => false } }); refreshUsers(updated); expect(dashboard.newUserCount()).toBe(0);
    expect(JSON.parse(localStorage.getItem('bhms:admin:9:users-seen-ids')!)).toEqual(['1','2','3','4']); expect(JSON.parse(localStorage.getItem('bhms:admin:10:users-seen-ids')!)).toContain('5');
  });
  it('does not show a badge to owners or tenants or after logout',() => {
    refreshUsers(); refreshUsers([...accounts,{ ...accounts[0],id:5 }]); expect(dashboard.newUserCount()).toBe(1);
    for (const role of ['owner','tenant'] as const) { dashboard.user = { ...dashboard.user,role }; expect(dashboard.newUserCount()).toBe(0); }
    dashboard.user = { ...dashboard.user,role:'admin' }; dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); expect(dashboard.newUserCount()).toBe(0);
  });
  it('handles an empty initial directory and excludes the signed-in account from the badge',() => {
    refreshUsers([]); refreshUsers([dashboard.user]); expect(dashboard.newUserCount()).toBe(0); refreshUsers([dashboard.user,{ ...accounts[0],id:10 }]); expect(dashboard.newUserCount()).toBe(1);
  });
  it('does not lose precision for PostgreSQL bigint registration identifiers',() => {
    const original = { ...accounts[0],id:'9007199254740993' as unknown as number }; refreshUsers([original]); refreshUsers([original,{ ...original,id:'9007199254740994' as unknown as number }]); expect(dashboard.newUserCount()).toBe(1);
  });
  it('recovers safely from malformed browser storage',() => {
    localStorage.setItem('bhms:admin:9:users-seen-ids','not-valid-json'); refreshUsers(); expect(dashboard.newUserCount()).toBe(0); refreshUsers([...accounts,{ ...accounts[0],id:5 }]); expect(dashboard.newUserCount()).toBe(1);
  });
  it('counts registrations that arrive out of order without relying on the largest account ID',() => {
    refreshUsers([dashboard.user]); refreshUsers([dashboard.user,{ ...accounts[0],id:5 }]); expect(dashboard.newUserCount()).toBe(1);
  });
  it('keeps the notification usable when browser storage is blocked',() => {
    const read = vi.spyOn(Storage.prototype,'getItem').mockImplementation(() => { throw new Error('Storage blocked'); });
    const write = vi.spyOn(Storage.prototype,'setItem').mockImplementation(() => { throw new Error('Storage blocked'); });
    try { refreshUsers(); refreshUsers([...accounts,{ ...accounts[0],id:5 }]); expect(dashboard.newUserCount()).toBe(1); dashboard.go('users'); expect(dashboard.newUserCount()).toBe(0); } finally { read.mockRestore(); write.mockRestore(); }
  });
  it('shows Review only for owners with pending verification',() => {
    expect(dashboard.canReviewOwner(accounts[1])).toBe(true);
    for (const status of ['approved','rejected','not_required',undefined]) expect(dashboard.canReviewOwner({ ...accounts[1],owner_verification_status:status })).toBe(false);
    for (const role of ['tenant','admin','guest'] as const) expect(dashboard.canReviewOwner({ ...accounts[1],role })).toBe(false);
  });
  it('limits bulk review to pending owners without removing other accounts from the selection',() => {
    dashboard.users.set([...accounts,{ ...accounts[1],id:5,owner_verification_status:'approved' },{ ...accounts[1],id:6,owner_verification_status:'rejected' }]);
    dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toEqual([1,2,3,4,5,6]); expect(dashboard.selectedReviewOwners().map(account => account.id)).toEqual([2]);
    dashboard.toggleUserSelection(accounts[1]); expect(dashboard.selectedReviewOwners()).toEqual([]); expect(dashboard.selectedUsers()).toHaveLength(5);
  });
  it('does not open a review confirmation for an already approved or rejected owner',() => {
    for (const owner_verification_status of ['approved','rejected','not_required']) {
      dashboard.verifyOwner({ ...accounts[1],owner_verification_status },'approved'); expect(dashboard.ownerReview()).toBeNull();
    }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('removes review eligibility immediately after approving a pending owner',() => {
    dashboard.verifyOwner(accounts[1],'approved'); dashboard.confirmOwnerReview(); http.expectOne(req => req.method === 'POST').flush([{ ...accounts[1],owner_verification_status:'approved' }]);
    expect(dashboard.canReviewOwner(dashboard.users()[1])).toBe(false);
    dashboard.toggleUserSelection(); expect(dashboard.selectedReviewOwners()).toEqual([]);
  });
  it('selects accounts of every role and clears selection when filters change',() => { dashboard.toggleUserSelection(accounts[0]); expect(dashboard.selectedUserIds()).toEqual([1]); dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toEqual([1,2,3,4]); expect(dashboard.allUsersSelected()).toBe(true); expect(dashboard.selectedReviewOwners().map(user => user.id)).toEqual([2]); dashboard.onUserFiltersChanged(); expect(dashboard.selectedUserIds()).toEqual([]); });
  it('opens a confirmation without saving and canceling does not change verification',() => { dashboard.verifyOwner(accounts[1],'approved'); expect(dashboard.ownerReview()?.accounts[0].id).toBe(2); expect(http.match(() => true)).toHaveLength(0); dashboard.cancelOwnerReview(); expect(dashboard.ownerReview()).toBeNull(); expect(dashboard.users()[1].owner_verification_status).toBe('pending'); });
  it('confirms selected owners once, sends expected statuses, and preserves activation and documents',() => {
    const owner = { ...accounts[1],business_documents:['saved-document'] }; dashboard.users.set([owner]); dashboard.requestOwnerReview('approved',[owner]); dashboard.confirmOwnerReview(); dashboard.confirmOwnerReview();
    const request = http.expectOne(req => req.url.endsWith('/users/owner-verifications')); expect(request.request.body).toEqual({ verificationStatus:'approved',owners:[{ id:2,expectedStatus:'pending' }] }); request.flush([{ id:2,role:'owner',owner_verification_status:'approved',is_active:true }]); expect(dashboard.users()[0].owner_verification_status).toBe('approved'); expect(dashboard.users()[0].business_documents).toEqual(['saved-document']); expect(dashboard.ownerReview()).toBeNull();
  });
  it('shows server conflicts and retains the decision for review without a success message',() => { dashboard.verifyOwner(accounts[1],'rejected'); dashboard.confirmOwnerReview(); http.expectOne(req => req.method === 'POST').flush({ message:'The verification changed. Refresh first.' },{ status:409,statusText:'Conflict' }); expect(dashboard.ownerReviewError()).toContain('Refresh'); expect(dashboard.reviewingOwners()).toBe(false); expect(dashboard.users()[1].owner_verification_status).toBe('pending'); expect(dashboard.ownerReview()).not.toBeNull(); });
  it('does not let owners or tenants review accounts',() => { dashboard.user = { ...dashboard.user,role:'owner' }; dashboard.verifyOwner(accounts[1],'approved'); dashboard.confirmOwnerReview(); expect(dashboard.ownerReview()).toBeNull(); expect(http.match(() => true)).toHaveLength(0); });
  it('normalizes PostgreSQL bigint account identifiers before submitting a review',() => { const owner = { ...accounts[1],id:'2' as unknown as number }; dashboard.verifyOwner(owner,'approved'); dashboard.confirmOwnerReview(); const request = http.expectOne(req => req.method === 'POST'); expect(request.request.body.owners[0].id).toBe(2); request.flush([{ ...owner,owner_verification_status:'approved' }]); });
  it('does not let an older dashboard refresh overwrite a newly confirmed owner status',() => { dashboard.load(); const old = http.match(() => true); dashboard.verifyOwner(accounts[1],'approved'); dashboard.confirmOwnerReview(); http.expectOne(req => req.method === 'POST').flush([{ ...accounts[1],owner_verification_status:'approved' }]); for (const request of old) request.flush(request.request.url.endsWith('/users') ? accounts : []); expect(dashboard.users()[1].owner_verification_status).toBe('approved'); });
  it('ignores late review responses after logout',() => { dashboard.verifyOwner(accounts[1],'approved'); dashboard.confirmOwnerReview(); const request = http.expectOne(req => req.method === 'POST'); dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); request.flush([{ ...accounts[1],owner_verification_status:'approved' }]); expect(dashboard.users()[1].owner_verification_status).toBe('pending'); expect(dashboard.ownerReview()).toBeNull(); });
  it('matches full or partial emails and trims surrounding whitespace',() => { dashboard.userSearchQuery = '  SANTOS@EXAMPLE.COM  '; expect(dashboard.filteredUsers().map(account => account.id)).toEqual([1]); dashboard.userSearchQuery = 'alex.owner'; expect(dashboard.filteredUsers().map(account => account.id)).toEqual([2]); });
  it('handles blank names and empty search without mutating the original records',() => { dashboard.userSearchQuery = 'unnamed'; expect(dashboard.filteredUsers()[0].id).toBe(4); dashboard.userSearchQuery = '   '; expect(dashboard.filteredUsers()).toEqual(accounts); expect(dashboard.users()).toBe(accounts); });
  it('combines name/email search with role, verification and account filters',() => { dashboard.userSearchQuery = 'alex'; dashboard.userRoleFilter = 'owner'; dashboard.userVerificationFilter = 'pending'; dashboard.userAccountFilter = 'active'; expect(dashboard.filteredUsers().map(account => account.id)).toEqual([2]); dashboard.userAccountFilter = 'inactive'; expect(dashboard.filteredUsers()).toEqual([]); });
  it('returns an empty record list when no accounts match',() => { dashboard.userSearchQuery = 'no-match'; expect(dashboard.filteredUsers()).toEqual([]); });
  it('returns all matching users rather than limiting the record card to six accounts',() => { dashboard.users.set(Array.from({ length:31 },(_,i) => ({ ...accounts[0],id:i+1 }))); expect(dashboard.filteredUsers()).toHaveLength(31); dashboard.users.set(accounts); expect(dashboard.filteredUsers()).toHaveLength(4); });
  it('clears search and selection without removing other filters',() => { dashboard.userRoleFilter = 'owner'; dashboard.userSearchQuery = 'alex'; dashboard.toggleUserSelection(); dashboard.clearUserSearch(); expect(dashboard.userSearchQuery).toBe(''); expect(dashboard.selectedUserIds()).toEqual([]); expect(dashboard.userRoleFilter).toBe('owner'); });
  it('reset filters clears every account filter and includes search in the filter summary',() => { dashboard.userSearchQuery = 'Maria'; expect(dashboard.filterSummary('users')).toContain('Search: Maria'); dashboard.userRoleFilter = 'owner'; dashboard.userAccountFilter = 'inactive'; dashboard.userVerificationFilter = 'pending'; dashboard.resetFilters('users'); expect(dashboard.userRoleFilter).toBe('all'); expect(dashboard.userAccountFilter).toBe('all'); expect(dashboard.userVerificationFilter).toBe('all'); expect(dashboard.userSearchQuery).toBe(''); });
  it('selects across the whole list while excluding the signed-in account and respecting the bulk limit',() => { dashboard.users.set(Array.from({ length:105 },(_,i) => ({ ...accounts[1],id:i+1 }))); dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toHaveLength(100); expect(dashboard.selectedUserIds()).toContain(101); expect(dashboard.selectedUserIds()).not.toContain(9); expect(dashboard.allUsersSelected()).toBe(true); dashboard.toggleUserSelection(dashboard.users()[104]); expect(dashboard.selectedUserIds()).toHaveLength(100); dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toEqual([]); });
  it('restricts bulk selection to search matches across the whole record list',() => { dashboard.users.set(Array.from({ length:20 },(_,i) => ({ ...accounts[1],id:i+1,email:i%2 ? 'matching@example.com' : 'other@example.com' }))); dashboard.userSearchQuery = 'matching'; dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toHaveLength(10); expect(dashboard.selectedUserIds()).toContain(20); });
  it('does not request the admin user directory for owner or tenant roles',() => { for (const role of ['owner','tenant'] as const) { dashboard.user = { ...dashboard.user,role }; dashboard.load(); http.expectNone(req => req.url.endsWith('/users')); for (const request of http.match(() => true)) request.flush([]); expect(dashboard.nav().some(tab => tab.id === 'users')).toBe(false); } });
  it('loads users for an administrator with their authenticated token, without sending writes for search',() => { dashboard.load(); const request = http.expectOne(req => req.url.endsWith('/users')); expect(request.request.headers.get('Authorization')).toBe('Bearer admin-token'); request.flush(accounts); for (const other of http.match(() => true)) other.flush([]); dashboard.userSearchQuery = 'Maria'; dashboard.filteredUsers(); expect(http.match(req => req.method !== 'GET')).toHaveLength(0); });
  it('requires confirmation and acknowledgment before sending any deletion request',() => {
    openDeletion([accounts[0]]); dashboard.confirmUserDeletion();
    expect(dashboard.pendingUserDeletion()?.[0].email).toBe(accounts[0].email); expect(http.match(() => true)).toHaveLength(0);
    dashboard.cancelUserDeletion(); expect(dashboard.pendingUserDeletion()).toBeNull(); expect(dashboard.users()).toEqual(accounts);
  });
  it('protects the signed-in account even when bigint identifiers are strings',() => {
    const self = { ...dashboard.user,id:'9' as unknown as number }; dashboard.users.set([...accounts,self]);
    expect(dashboard.userSelectionDisabled(self)).toBe(true); dashboard.toggleUserSelection(self); expect(dashboard.selectedUserIds()).toEqual([]);
    dashboard.requestUserDeletion([accounts[0],self]); expect(dashboard.pendingUserDeletion()).toBeNull();
    dashboard.toggleUserSelection(); expect(dashboard.selectedUserIds()).toEqual([1,2,3,4]); expect(http.match(() => true)).toHaveLength(0);
  });
  it('does not let owners or tenants select or delete accounts',() => {
    for (const role of ['owner','tenant'] as const) {
      dashboard.user = { ...dashboard.user,role }; dashboard.toggleUserSelection(accounts[0]); dashboard.requestUserDeletion([accounts[0]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion();
      expect(dashboard.selectedUserIds()).toEqual([]); expect(dashboard.pendingUserDeletion()).toBeNull();
    }
    expect(http.match(() => true)).toHaveLength(0);
  });
  it('submits a confirmed single deletion once with numeric IDs and blocks cancellation while saving',() => {
    openDeletion([{ ...accounts[0],id:'1' as unknown as number }]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); dashboard.confirmUserDeletion(); dashboard.cancelUserDeletion();
    expect(dashboard.pendingUserDeletion()).not.toBeNull(); expect(dashboard.deletingUsers()).toBe(true);
    const request = http.expectOne(req => req.url.endsWith('/users/bulk-delete')); expect(request.request.method).toBe('POST'); expect(request.request.headers.get('Authorization')).toBe('Bearer admin-token'); expect(request.request.body).toEqual({ userIds:[1],confirmDeletion:true });
    request.flush({ deletedIds:['1'] }); expect(dashboard.users().map(user => user.id)).toEqual([2,3,4]); expect(dashboard.pendingUserDeletion()).toBeNull(); expect(dashboard.deletingUsers()).toBe(false); expect(dashboard.userDeleteAcknowledged).toBe(false);
  });
  it('deletes only marked accounts of any role and clears their selection after success',() => {
    dashboard.toggleUserSelection(accounts[0]); dashboard.toggleUserSelection(accounts[2]); openDeletion(dashboard.selectedUsers()); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion();
    const request = http.expectOne(req => req.method === 'POST'); expect(request.request.body.userIds).toEqual([1,3]); request.flush({ deletedIds:[1,3] }); expect(dashboard.users().map(user => user.id)).toEqual([2,4]); expect(dashboard.selectedUserIds()).toEqual([]);
  });
  it('keeps every record and shows linked-account details when the server blocks a selection',() => {
    openDeletion([accounts[0],accounts[1]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion();
    const blockedUsers = [{ ...accounts[1],linkedRecords:['properties','payment history'] }];
    http.expectOne(req => req.method === 'POST').flush({ message:'Linked records prevent deletion. No accounts were deleted.',blockedUsers },{ status:409,statusText:'Conflict' });
    expect(dashboard.users()).toEqual(accounts); expect(dashboard.blockedUserDeletions()).toMatchObject(blockedUsers); expect(dashboard.userDeletionBlocked()).toBe(true); expect(dashboard.userDeletionError()).toContain('No accounts were deleted'); expect(dashboard.pendingUserDeletion()).toHaveLength(2); expect(dashboard.userDeleteAcknowledged).toBe(false); expect(dashboard.deletingUsers()).toBe(false);
    dashboard.confirmUserDeletion(); expect(http.match(() => true)).toHaveLength(0);
  });
  it('handles uncertain deletion failures without claiming success or removing records',() => {
    openDeletion([accounts[0]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); http.expectOne(req => req.method === 'POST').flush({},{ status:503,statusText:'Unavailable' });
    expect(dashboard.userDeletionError()).toContain('Refresh'); expect(dashboard.users()).toEqual(accounts); expect(dashboard.pendingUserDeletion()).toHaveLength(1); expect(dashboard.userDeleteAcknowledged).toBe(false);
  });
  it('does not resurrect deleted accounts from an older dashboard refresh',() => {
    dashboard.load(); const old = http.match(() => true); openDeletion([accounts[0]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); http.expectOne(req => req.method === 'POST').flush({ deletedIds:[1] });
    for (const request of old) request.flush(request.request.url.endsWith('/users') ? accounts : []); expect(dashboard.users().map(user => user.id)).toEqual([2,3,4]);
  });
  it('prunes selection when another administrator removes an account',() => {
    dashboard.toggleUserSelection(); dashboard.load(); http.expectOne(req => req.url.endsWith('/users')).flush([accounts[1]]); for (const request of http.match(() => true)) request.flush([]); expect(dashboard.selectedUserIds()).toEqual([2]);
  });
  it('ignores late deletion responses after logout',() => {
    openDeletion([accounts[0]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); const request = http.expectOne(req => req.method === 'POST');
    dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); request.flush({ deletedIds:[1] }); expect(dashboard.users()).toEqual(accounts); expect(dashboard.pendingUserDeletion()).toBeNull(); expect(dashboard.deletingUsers()).toBe(false);
  });
  it('checks dependencies before allowing deletion and shows real counts for blocked accounts',() => {
    dashboard.requestUserDeletion([accounts[1]]); dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); expect(dashboard.checkingUserDeletion()).toBe(true); http.expectNone(req => req.method !== 'GET');
    finishDeletionCheck({ 2:{ properties:3,bookings:12,payments:4 } }); expect(dashboard.userDeletionBlocked()).toBe(true); expect(dashboard.blockedUserDeletions()[0].linkedRecordCounts).toEqual({ properties:3,bookings:12,payments:4 });
    dashboard.confirmUserDeletion(); expect(http.match(() => true)).toHaveLength(0); expect(dashboard.users()).toEqual(accounts);
  });
  it('does not allow deletion if the read-only dependency check fails',() => {
    dashboard.requestUserDeletion([accounts[1]]); http.expectOne(req => req.url.endsWith('/deletion-check')).flush({ message:'Could not check linked records.' },{ status:503,statusText:'Unavailable' });
    dashboard.userDeleteAcknowledged = true; dashboard.confirmUserDeletion(); expect(dashboard.userDeletionChecked()).toBe(false); expect(dashboard.userDeletionError()).toContain('Could not check'); expect(http.match(() => true)).toHaveLength(0);
  });
  it('ignores a late dependency check after canceling the card',() => {
    dashboard.requestUserDeletion([accounts[1]]); const request = http.expectOne(req => req.method === 'GET'); dashboard.cancelUserDeletion(); request.flush({ accounts:[{ ...accounts[1],linkedRecords:['properties'],linkedRecordCounts:{ properties:3 } }],canDelete:false });
    expect(dashboard.pendingUserDeletion()).toBeNull(); expect(dashboard.userDeletionBlocked()).toBe(false); expect(dashboard.checkingUserDeletion()).toBe(false);
  });
  it('deactivates a blocked account once, preserves its records, and never toggles it back on',() => {
    dashboard.requestUserDeletion([accounts[1]]); finishDeletionCheck({ 2:{ properties:3 } }); const target = dashboard.blockedUserDeletions()[0]; dashboard.deactivateBlockedUser(target); dashboard.deactivateBlockedUser(target); dashboard.cancelUserDeletion();
    expect(dashboard.pendingUserDeletion()).not.toBeNull(); const request = http.expectOne(req => req.method === 'PUT'); expect(request.request.url).toMatch(/\/users\/2$/); expect(request.request.body).toEqual({ isActive:false }); request.flush({ ...accounts[1],is_active:false });
    expect(dashboard.users()).toHaveLength(4); expect(dashboard.users()[1].is_active).toBe(false); expect(dashboard.blockedUserDeletions()[0].linkedRecordCounts?.['properties']).toBe(3); expect(dashboard.userDeactivationNotice()).toContain('preserved');
    dashboard.deactivateBlockedUser(dashboard.blockedUserDeletions()[0]); expect(http.match(() => true)).toHaveLength(0);
  });
  it('offers deactivation only for blocked targets within a bulk selection',() => {
    dashboard.requestUserDeletion([accounts[0],accounts[1]]); finishDeletionCheck({ 2:{ properties:3 } }); dashboard.deactivateBlockedUser({ ...accounts[0],linkedRecords:[] }); expect(http.match(() => true)).toHaveLength(0);
    dashboard.deactivateBlockedUser(dashboard.blockedUserDeletions()[0]); http.expectOne(req => req.method === 'PUT').flush({ ...accounts[1],is_active:false }); expect(dashboard.users()[0].is_active).toBe(true); expect(dashboard.users()).toHaveLength(4);
  });
  it('retains the active account and shows a clear error if deactivation fails',() => {
    dashboard.requestUserDeletion([accounts[1]]); finishDeletionCheck({ 2:{ properties:1 } }); dashboard.deactivateBlockedUser(dashboard.blockedUserDeletions()[0]); http.expectOne(req => req.method === 'PUT').flush({ message:'Could not save account status.' },{ status:503,statusText:'Unavailable' });
    expect(dashboard.users()[1].is_active).toBe(true); expect(dashboard.deactivatingUserId()).toBeNull(); expect(dashboard.userDeletionError()).toContain('Could not save'); expect(dashboard.userDeactivationNotice()).toBe('');
  });
  it('does not let stale refresh data re-activate a newly deactivated account',() => {
    dashboard.requestUserDeletion([accounts[1]]); finishDeletionCheck({ 2:{ properties:1 } }); dashboard.load(); const old = http.match(() => true); dashboard.deactivateBlockedUser(dashboard.blockedUserDeletions()[0]); http.expectOne(req => req.method === 'PUT').flush({ ...accounts[1],is_active:false });
    for (const request of old) request.flush(request.request.url.endsWith('/users') ? accounts : []); expect(dashboard.users()[1].is_active).toBe(false);
  });
  it('ignores late deactivation responses after logout',() => {
    dashboard.requestUserDeletion([accounts[1]]); finishDeletionCheck({ 2:{ properties:1 } }); dashboard.deactivateBlockedUser(dashboard.blockedUserDeletions()[0]); const request = http.expectOne(req => req.method === 'PUT');
    dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); request.flush({ ...accounts[1],is_active:false }); expect(dashboard.users()).toEqual(accounts); expect(dashboard.deactivatingUserId()).toBeNull(); expect(dashboard.pendingUserDeletion()).toBeNull();
  });
});
