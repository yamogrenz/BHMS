import { ComponentFixture, TestBed } from '@angular/core/testing';
import { OwnerBookingDetailsComponent } from './owner-booking-details.component';

describe('Compact owner booking details', () => {
  let fixture: ComponentFixture<OwnerBookingDetailsComponent>, component: OwnerBookingDetailsComponent;
  const booking = {id:1,booking_reference:'BK-1792780935273-D375L',tenant_id:2,tenant_name:'Maria Santos',tenant_email:'maria@example.com',tenant_phone:'09171234567',boarding_house_name:'Sunset House',room_number:'104',room_type:'single',move_in_date:'2026-10-26',move_out_date:null,monthly_rate:8000,status:'pending',number_of_occupants:1,primary_purpose:'working_professional',notes:'First request line.\nSecond request line.',length_of_stay_months:6,deposit_amount:1500,created_at:'2026-10-24'};
  beforeEach(async()=>{
    TestBed.configureTestingModule({imports:[OwnerBookingDetailsComponent]});fixture=TestBed.createComponent(OwnerBookingDetailsComponent);component=fixture.componentInstance;fixture.componentRef.setInput('booking',booking);fixture.componentRef.setInput('canManage',true);await fixture.whenStable();
  });
  it('retains all booking details while grouping identity, metrics, stay and notes',()=>{
    const root=fixture.nativeElement as HTMLElement, dialog=root.querySelector('.booking-details-modal')!;
    expect(dialog.getAttribute('role')).toBe('dialog');expect(dialog.getAttribute('aria-labelledby')).toBe('owner-booking-title');
    expect(root.querySelector('h2')?.textContent).toBe(booking.tenant_name);expect(root.querySelector('.booking-email')?.textContent).toBe(booking.tenant_email);expect(root.querySelectorAll('.owner-booking-metrics>div')).toHaveLength(3);
    for(const text of ['Room 104','Sunset House',booking.booking_reference,'Oct 26, 2026','Open ended','8,000.00','Working Professional','Pending',booking.notes,'09171234567','1,500.00','6 month(s)'])expect(dialog.textContent).toContain(text);
    expect(dialog.textContent).not.toContain('Working_professional');expect(document.activeElement?.classList.contains('owner-booking-close')).toBe(true);
  });
  it('uses safe fallbacks and avoids duplicate Room labels',async()=>{
    fixture.componentRef.setInput('booking',{...booking,room_number:'Room 104',tenant_name:'',tenant_email:'',number_of_occupants:undefined,primary_purpose:'',notes:'',length_of_stay_months:undefined,deposit_amount:undefined,tenant_phone:undefined,created_at:undefined});await fixture.whenStable();const text=fixture.nativeElement.textContent;
    expect(text).toContain('Tenant name not provided');expect(text).toContain('Email not provided');expect(text).toContain('No special requests.');expect(text).not.toContain('Room Room');expect(text).toContain('Not specified');
  });
  it('keeps only message, confirm and reject actions on a pending booking',()=>{
    const message=vi.fn(),status=vi.fn(),remove=vi.fn();component.messageRequested.subscribe(message);component.statusRequested.subscribe(status);component.deleteRequested.subscribe(remove);
    expect([...fixture.nativeElement.querySelectorAll('footer button')].map((button:HTMLButtonElement)=>button.textContent?.trim())).toEqual(['Confirm booking','Decline request']);
    expect(fixture.nativeElement.querySelector('header .owner-booking-message')?.getAttribute('aria-label')).toBe('Message tenant');
    expect(fixture.nativeElement.querySelector('.owner-booking-delete')).toBeNull();component.remove();
    fixture.nativeElement.querySelector('.owner-booking-message').click();fixture.nativeElement.querySelector('.owner-booking-approve').click();fixture.nativeElement.querySelector('.owner-booking-reject').click();
    expect(message).toHaveBeenCalledWith(2);expect(status.mock.calls).toEqual([['confirmed'],['rejected']]);expect(remove).not.toHaveBeenCalled();expect(booking.status).toBe('pending');
  });
  it('never offers cancellation or termination for confirmed or checked-in bookings',async()=>{
    const remove=vi.fn();component.deleteRequested.subscribe(remove);
    for(const status of ['confirmed','checked_in']){fixture.componentRef.setInput('booking',{...booking,status});await fixture.whenStable();expect(fixture.nativeElement.querySelector('.owner-booking-delete')).toBeNull();component.remove();expect(fixture.nativeElement.textContent).not.toMatch(/Cancel booking|Terminate lease/);}
    expect(remove).not.toHaveBeenCalled();
  });
  it('shows review actions only for pending records',async()=>{
    const review=vi.fn();component.statusRequested.subscribe(review);
    for(const status of ['confirmed','checked_in','completed','cancelled','rejected']){fixture.componentRef.setInput('booking',{...booking,status});await fixture.whenStable();expect(fixture.nativeElement.querySelector('.owner-booking-approve')).toBeNull();expect(fixture.nativeElement.querySelector('.owner-booking-reject')).toBeNull();expect(fixture.nativeElement.querySelector('.owner-booking-message')).not.toBeNull();component.review('confirmed');}
    expect(review).not.toHaveBeenCalled();
  });
  it('offers Delete booking only for declined or cancelled history, never pending or completed bookings',async()=>{
    for(const status of ['pending','rejected','cancelled','completed']){fixture.componentRef.setInput('booking',{...booking,status});await fixture.whenStable();const button=fixture.nativeElement.querySelector('.owner-booking-delete');expect(button?.textContent.trim()??null).toBe(['rejected','cancelled'].includes(status)?'Delete booking':null);}
  });
  it('offers no management controls to a read-only viewer',async()=>{
    fixture.componentRef.setInput('canManage',false);await fixture.whenStable();expect(fixture.nativeElement.querySelector('footer')).toBeNull();const remove=vi.fn(),message=vi.fn(),status=vi.fn();component.deleteRequested.subscribe(remove);component.messageRequested.subscribe(message);component.statusRequested.subscribe(status);component.remove();component.message();component.review('confirmed');expect(remove).not.toHaveBeenCalled();expect(message).not.toHaveBeenCalled();expect(status).not.toHaveBeenCalled();
  });
  it('keeps the background card inactive while deletion confirmation is open',async()=>{
    fixture.componentRef.setInput('inactive',true);await fixture.whenStable();expect(fixture.nativeElement.querySelector('.booking-details-modal').hasAttribute('inert')).toBe(true);const close=vi.fn(),remove=vi.fn();component.closed.subscribe(close);component.deleteRequested.subscribe(remove);component.close();component.remove();expect(close).not.toHaveBeenCalled();expect(remove).not.toHaveBeenCalled();
  });
  it('traps keyboard focus within the card and closes with Escape',()=>{
    const first=fixture.nativeElement.querySelector('.owner-booking-message') as HTMLButtonElement,last=fixture.nativeElement.querySelector('.owner-booking-reject') as HTMLButtonElement,modal=fixture.nativeElement.querySelector('.booking-details-modal') as HTMLElement;
    last.focus();modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));expect(document.activeElement).toBe(first);
    modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));expect(document.activeElement).toBe(last);
    const close=vi.fn();component.closed.subscribe(close);modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));expect(close).toHaveBeenCalledOnce();
  });
  it('blocks acceptance in a full room, explains why, and still permits an explicit decline',async()=>{
    const review=vi.fn();component.statusRequested.subscribe(review);fixture.componentRef.setInput('booking',{...booking,available_slots:0,room_status:'available'});await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('.owner-booking-approve').disabled).toBe(true);expect(fixture.nativeElement.querySelector('.booking-approval-notice').textContent).toContain('No spots available');
    component.review('confirmed');expect(review).not.toHaveBeenCalled();component.review('rejected');expect(review).toHaveBeenCalledWith('rejected');
  });
});
