import { signal } from '@angular/core';
import { DeferBlockState, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ActivatedRoute, Router, convertToParamMap } from '@angular/router';
import { of } from 'rxjs';
import { DashboardComponent } from '../dashboard.component';
import { TenantBookingsComponent } from '../bookings/tenant-bookings/tenant-bookings.component';
import { TenantLeasesComponent } from '../leases/tenant-leases/tenant-leases.component';
import { TenantOverviewComponent } from '../overview/tenant/tenant-overview.component';
import { VisitDetailsComponent } from '../visits/visit-details/visit-details.component';
import { MessageOwnerComponent } from '../../shared/message-owner/message-owner.component';
import { MessagingService } from '../../../services/messaging.service';

describe('Message owner across dashboard records',()=>{
 const navigate=vi.fn(),startConversation=vi.fn(),send=vi.fn(),contact=vi.fn();
 const booking={id:1,owner_id:7,booking_reference:'BK-1',boarding_house_name:'Garden House',room_number:'101',monthly_rate:2000,status:'confirmed',move_in_date:'2026-10-01'};
 const lease={id:1,booking_id:1,owner_id:7,room_number:'101',boarding_house_name:'Garden House',start_date:'2026-10-01',monthly_rate:2000,status:'active'};
 const visit={id:1,owner_id:7,room_number:'101',boarding_house_name:'Garden House',status:'approved',created_at:'2026-10-01'};
 const descriptor=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),closeDescriptor=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
 beforeEach(async ()=>{
  vi.useFakeTimers();for(const f of [navigate,startConversation,send,contact])f.mockReset();
  contact.mockReturnValue(of({id:7,full_name:'Garden Owner',role:'owner'}));startConversation.mockReturnValue(of(27));send.mockReturnValue(of({id:1}));
  Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,writable:true,value:function(){this.setAttribute('open','');}});
  Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,writable:true,value:function(){this.removeAttribute('open');}});
  TestBed.configureTestingModule({imports:[DashboardComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate}},{provide:ActivatedRoute,useValue:{queryParamMap:of(convertToParamMap({tab:'overview'}))}},{provide:MessagingService,useValue:{messageAudience:()=>of({owner:{id:7,full_name:'Garden Owner',role:'owner'},hasManager:true,canReply:true}),contact,startConversation,send,refresh:vi.fn(),unreadCount:signal(0),conversations:signal([]),loading: signal(false), inboxError: signal('')}}]});
  await TestBed.compileComponents();
 });
 afterEach(()=>{
  TestBed.inject(HttpTestingController).verify();TestBed.resetTestingModule();
  if(descriptor)Object.defineProperty(HTMLDialogElement.prototype,'showModal',descriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');
  if(closeDescriptor)Object.defineProperty(HTMLDialogElement.prototype,'close',closeDescriptor);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');vi.useRealTimers();
 });
 function create(tab:string,role='tenant'){const f=TestBed.createComponent(DashboardComponent);f.componentRef.setInput('user',{id:9,role,full_name:'Account',email:'account@example.test'});f.detectChanges();f.componentInstance.page.set(tab);f.componentInstance.bookings.set([booking]);f.componentInstance.leases.set([lease]);f.componentInstance.visitRequests.set([visit]);f.detectChanges();return f;}
 it.each(['bookings','leases','overview','visits'])('opens the same contextual composer on %s without navigation or closing the record',async tab=>{
  const f=create(tab),dashboard=f.componentInstance;
  for(const block of await f.getDeferBlocks())await block.render(DeferBlockState.Complete);f.detectChanges();
  if(tab==='bookings'){const c=f.debugElement.query(By.directive(TenantBookingsComponent)).componentInstance as TenantBookingsComponent;c.open(c.records()[0]);f.detectChanges();c.message(c.records()[0]);expect(c.selectedId()).toBe(1);}
  if(tab==='leases'){const c=f.debugElement.query(By.directive(TenantLeasesComponent)).componentInstance as TenantLeasesComponent;c.selectedId.set(1);c.message(lease);expect(c.selectedId()).toBe(1);}
  if(tab==='overview'){const c=f.debugElement.query(By.directive(TenantOverviewComponent)).componentInstance as TenantOverviewComponent;c.messageOwner();}
  if(tab==='visits'){dashboard.viewVisitRequest(visit);f.detectChanges();for(const block of await f.getDeferBlocks())await block.render(DeferBlockState.Complete);f.detectChanges();(f.debugElement.query(By.directive(VisitDetailsComponent)).componentInstance as VisitDetailsComponent).messageRequested.emit(7);}
  f.detectChanges();TestBed.tick();f.detectChanges();
  expect(dashboard.ownerMessage()).toMatchObject({ownerId:7,context:'Garden House · Room 101',record:{id:1}});expect(f.nativeElement.querySelector('.browse-message[open]')).not.toBeNull();expect(contact).not.toHaveBeenCalled();
  expect(f.nativeElement.querySelector('.audience-help').textContent).toContain('authorized managers');
  expect(f.nativeElement.querySelector('app-message-record').textContent).toContain('Garden House');
  f.nativeElement.querySelector('.audience button:last-child').click();f.detectChanges();
  expect(f.nativeElement.querySelector('.recipient').textContent).toContain('Garden Owner');expect(startConversation).not.toHaveBeenCalled();expect(navigate).not.toHaveBeenCalled();expect(dashboard.page()).toBe(tab);
  dashboard.closeOwnerMessage();f.detectChanges();expect(dashboard.ownerMessage()).toBeNull();expect(dashboard.page()).toBe(tab);if(tab==='visits')expect(dashboard.selectedVisitRequest()?.id).toBe(1);f.destroy();
 },15000);
 it.each(['bookings','leases','visits'])('opens a photo-enabled tenant popup on owner %s and keeps the record after sending',async tab=>{
  contact.mockReturnValue(of({id:11,full_name:'Tenant Eleven',role:'tenant'}));
  const f=create(tab,'owner'),d=f.componentInstance;
  const record={...({bookings:booking,leases:lease,visits:visit}[tab]!),tenant_id:(tab==='visits'?'11':11) as unknown as number,tenant_name:'Tenant Eleven'};
  if(tab==='bookings')d.selectedBooking.set({...booking,...record});
  if(tab==='leases')d.selectedLease.set({...lease,...record});
  if(tab==='visits')d.selectedVisitRequest.set({...visit,...record});
  f.detectChanges();for(let i=0;i<2;i++){for(const block of await f.getDeferBlocks())await block.render(DeferBlockState.Complete);f.detectChanges();}
  const root=f.nativeElement as HTMLElement;
  const trigger=[...root.querySelectorAll<HTMLButtonElement>('button')].find(button=>button.getAttribute('aria-label')==='Message tenant'||button.textContent?.trim()==='Message tenant');
  expect(trigger).toBeDefined();trigger!.click();f.detectChanges();TestBed.tick();f.detectChanges();
  expect(d.ownerMessage()).toEqual({tenantId:11,context:'Garden House · Room 101'});expect(contact).toHaveBeenCalledWith(11);
  expect(root.querySelector('.browse-message[open] h2')?.textContent).toBe('Message tenant');expect(root.querySelector('[aria-label="Add photo or video"]')).not.toBeNull();
  expect(startConversation).not.toHaveBeenCalled();expect(navigate).not.toHaveBeenCalled();expect(d.page()).toBe(tab);
  const composer=f.debugElement.query(By.directive(MessageOwnerComponent)).componentInstance as MessageOwnerComponent;
  composer.draft='An update about your room';composer.photos.set(['data:image/png;base64,cGhvdG8=']);composer.send();f.detectChanges();
  expect(startConversation).toHaveBeenCalledWith(11);expect(send.mock.calls[0][3]).toEqual(['data:image/png;base64,cGhvdG8=']);
  root.querySelector<HTMLButtonElement>('.browse-message .secondary')!.click();f.detectChanges();
  expect(d.ownerMessage()).toBeNull();expect(d.page()).toBe(tab);
  expect(({bookings:d.selectedBooking(),leases:d.selectedLease(),visits:d.selectedVisitRequest()}[tab])?.id).toBe(1);expect(navigate).not.toHaveBeenCalled();f.destroy();
 });
 it('does not open tenant messaging for other roles or invalid recipient IDs',()=>{
  const f=create('overview'),d=f.componentInstance;d.messageTenant(11);expect(d.ownerMessage()).toBeNull();
  f.componentRef.setInput('user',{id:9,role:'owner',full_name:'Owner',email:'owner@example.test'});f.detectChanges();
  for(const id of [undefined,0,-1,NaN,1.5,'11tail',' ','9007199254740992'])d.messageTenant(id);expect(d.ownerMessage()).toBeNull();f.destroy();
 });
 it('keeps an overview booking details card when its Message owner button is pressed',()=>{
  const f=create('overview'),overview=f.debugElement.query(By.directive(TenantOverviewComponent)).componentInstance as TenantOverviewComponent;overview.selectedBooking.set(booking);f.detectChanges();
  const c=f.debugElement.query(By.directive(TenantBookingsComponent)).componentInstance as TenantBookingsComponent;c.message(booking);f.detectChanges();TestBed.tick();expect(overview.selectedBooking()?.id).toBe(1);expect(f.componentInstance.ownerMessage()?.ownerId).toBe(7);expect(navigate).not.toHaveBeenCalled();f.destroy();
 });
 it('rejects invalid recipients and clears a draft dialog when the account changes',()=>{
  const f=create('overview'),d=f.componentInstance;for(const id of [0,-1,NaN])d.messageOwner({ownerId:id,context:'Room'});expect(d.ownerMessage()).toBeNull();d.messageOwner({ownerId:7,context:'Room 101'});f.detectChanges();f.componentRef.setInput('user',{id:10,role:'tenant',full_name:'Other tenant',email:'other@example.test'});f.detectChanges();expect(d.ownerMessage()).toBeNull();f.destroy();
 });
});
