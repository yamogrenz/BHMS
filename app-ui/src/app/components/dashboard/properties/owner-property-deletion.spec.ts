import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {ActivatedRoute,Router} from '@angular/router';
import {DashboardComponent} from '../dashboard.component';
import {MessagingService} from '../../../services/messaging.service';

describe('Owner property deletion and availability',()=>{
 let dashboard:DashboardComponent,http:HttpTestingController;
 const property={id:1,name:'Cozy House',barangay:'Estancia',municipality:'Kalibo',province:'Aklan',status:'approved',owner_deactivated:false};
 const checkUrl='http://localhost:5000/api/boarding-houses/owner/1/deletion-check';
 const availabilityUrl='http://localhost:5000/api/boarding-houses/owner/1/availability';
 beforeEach(()=>{
  vi.useFakeTimers();
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:ActivatedRoute,useValue:{}},{provide:MessagingService,useValue:{unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
  dashboard=TestBed.runInInjectionContext(()=>new DashboardComponent());dashboard.user={id:7,role:'owner',full_name:'Owner',email:'owner@example.com'};dashboard.token='test';
  http=TestBed.inject(HttpTestingController);dashboard.properties.set([property,{...property,id:2}]);vi.spyOn(dashboard,'load').mockImplementation(()=>{});
 });
 afterEach(()=>{dashboard.ngOnDestroy();http.verify();vi.restoreAllMocks();vi.useRealTimers();});
 const checked=(canDelete=true,counts:Record<string,number>={})=>http.expectOne(checkUrl).flush({property,canDelete,linkedRecordCounts:counts});
 it('checks the server before offering deletion and cannot confirm during the check',()=>{
  dashboard.deleteProperty(property);expect(dashboard.checkingPropertyDelete()).toBe(true);dashboard.confirmPropertyDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
  checked(false,{rooms:2,payments:1});expect(dashboard.ownerPropertyDeleteLinks()).toEqual([{label:'rooms',count:2},{label:'payments',count:1}]);dashboard.confirmPropertyDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
 });
 it('requires retrying an unsuccessful check and never enables deletion on error',()=>{
  dashboard.deleteProperty(property);http.expectOne(checkUrl).flush({message:'Private error'},{status:503,statusText:'Unavailable'});expect(dashboard.propertyDeleteCheck()).toBeNull();expect(dashboard.propertyDeleteError()).toContain('Nothing was deleted');dashboard.confirmPropertyDelete();expect(http.match(r=>r.method==='DELETE')).toHaveLength(0);
  dashboard.checkOwnerPropertyDeletion();checked();expect(dashboard.propertyDeleteCheck()?.canDelete).toBe(true);
 });
 it('sends explicit confirmation only for a checked empty property and prevents duplicate deletion',()=>{
  dashboard.deleteProperty(property);checked();dashboard.confirmPropertyDelete();dashboard.confirmPropertyDelete();dashboard.cancelPropertyDelete();
  expect(dashboard.propertyPendingDelete()).not.toBeNull();const request=http.expectOne('http://localhost:5000/api/boarding-houses/1');expect(request.request.method).toBe('DELETE');expect(request.request.body).toEqual({confirmDeletion:true,expectedStatus:'approved',expectedOwnerDeactivated:false});
  request.flush(null,{status:204,statusText:'No Content'});expect(dashboard.properties().map(p=>p.id)).toEqual([2]);expect(dashboard.propertyPendingDelete()).toBeNull();
 });
 it('shows new linked records if a room was added after the check',()=>{
  dashboard.deleteProperty(property);checked();dashboard.confirmPropertyDelete();http.expectOne('http://localhost:5000/api/boarding-houses/1').flush({code:'PROPERTY_HAS_LINKED_RECORDS',property,linkedRecordCounts:{rooms:1},message:'Deactivate instead.'},{status:409,statusText:'Conflict'});
  expect(dashboard.propertyDeleteCheck()?.canDelete).toBe(false);expect(dashboard.ownerPropertyDeleteLinks()).toEqual([{label:'rooms',count:1}]);expect(dashboard.properties()).toHaveLength(2);
 });
 it('sanitizes database errors and requires a fresh check before retrying',()=>{
  dashboard.deleteProperty(property);checked();dashboard.confirmPropertyDelete();http.expectOne('http://localhost:5000/api/boarding-houses/1').flush({message:'foreign key violates rooms_fkey'},{status:500,statusText:'Error'});
  expect(dashboard.propertyDeleteError()).not.toContain('fkey');expect(dashboard.propertyDeleteCheck()).toBeNull();expect(dashboard.properties()).toHaveLength(2);
 });
 it('ignores a check that completes after cancellation',()=>{
  dashboard.deleteProperty(property);const request=http.expectOne(checkUrl);dashboard.cancelPropertyDelete();request.flush({property,canDelete:true,linkedRecordCounts:{}});expect(dashboard.propertyPendingDelete()).toBeNull();expect(dashboard.propertyDeleteCheck()).toBeNull();
 });
 it('does not expose owner deletion or availability actions to tenants and guests',()=>{
  for(const role of ['tenant','guest'] as const){dashboard.user={...dashboard.user,role};dashboard.deleteProperty(property);dashboard.requestOwnerPropertyAvailability(property);expect(dashboard.propertyPendingDelete()).toBeNull();expect(dashboard.ownerPropertyAvailabilityChange()).toBeNull();}expect(http.match(()=>true)).toHaveLength(0);
 });
 it('opens a confirmation before deactivation and preserves records after success',()=>{
  dashboard.requestOwnerPropertyAvailability(property);expect(http.match(()=>true)).toHaveLength(0);expect(dashboard.ownerPropertyAvailabilityChange()?.active).toBe(false);
  dashboard.confirmOwnerPropertyAvailability();dashboard.confirmOwnerPropertyAvailability();dashboard.closeOwnerPropertyAvailability();expect(dashboard.ownerPropertyAvailabilityChange()).not.toBeNull();
  const request=http.expectOne(availabilityUrl);expect(request.request.body).toEqual({active:false,expectedStatus:'approved',expectedOwnerDeactivated:false,confirmChange:true});request.flush({...property,owner_deactivated:true});
  expect(dashboard.properties()).toHaveLength(2);expect(dashboard.properties()[0].status).toBe('approved');expect(dashboard.properties()[0].owner_deactivated).toBe(true);expect(dashboard.ownerPropertyAvailabilityChange()).toBeNull();
 });
 it('reactivates only through a confirmed availability change',()=>{
  dashboard.requestOwnerPropertyAvailability({...property,owner_deactivated:true});expect(dashboard.ownerPropertyAvailabilityChange()?.active).toBe(true);dashboard.confirmOwnerPropertyAvailability();const request=http.expectOne(availabilityUrl);expect(request.request.body.active).toBe(true);expect(request.request.body.expectedOwnerDeactivated).toBe(true);request.flush(property);expect(dashboard.properties()[0].owner_deactivated).toBe(false);
 });
 it('keeps the confirmation and records when the server refuses reactivation',()=>{
  dashboard.requestOwnerPropertyAvailability({...property,owner_deactivated:true});dashboard.confirmOwnerPropertyAvailability();http.expectOne(availabilityUrl).flush({message:'Admin approval is required.'},{status:409,statusText:'Conflict'});expect(dashboard.ownerPropertyAvailabilityError()).toContain('Admin approval');expect(dashboard.ownerPropertyAvailabilityChange()).not.toBeNull();expect(dashboard.properties()).toHaveLength(2);expect(dashboard.changingOwnerPropertyAvailability()).toBe(false);
 });
 it('ignores late responses after the signed-in account changes',()=>{
  dashboard.requestOwnerPropertyAvailability(property);dashboard.confirmOwnerPropertyAvailability();const request=http.expectOne(availabilityUrl);dashboard.token='';dashboard.ngOnChanges({token:{previousValue:'test',currentValue:'',firstChange:false,isFirstChange:()=>false}});request.flush({...property,owner_deactivated:true});expect(dashboard.properties()[0].owner_deactivated).toBe(false);expect(dashboard.ownerPropertyAvailabilityChange()).toBeNull();
 });
});
