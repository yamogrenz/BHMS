import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute,Router } from '@angular/router';
import { DashboardComponent } from '../dashboard.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Admin property management',() => {
  let dashboard:DashboardComponent,http:HttpTestingController;
  const property = { id:1,name:'Cozy House',address_line:'Main Street',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',owner_name:'Real Owner',owner_email:'owner@example.com',property_images:['/uploads/one.jpg','/uploads/two.jpg'],room_count:2,available_room_count:1,pending_booking_count:3 };
  const api = 'http://localhost:5000/api/boarding-houses/manage/1';
  const deletionCheck = (canDelete = true) => { dashboard.requestAdminPropertyAction(property,'delete'); http.expectOne(api+'/deletion-check').flush({ property:{ id:1,name:property.name,status:property.status },canDelete,linkedRecordCounts:canDelete ? {} : { rooms:2,bookings:3,payments:1 } }); };
  beforeEach(() => {
    vi.useFakeTimers(); TestBed.configureTestingModule({ providers:[provideHttpClient(),provideHttpClientTesting(),{ provide:Router,useValue:{ navigate:vi.fn() } },{ provide:ActivatedRoute,useValue:{} },{ provide:MessagingService,useValue:{ unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('') } }] });
    dashboard = TestBed.runInInjectionContext(() => new DashboardComponent()); dashboard.user = { id:9,role:'admin',full_name:'Admin',email:'admin@example.com' }; dashboard.token = 'admin-token'; dashboard.properties.set([property,{ ...property,id:2,name:'Other House' }]); http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => { dashboard.ngOnDestroy(); http.verify(); vi.useRealTimers(); });
  it('prioritizes upload only for properties that need an owner action', () => {
    const managed = { ...property, permit_workflow_enabled: true };
    expect(dashboard.propertyPermitAction(property)).toBeNull();
    expect(dashboard.propertyPermitAction({ ...managed, permit_status: 'needs_verification' })).toBe('Upload current permit');
    expect(dashboard.propertyPermitAction({ ...managed, permit_status: 'expired' })).toBe('Upload renewal');
    expect(dashboard.propertyPermitAction({ ...managed, permit_status: 'expiring' })).toBe('Renew permit');
    expect(dashboard.propertyPermitAction({ ...managed, permit_status: 'valid' })).toBeNull();
    expect(dashboard.propertyPermitAction({ ...managed, permit_status: 'expired', permit_renewal_pending: true })).toBeNull();
    dashboard.user = { ...dashboard.user, role: 'owner' };
    dashboard.viewProperty(managed, undefined, true);
    expect(dashboard.selectedProperty()).toEqual(managed);
    expect(dashboard.propertyPermitUpload()).toBe(true);
    dashboard.viewProperty(managed);
    expect(dashboard.propertyPermitUpload()).toBe(false);
  });
  it('searches property, owner, email and location without changing source records',() => {
    for (const query of [' COZY HOUSE ','real OWNER','OWNER@EXAMPLE.COM','main street','Kalibo','Aklan']) {
      dashboard.adminPropertySearchQuery = query;
      expect(dashboard.filteredAdminProperties().some(p => p.id === 1)).toBe(true);
    }
    dashboard.adminPropertySearchQuery = 'not a property'; expect(dashboard.filteredAdminProperties()).toEqual([]);
    expect(dashboard.properties()).toHaveLength(2); expect(http.match(() => true)).toHaveLength(0);
  });
  it('combines search, status and barangay filters and resets them together',() => {
    dashboard.properties.set([property,{ ...property,id:2,status:'pending',barangay:'Andagao' },{ ...property,id:3,status:'pending' }]);
    dashboard.adminPropertySearchQuery = 'owner'; dashboard.adminPropertyStatusFilter = 'pending'; dashboard.adminPropertyBarangayFilter = 'estancia';
    expect(dashboard.filteredAdminProperties().map(p => p.id)).toEqual([3]);
    expect(dashboard.filterSummary('properties')).toBe('Status: Pending review / Barangay: Estancia / Search: owner');
    dashboard.resetFilters('properties'); expect(dashboard.filteredAdminProperties()).toHaveLength(3);
    expect(dashboard.filterSummary('properties')).toBe('Status: All / Barangay: All');
  });
  it('builds sorted, case-insensitive location choices from all properties, not filtered results',() => {
    dashboard.properties.set([property,{ ...property,id:2,barangay:' estancia ' },{ ...property,id:3,barangay:'Andagao' },{ ...property,id:4,barangay:'' }]);
    dashboard.adminPropertySearchQuery = 'missing';
    expect(dashboard.adminPropertyBarangays()).toEqual([{ value:'andagao',label:'Andagao' },{ value:'estancia',label:'Estancia' }]);
    dashboard.adminPropertyBarangayFilter = 'estancia'; dashboard.properties.set([]);
    expect(dashboard.adminPropertyBarangays()).toEqual([{ value:'estancia',label:'estancia' }]);
  });
  it('clears only search and keeps status and location choices',() => {
    dashboard.adminPropertySearchQuery = 'missing'; dashboard.adminPropertyStatusFilter = 'approved'; dashboard.adminPropertyBarangayFilter = 'estancia';
    dashboard.clearAdminPropertySearch(); expect(dashboard.adminPropertySearchQuery).toBe(''); expect(dashboard.filteredAdminProperties()).toHaveLength(2);
    expect(dashboard.adminPropertyStatusFilter).toBe('approved'); expect(dashboard.adminPropertyBarangayFilter).toBe('estancia');
  });
  it('updates filtered records after refresh and handles absent optional fields',() => {
    dashboard.properties.set([{ id:1,name:'House',status:'pending',barangay:'',municipality:'',province:'' }]);
    dashboard.adminPropertySearchQuery = 'unmatched'; expect(dashboard.filteredAdminProperties()).toEqual([]);
    dashboard.adminPropertySearchQuery = ''; dashboard.adminPropertyStatusFilter = 'approved'; expect(dashboard.filteredAdminProperties()).toEqual([]);
    dashboard.properties.update(records => records.map(p => ({ ...p,status:'approved' }))); expect(dashboard.filteredAdminProperties()).toHaveLength(1);
  });
  it('opens full property information and bounded photo navigation without writes',() => {
    dashboard.viewProperty(property); expect(dashboard.selectedProperty()).toEqual(property); expect(dashboard.adminPropertyLocation(property)).toBe('Main Street, Estancia, Kalibo, Aklan'); expect(dashboard.propertyImageUrls(property)[0]).toBe('http://localhost:5000/uploads/one.jpg'); dashboard.previousPropertyPhoto(property); expect(dashboard.propertyPhotoIndex()).toBe(1); dashboard.nextPropertyPhoto(property); expect(dashboard.propertyPhotoIndex()).toBe(0); expect(http.match(() => true)).toHaveLength(0);
  });
  it('opens full-size photos and closes the viewer before property details on Escape',() => {
    dashboard.viewProperty(property); dashboard.openDocument(dashboard.propertyImageUrls(property)[0],'Property photo'); expect(dashboard.selectedDocumentLabel()).toBe('Property photo'); dashboard.onNavigationEscape(); expect(dashboard.selectedDocument()).toBeNull(); expect(dashboard.selectedProperty()).toEqual(property); dashboard.onNavigationEscape(); expect(dashboard.selectedProperty()).toBeNull();
  });
  it('closes a property photo viewer with its parent and records broken previews safely',() => {
    dashboard.viewProperty(property); dashboard.openDocument('image'); dashboard.markAdminPropertyImageFailed('image'); dashboard.closeDetails(); expect(dashboard.selectedDocument()).toBeNull(); expect(dashboard.failedAdminPropertyImages().has('image')).toBe(true); expect(property.property_images).toHaveLength(2);
  });
  it('limits new management actions to admins and valid review states',() => {
    dashboard.requestAdminPropertyAction(property,'approve'); dashboard.requestAdminPropertyAction(property,'reject'); dashboard.requestAdminPropertyAction(property,'activate'); expect(dashboard.adminPropertyAction()).toBeNull();
    for (const role of ['owner','tenant'] as const) { dashboard.user = { ...dashboard.user,role }; dashboard.requestAdminPropertyAction(property,'delete'); dashboard.requestAdminPropertyAction(property,'deactivate'); expect(dashboard.adminPropertyAction()).toBeNull(); } expect(http.match(() => true)).toHaveLength(0);
  });
  it('requires confirmation, prevents duplicate saves and preserves photos and counts on deactivation',() => {
    dashboard.viewProperty(property); dashboard.requestAdminPropertyAction(property,'deactivate'); expect(dashboard.selectedProperty()).toBeNull(); expect(http.match(() => true)).toHaveLength(0); dashboard.confirmAdminPropertyAction(); dashboard.confirmAdminPropertyAction(); dashboard.cancelAdminPropertyAction(); expect(dashboard.adminPropertyAction()).not.toBeNull();
    const req = http.expectOne(api+'/status'); expect(req.request.body).toEqual({ status:'suspended',expectedStatus:'approved',confirmChange:true }); req.flush({ id:1,status:'suspended' }); expect(dashboard.properties()[0]).toEqual({ ...property,status:'suspended' }); expect(dashboard.adminPropertyStatusLabel(dashboard.properties()[0])).toBe('Inactive'); expect(dashboard.savingAdminProperty()).toBe(false); expect(dashboard.adminPropertyAction()).toBeNull();
  });
  for (const [kind,from,to] of [['approve','pending','approved'],['reject','pending','suspended'],['activate','suspended','approved']] as const) it(`confirms ${kind} with the expected current status`,() => {
    dashboard.requestAdminPropertyAction({ ...property,status:from },kind); dashboard.confirmAdminPropertyAction(); const req = http.expectOne(api+'/status'); expect(req.request.body).toEqual({ status:to,expectedStatus:from,confirmChange:true }); req.flush({ ...property,status:to }); expect(dashboard.properties()[0].status).toBe(to);
  });
  it('cancels a status action without sending a write',() => {
    dashboard.requestAdminPropertyAction(property,'deactivate'); dashboard.cancelAdminPropertyAction(); dashboard.confirmAdminPropertyAction(); expect(dashboard.adminPropertyAction()).toBeNull(); expect(http.match(() => true)).toHaveLength(0); expect(dashboard.properties()[0]).toEqual(property);
  });
  it('retains original records after a status error and presents the server message',() => {
    dashboard.requestAdminPropertyAction(property,'deactivate'); dashboard.confirmAdminPropertyAction(); http.expectOne(api+'/status').flush({ message:'Property changed. Refresh.' },{ status:409,statusText:'Conflict' }); expect(dashboard.properties()[0]).toEqual(property); expect(dashboard.adminPropertyError()).toBe('Property changed. Refresh.'); expect(dashboard.savingAdminProperty()).toBe(false);
  });
  it('blocks deletion with linked records even if acknowledgment is forced and offers deactivation',() => {
    deletionCheck(false); dashboard.adminPropertyDeleteAcknowledged = true; dashboard.confirmAdminPropertyAction(); expect(http.match(() => true)).toHaveLength(0); expect(dashboard.adminPropertyLinkedRecords()).toEqual([{ label:'rooms',count:2 },{ label:'bookings',count:3 },{ label:'payments',count:1 }]); dashboard.requestAdminPropertyAction(dashboard.adminPropertyAction()!.property,'deactivate'); dashboard.confirmAdminPropertyAction(); const req = http.expectOne(api+'/status'); expect(req.request.body.status).toBe('suspended'); req.flush({ ...property,status:'suspended' }); expect(dashboard.properties()).toHaveLength(2);
  });
  it('requires an additional acknowledgment before deleting an unlinked property',() => {
    deletionCheck(); dashboard.confirmAdminPropertyAction(); expect(http.match(() => true)).toHaveLength(0); dashboard.adminPropertyDeleteAcknowledged = true; dashboard.confirmAdminPropertyAction(); const req = http.expectOne(api); expect(req.request.method).toBe('DELETE'); expect(req.request.body).toEqual({ confirmDeletion:true,expectedStatus:'approved' }); req.flush(null,{ status:204,statusText:'No Content' }); expect(dashboard.properties().map(p => p.id)).toEqual([2]); expect(dashboard.adminPropertyAction()).toBeNull();
  });
  it('keeps deletion unavailable if the preflight fails',() => {
    dashboard.requestAdminPropertyAction(property,'delete'); http.expectOne(api+'/deletion-check').flush({ message:'Cannot check links.' },{ status:503,statusText:'Unavailable' }); dashboard.adminPropertyDeleteAcknowledged = true; dashboard.confirmAdminPropertyAction(); expect(http.match(() => true)).toHaveLength(0); expect(dashboard.adminPropertyError()).toBe('Cannot check links.');
  });
  it('handles newly linked records between the preflight and deletion without losing the property',() => {
    deletionCheck(); dashboard.adminPropertyDeleteAcknowledged = true; dashboard.confirmAdminPropertyAction(); http.expectOne(api).flush({ code:'PROPERTY_HAS_LINKED_RECORDS',message:'Linked records prevent deletion.',linkedRecordCounts:{ rooms:1 } },{ status:409,statusText:'Conflict' }); expect(dashboard.properties()[0]).toEqual(property); expect(dashboard.adminPropertyDeleteCheck()?.canDelete).toBe(false); expect(dashboard.adminPropertyDeleteAcknowledged).toBe(false); expect(dashboard.adminPropertyLinkedRecords()).toEqual([{ label:'rooms',count:1 }]);
  });
  it('ignores a canceled deletion preflight response',() => {
    dashboard.requestAdminPropertyAction(property,'delete'); const req = http.expectOne(api+'/deletion-check'); dashboard.cancelAdminPropertyAction(); req.flush({ property,canDelete:true,linkedRecordCounts:{} }); expect(dashboard.adminPropertyAction()).toBeNull(); expect(dashboard.adminPropertyDeleteCheck()).toBeNull();
  });
  it('does not restore a deleted property from an older polling response',() => {
    dashboard.load(); const requests = http.match(() => true); deletionCheck(); dashboard.adminPropertyDeleteAcknowledged = true; dashboard.confirmAdminPropertyAction(); http.expectOne(api).flush(null,{ status:204,statusText:'No Content' }); for (const req of requests) req.flush(req.request.url.includes('/boarding-houses/manage') ? [property] : []); expect(dashboard.properties().map(p => p.id)).toEqual([2]);
  });
  it('refreshes open details from the database and closes them if the property was removed',() => {
    dashboard.viewProperty(property); dashboard.load(); for (const req of http.match(() => true)) req.flush(req.request.url.includes('/boarding-houses/manage') ? [{ ...property,status:'suspended' }] : []); expect(dashboard.selectedProperty()?.status).toBe('suspended'); dashboard.openDocument('image'); dashboard.load(); for (const req of http.match(() => true)) req.flush([]); expect(dashboard.selectedProperty()).toBeNull(); expect(dashboard.selectedDocument()).toBeNull();
  });
  it('clears actions on logout and ignores late writes',() => {
    dashboard.requestAdminPropertyAction(property,'deactivate'); dashboard.confirmAdminPropertyAction(); const req = http.expectOne(api+'/status'); dashboard.token = ''; dashboard.ngOnChanges({ token:{ currentValue:'',previousValue:'admin-token',firstChange:false,isFirstChange:() => false } }); req.flush({ ...property,status:'suspended' }); expect(dashboard.adminPropertyAction()).toBeNull(); expect(dashboard.savingAdminProperty()).toBe(false); expect(dashboard.selectedProperty()).toBeNull();
  });
  it('never uses a private permit as the public cover photo',()=>{
    expect(dashboard.propertyImageSrc({...property,property_images:[],permit_images:['/uploads/private-permit.jpg']})).toBeNull();
    expect(dashboard.propertyImageUrls({...property,property_images:[],permit_images:['/uploads/private-permit.jpg']})).toEqual([]);
  });
});
