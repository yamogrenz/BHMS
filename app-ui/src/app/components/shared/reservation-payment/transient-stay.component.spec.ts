import {TestBed,ComponentFixture} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {provideHttpClientTesting,HttpTestingController} from '@angular/common/http/testing';
import {signal} from '@angular/core';
import {TransientStayComponent} from './transient-stay.component';
import {AuthSessionService} from '../../../services/auth-session.service';
describe('Transient stay payment controls',()=>{
 let fixture:ComponentFixture<TransientStayComponent>,http:HttpTestingController;
 const token=signal('test-token'),url='http://localhost:5000/api/bookings/11/transient';
 const stay={id:11,status:'confirmed',stay_nights:3,stay_total_cents:300000,nightly_rate_cents:100000,paid_cents:100000,balance_cents:200000,refund_due_cents:0,move_in_date:'2099-12-01',move_out_date:'2099-12-04',check_in_time:'14:00:00',check_out_time:'12:00:00',can_manage:false,reservation_account_name:'Owner',reservation_account_number:'09171234567',payments:[],history:[]};
 beforeEach(async()=>{
  token.set('test-token');await TestBed.configureTestingModule({imports:[TransientStayComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:AuthSessionService,useValue:{token}}]}).compileComponents();
  fixture=TestBed.createComponent(TransientStayComponent);http=TestBed.inject(HttpTestingController);fixture.componentRef.setInput('bookingId',11);fixture.detectChanges();http.expectOne(url).flush(stay);fixture.detectChanges();
 });
 afterEach(()=>{fixture.destroy();http.verify();});
 it('shows total, verified money and balance and prevents another payment during review',()=>{
  fixture.componentInstance.stay.set({...stay,payments:[{id:4,payment_for:'transient_balance',payment_status:'pending'}]});fixture.detectChanges();
  expect(fixture.nativeElement.textContent).toContain('Do not pay again');
  expect([...fixture.nativeElement.querySelectorAll('button')].some((b:any)=>b.textContent.includes('Submit balance receipt'))).toBe(false);
 });
 it('requires actual-money confirmation and sends exactly the outstanding balance',()=>{
  const c=fixture.componentInstance;c.stay.set({...stay,can_manage:true});c.open('balance/record');expect(c.valid()).toBe(false);c.verified=true;expect(c.valid()).toBe(true);c.save();
  const r=http.expectOne(url+'/balance/record');expect(r.request.body.amount).toBe(2000);expect(r.request.body.receivedConfirmed).toBe(true);c.save();http.expectNone(url+'/balance/record');r.flush({});http.expectOne(url).flush({...stay,balance_cents:0});expect(c.busy()).toBe(false);
 });
 it('preserves inputs when the server rejects an action and blocks unconfirmed refunds',()=>{
  const c=fixture.componentInstance;c.open('refund');c.note='Returned through GCash';c.reference='REF-123';expect(c.valid()).toBe(false);c.verified=true;c.save();http.expectOne(url+'/refund').flush({message:'Refund changed'},{status:409,statusText:'Conflict'});expect(c.note).toBe('Returned through GCash');expect(c.error()).toBe('Refund changed');expect(c.busy()).toBe(false);
 });
 it('ignores stale payment responses when the signed-in account changes',()=>{
  const c=fixture.componentInstance;c.open('balance/record');c.verified=true;c.save();const old=http.expectOne(url+'/balance/record');token.set('different-account');fixture.detectChanges();http.expectOne(url).flush({...stay,id:12});old.flush({});expect(c.stay()?.id).toBe(12);expect(c.action()).toBeNull();expect(c.proof()).toBe('');
 });
});
