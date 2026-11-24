import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController,provideHttpClientTesting } from '@angular/common/http/testing';
import { OwnerApplicationReviewComponent } from './owner-application-review.component';
import { AuthSessionService } from '../../services/auth-session.service';
describe('Owner identity review confirmation',()=>{
 const show=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal'),close=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
 const account={id:42,role:'owner',full_name:'Applicant Owner',email:'owner@example.test',owner_application_status:'pending',owner_application_version:3,email_verified_at:'2026-11-01'};
 beforeEach(()=>{TestBed.configureTestingModule({imports:[OwnerApplicationReviewComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:AuthSessionService,useValue:{token:signal('admin-token')}}]});Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});});
 afterEach(()=>{TestBed.inject(HttpTestingController).verify();TestBed.resetTestingModule();vi.restoreAllMocks();if(show)Object.defineProperty(HTMLDialogElement.prototype,'showModal',show);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(close)Object.defineProperty(HTMLDialogElement.prototype,'close',close);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');});
 it.each(['approved','rejected','changes_requested'])('requires an explicit confirmation for %s and retains feedback on cancellation',async status=>{const f=TestBed.createComponent(OwnerApplicationReviewComponent);f.componentRef.setInput('account',account);await f.whenStable();const c=f.componentInstance;c.status=status;c.reason='Please verify the identification document';c.save();await f.whenStable();const http=TestBed.inject(HttpTestingController);http.expectNone(()=>true);expect(f.nativeElement.querySelector('.action-confirmation[open]')).not.toBeNull();f.nativeElement.querySelector('.action-cancel').click();await f.whenStable();expect(c.confirming()).toBe(false);expect(c.reason).toContain('identification');c.save();await f.whenStable();const done=vi.fn();c.reviewed.subscribe(done);f.nativeElement.querySelector('.action-confirm').click();c.confirmReview();const requests=http.match(r=>r.method==='POST');expect(requests).toHaveLength(1);expect(requests[0].request.body).toEqual({status,reason:c.reason,version:3});requests[0].flush({...account,owner_application_status:status});expect(done).toHaveBeenCalledOnce();expect(c.confirming()).toBe(false);f.destroy();});
 it('identifies the manager ID separately from owner authorization in admin review',async()=>{
   const f=TestBed.createComponent(OwnerApplicationReviewComponent);
   f.componentRef.setInput('account',{...account,onboarding_profile:{applicantType:'manager'},application_documents:[{id:1,kind:'government_id',url:'',created_at:'2026-11-01'},{id:2,kind:'authorization',url:'',created_at:'2026-11-01'}]});
   await f.whenStable();
   expect(f.nativeElement.querySelector('h3').textContent).toBe('Manager identity application');
   expect(f.nativeElement.querySelector('option[value="approved"]').textContent).toBe('Approve manager');
   f.componentInstance.status='approved'; f.componentInstance.save(); await f.whenStable();
   expect(f.nativeElement.querySelector('.action-confirmation').textContent).toContain('Approve this manager?');
   const labels=[...f.nativeElement.querySelectorAll('app-owner-document header strong')].map((el:any)=>el.textContent);
   expect(labels).toEqual(['Manager’s government-issued ID','Signed authorization from the property owner']);
   expect(f.nativeElement.textContent).toContain('The manager’s consent does not cover the owner’s ID.');
   f.destroy();
 });
 it('requires explanatory feedback for rejection before opening confirmation',async()=>{const f=TestBed.createComponent(OwnerApplicationReviewComponent);f.componentRef.setInput('account',account);await f.whenStable();f.componentInstance.status='rejected';f.componentInstance.save();expect(f.componentInstance.confirming()).toBe(false);f.destroy();});
});
