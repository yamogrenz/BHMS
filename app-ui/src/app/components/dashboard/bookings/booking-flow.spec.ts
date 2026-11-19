import {TestBed} from '@angular/core/testing';
import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {BookingGuidanceComponent} from './booking-guidance.component';
import {OwnerBookingActionsComponent} from './owner-booking-actions/owner-booking-actions.component';
import {nextBookingAction} from './booking-guidance';
describe('Booking stage and payment transparency',()=>{
 it('keeps acceptance, payment verification, expiry and refunds distinct',async()=>{
  const f=TestBed.createComponent(BookingGuidanceComponent);
  f.componentRef.setInput('booking',{status:'pending',reservation_fee_cents:50000,reservation_state:'requested'});await f.whenStable();
  expect(f.nativeElement.textContent).toContain('No payment due yet');expect(f.nativeElement.textContent).toContain('does not reserve');
  f.componentRef.setInput('booking',{status:'payment_review',reservation_fee_cents:50000,reservation_state:'under_review'});await f.whenStable();
  expect(f.nativeElement.textContent).toContain('Do not pay again');expect(f.nativeElement.textContent).toContain('confirmation pending');expect(f.nativeElement.querySelector('[aria-current=step]')?.textContent).toContain('Owner verifies');
  f.componentRef.setInput('booking',{status:'expired',reservation_fee_cents:50000,reservation_state:'refund_required'});await f.whenStable();
  expect(f.nativeElement.textContent).toContain('refund status');expect(f.nativeElement.querySelector('ol')).toBeNull();
  f.destroy();
 });
 it('shows a decision reason without replacing the tenant special request',async()=>{
  const f=TestBed.createComponent(BookingGuidanceComponent);f.componentRef.setInput('booking',{status:'rejected',decline_reason:'The requested arrival is unavailable.'});await f.whenStable();expect(f.nativeElement.textContent).toContain('The requested arrival is unavailable.');f.destroy();
 });
 it('explains different next actions for tenant and owner',()=>{
  expect(nextBookingAction({status:'payment_review'},true)).toContain('verify funds');expect(nextBookingAction({status:'awaiting_payment'})).toContain('submit proof');expect(nextBookingAction({status:'confirmed',stay_type:'transient'})).toContain('remaining balance');
 });
 it('requires and submits a decline reason, retaining it for a failed retry',async()=>{
  TestBed.configureTestingModule({providers:[provideHttpClient(),provideHttpClientTesting()]});const f=TestBed.createComponent(OwnerBookingActionsComponent),http=TestBed.inject(HttpTestingController);const row={id:1,status:'pending',booking_reference:'BK-FLOW'};f.componentRef.setInput('token','owner-test');f.componentRef.setInput('records',[row]);await f.whenStable();f.componentInstance.open('rejected',[row]);f.componentInstance.confirm();http.expectNone(()=>true);expect(f.componentInstance.error()).toContain('reason');f.componentInstance.declineReason.set('The requested arrival is unavailable.');f.componentInstance.confirm();const req=http.expectOne('http://localhost:5000/api/bookings/owner-reviews');expect(req.request.body.declineReason).toBe('The requested arrival is unavailable.');req.flush({message:'Please retry.'},{status:503,statusText:'Unavailable'});expect(f.componentInstance.declineReason()).toContain('arrival');expect(f.componentInstance.confirmation()).not.toBeNull();f.destroy();http.verify();
 });
});
