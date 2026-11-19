
import {signal} from '@angular/core';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {ComponentFixture,TestBed} from '@angular/core/testing';
import {AuthSessionService} from '../../../../services/auth-session.service';
import {TenantBookingsComponent,TenantBookingRecord} from './tenant-bookings.component';

describe('Tenant booking archive',()=>{
 let fixture:ComponentFixture<TenantBookingsComponent>,component:TenantBookingsComponent,http:HttpTestingController;
 const base:TenantBookingRecord={id:1,booking_reference:'BK-ARCHIVE-TEST',room_number:'101',boarding_house_name:'Garden House',monthly_rate:1500,move_in_date:'2026-10-01',status:'completed',tenant_archive_eligible:true,tenant_has_payment_history:true};
 beforeEach(async()=>{
  TestBed.configureTestingModule({imports:[TenantBookingsComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:AuthSessionService,useValue:{token:signal('archive-tenant')}}]});
  fixture=TestBed.createComponent(TenantBookingsComponent);component=fixture.componentInstance;
  fixture.componentRef.setInput('bookings',[base,{...base,id:2,status:'pending',tenant_archive_eligible:false}]);
  fixture.componentRef.setInput('token','archive-tenant');http=TestBed.inject(HttpTestingController);await fixture.whenStable();
 });
 afterEach(()=>http.verify());
 it('only offers archive for server-approved finished records, never live bookings or unsettled refunds',()=>{
  for(const status of ['cancelled','rejected','expired','completed'])expect(component.canArchive({...base,status})).toBe(true);
  for(const status of ['pending','awaiting_payment','payment_review','confirmed','checked_in'])expect(component.canArchive({...base,status})).toBe(false);
  expect(component.canArchive({...base,tenant_archive_eligible:false,tenant_archive_block_reason:'Refund required'})).toBe(false);
  expect(component.canArchive({...base,tenant_archive_eligible:undefined})).toBe(false);
  expect(component.canDelete({...base,status:'cancelled',reservation_fee_cents:0})).toBe(false);
 });
 it('archives only after confirmation, keeps history and restores into Active',async()=>{
  const changed=vi.spyOn(component.changed,'emit');
  component.requestArchive([base],true);await fixture.whenStable();
  expect(fixture.nativeElement.querySelector('.tenant-archive-dialog')).not.toBeNull();
  expect(document.activeElement?.classList.contains('tenant-archive-keep')).toBe(true);
  expect(fixture.nativeElement.querySelector('.tenant-bookings-card').hasAttribute('inert')).toBe(true);
  fixture.nativeElement.querySelector('.tenant-booking-overlay').click();await fixture.whenStable();
  expect(component.archiveConfirmation()).not.toBeNull();
  http.expectNone(req=>req.url.endsWith('/mine/archive'));
  component.confirmArchive();
  const request=http.expectOne('http://localhost:5000/api/bookings/mine/archive');
  expect(request.request.body).toEqual({confirmAction:true,archived:true,bookings:[{id:1,expectedStatus:'completed'}]});
  request.flush({archived:true,bookings:[{id:1,tenant_archived_at:'2026-11-16T01:00:00Z'}]});await fixture.whenStable();
  expect(component.records().length).toBe(2);expect(component.activeRecords().length).toBe(1);expect(component.archivedRecords().length).toBe(1);
  component.setArchiveView('archived');await fixture.whenStable();
  expect(component.filtered()[0].status).toBe('completed');
  expect(fixture.nativeElement.querySelector('.tenant-archive-booking').textContent.trim()).toBe('Restore');
  component.requestArchive([component.filtered()[0]],false);component.confirmArchive();
  http.expectOne('http://localhost:5000/api/bookings/mine/archive').flush({archived:false,bookings:[{id:1,tenant_archived_at:null}]});await fixture.whenStable();
  expect(component.archivedRecords().length).toBe(0);expect(component.activeRecords().length).toBe(2);expect(changed).toHaveBeenCalledTimes(2);
 });
 it('restores persisted archive state and resurfaces archived records requiring financial attention',async()=>{
  fixture.componentRef.setInput('bookings',[{...base,tenant_archived_at:'2026-11-15T00:00:00Z'},{...base,id:3,tenant_archived_at:'2026-11-15T00:00:00Z',tenant_archive_eligible:false,tenant_archive_block_reason:'Refund review required'}]);await fixture.whenStable();
  expect(component.activeRecords().map(row=>row.id)).toEqual([3]);expect(component.archivedRecords().map(row=>row.id)).toEqual([1]);
  expect(fixture.nativeElement.querySelector('.tenant-archive-blocked').textContent).toContain('Payment needs attention');
  component.setArchiveView('archived');expect(component.filtered().map(row=>row.id)).toEqual([1]);
 });
 it('supports bulk archive/restore selection and clears selection on view changes',async()=>{
  fixture.componentRef.setInput('bookings',[base,{...base,id:3,status:'expired'}]);await fixture.whenStable();
  component.toggleAll();expect(component.checkedArchivable().length).toBe(2);
  component.requestArchive(component.checkedArchivable(),true);component.confirmArchive();
  http.expectOne('http://localhost:5000/api/bookings/mine/archive').flush({archived:true,bookings:[{id:1,tenant_archived_at:'2026-11-16T00:00:00Z'},{id:3,tenant_archived_at:'2026-11-16T00:00:00Z'}]});await fixture.whenStable();
  component.setArchiveView('archived');component.toggleAll();expect(component.checkedRestorable().length).toBe(2);
  component.setArchiveView('active');expect(component.checkedIds().size).toBe(0);
 });
 it('keeps the confirmation open and list intact when server detects a new payment',async()=>{
  component.requestArchive([base],true);component.confirmArchive();
  http.expectOne('http://localhost:5000/api/bookings/mine/archive').flush({message:'Payment needs review.'},{status:409,statusText:'Conflict'});await fixture.whenStable();
  expect(component.archiveConfirmation()).not.toBeNull();expect(component.archiveError()).toBe('Payment needs review.');expect(component.archivedRecords().length).toBe(0);
 });
 it('does not apply a previous account response to the current account',async()=>{
  component.requestArchive([base],true);component.confirmArchive();const request=http.expectOne('http://localhost:5000/api/bookings/mine/archive');
  fixture.componentRef.setInput('token','another-tenant');await fixture.whenStable();
  request.flush({archived:true,bookings:[{id:1,tenant_archived_at:'2026-11-16T00:00:00Z'}]});await fixture.whenStable();
  expect(component.archivedRecords().length).toBe(0);expect(component.archiveConfirmation()).toBeNull();
 });
 it('rechecks updated eligibility before sending and refuses malformed success responses',async()=>{
  component.requestArchive([base],true);fixture.componentRef.setInput('bookings',[{...base,tenant_archive_eligible:false}]);await fixture.whenStable();component.confirmArchive();
  http.expectNone(req=>req.url.endsWith('/mine/archive'));expect(component.archiveError()).toContain('changed');
  component.closeArchive();fixture.componentRef.setInput('bookings',[base]);await fixture.whenStable();
  component.requestArchive([base],true);component.confirmArchive();http.expectOne('http://localhost:5000/api/bookings/mine/archive').flush({archived:true,bookings:[{id:999,tenant_archived_at:'2026-11-16T00:00:00Z'}]});await fixture.whenStable();
  expect(component.archivedRecords().length).toBe(0);expect(component.archiveError()).toContain('could not be confirmed');
 });
});
