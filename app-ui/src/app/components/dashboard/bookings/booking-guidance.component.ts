import {Component, computed, input} from '@angular/core';
import {DatePipe} from '@angular/common';
import {BookingFlowRecord, bookingStatusLabel, nextBookingAction} from './booking-guidance';
@Component({
  selector:'app-booking-guidance', imports:[DatePipe],
  template: `<section class="booking-guidance" aria-label="Booking progress and next step" [attr.data-status]="booking().status">
    <div class="flow-heading"><div><small>{{owner() ? 'YOUR NEXT ACTION' : 'WHAT HAPPENS NEXT'}}</small><h3>{{next()}}</h3></div><span>{{status()}}</span></div>
    @if(booking().status==='pending'){<p>{{owner()?'Pending requests do not reserve a room or spot.':'Your request does not reserve a room or spot.'}} Availability is checked again when the owner accepts.</p>}
    @if(booking().status==='awaiting_payment'){<p>The {{booking().stay_type==='transient'?'whole room':'spot'}} is temporarily held. Submit proof by <strong>{{booking().reservation_expires_at | date:'MMM d, y, h:mm a':'+0800'}}</strong> (Philippine time). Unpaid holds expire automatically.</p>}
    @if(booking().status==='payment_review'){<p>The reservation stays held while the owner checks the actual funds. Submitting proof does not yet confirm payment.</p>}
    @if(booking().status==='confirmed'){<p>{{booking().reservation_fee_cents ? 'The reservation payment is verified and credited toward your '+(booking().stay_type==='transient'?'stay total.':'first rent bill.') : 'The owner accepted this booking. No reservation payment was required.'}}</p>}
    @if(!ended()) {<ol aria-label="Booking stages">@for(step of steps();track $index){<li [class.done]="$index<stage()" [class.current]="$index===stage()" [attr.aria-current]="$index===stage()?'step':null"><b aria-hidden="true">{{stage() > $index ? '✓' : $index+1}}</b><span>{{step}}</span></li>}</ol>}
    @if(booking().reservation_fee_cents){<dl><div><dt>Booking</dt><dd>{{['awaiting_payment','payment_review'].includes(booking().status)?'Accepted; confirmation pending':status()}}</dd></div><div><dt>Reservation payment</dt><dd>{{payment()}}</dd></div>@if(refund()){<div><dt>Refund</dt><dd>{{refund()}}</dd></div>}</dl>}
    @if(booking().decline_reason){<div class="flow-reason"><strong>Reason from the owner</strong><p>{{booking().decline_reason}}</p></div>}
  </section>`,
  styleUrl:'./booking-guidance.css',
})
export class BookingGuidanceComponent {
  readonly booking=input.required<BookingFlowRecord>();readonly owner=input(false);
  readonly status=computed(()=>bookingStatusLabel(this.booking().status));
  readonly next=computed(()=>nextBookingAction(this.booking(),this.owner()));
  readonly ended=computed(()=>['rejected','cancelled','expired','completed'].includes(this.booking().status));
  readonly steps=computed(()=>this.booking().reservation_fee_cents?['Request sent','Owner accepts','Payment proof','Owner verifies','Confirmed']:['Request sent','Owner reviews','Confirmed']);
  readonly stage=computed(()=>this.booking().reservation_fee_cents?({pending:1,awaiting_payment:2,payment_review:3,confirmed:4,checked_in:4} as Record<string,number>)[this.booking().status]??0:this.booking().status==='pending'?1:2);
  readonly payment=computed(()=>({requested:'Not due yet',unpaid:'Awaiting payment',under_review:'Under review',paid:'Verified',refund_review:'Needs review',refund_required:'Verified; refund due',refunded:'Refunded',forfeited:'Retained under accepted policy'} as Record<string,string>)[this.booking().reservation_state||'']||'View payment history');
  readonly refund=computed(()=>({refund_review:'Review required',refund_required:'Awaiting return of funds',refunded:'Recorded as returned'} as Record<string,string>)[this.booking().reservation_state||'']||'');
}
