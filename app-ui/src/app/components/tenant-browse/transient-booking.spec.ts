import {provideHttpClient} from '@angular/common/http';
import {HttpTestingController,provideHttpClientTesting} from '@angular/common/http/testing';
import {TestBed} from '@angular/core/testing';
import {Router} from '@angular/router';
import {TenantBrowseComponent} from './tenant-browse.component';
import {MessagingService} from '../../services/messaging.service';
describe('Transient booking review',()=>{
 const api='http://localhost:5000/api',room={id:8,owner_id:9,room_number:'T1',room_type:'transient',monthly_rate:0,nightly_rate_cents:100000,capacity:4,available_slots:4,status:'available',image_urls:[],reservation_refund_policy:'refundable',reservation_policy_note:''};
 function setup(){TestBed.configureTestingModule({imports:[TenantBrowseComponent],providers:[provideHttpClient(),provideHttpClientTesting(),{provide:Router,useValue:{navigate:vi.fn()}},{provide:MessagingService,useValue:{}}]});const f=TestBed.createComponent(TenantBrowseComponent),http=TestBed.inject(HttpTestingController);f.componentRef.setInput('token','tenant-test');http.expectOne(request => request.url === api+'/rooms').flush([room]);f.detectChanges();http.expectOne(api+'/rooms/waitlist/mine').flush({roomIds:[]});http.expectOne(api+'/rooms/saved').flush({roomIds:[]});f.componentInstance.book(room);return {f,http,c:f.componentInstance};}
 afterEach(()=>TestBed.inject(HttpTestingController).verify());
 it('checks actual date availability before exposing prices and consent',()=>{
  const {f,http,c}=setup();c.moveInDate='2099-12-01';c.moveInDate='2099-12-01';c.arrivalTime='16:30';c.stayDays=3;c.guestCount=2;c.reviewBooking();expect(c.checkingStayDates).toBe(true);expect(c.bookingStep).toBe('details');http.expectOne(api+'/rooms/8/availability?checkIn=2099-12-01&arrivalTime=16%3A30&stayDays=3').flush({available:false,nightlyRateCents:100000});expect(c.bookingStep).toBe('details');expect(c.bookingError).toContain('reserved');c.reviewBooking();http.expectOne(api+'/rooms/8/availability?checkIn=2099-12-01&arrivalTime=16%3A30&stayDays=3').flush({available:true,nightlyRateCents:100000});expect(c.bookingStep).toBe('review');http.expectNone(api+'/bookings');c.reservationAccepted=true;c.houseRulesAccepted=true;c.submitBooking();const r=http.expectOne(api+'/bookings');expect(r.request.body).toMatchObject({moveInDate:'2099-12-01',arrivalTime:'16:30',stayDays:3,numberOfOccupants:2,nightlyRateCents:100000,reservationQuote:{feeCents:100000,holdHours:4}});r.flush({});f.destroy();
 });
 it('shows checking availability while the server responds and removes the loading panel on completion',()=>{
  const {f,http,c}=setup();c.moveInDate='2099-12-01';c.arrivalTime='16:30';c.stayDays=3;c.reviewBooking();f.changeDetectorRef.markForCheck();f.detectChanges();const root=f.nativeElement as HTMLElement;expect(root.querySelector('.booking-loading-overlay')?.textContent).toContain('Checking availability');expect(root.querySelector('.booking-loading-spinner')).not.toBeNull();expect(root.querySelector('.request-form')?.hasAttribute('inert')).toBe(true);c.reviewBooking();c.cancelBooking();expect(c.bookingRoom()).not.toBeNull();http.expectOne(api+'/rooms/8/availability?checkIn=2099-12-01&arrivalTime=16%3A30&stayDays=3').flush({available:true,nightlyRateCents:100000});f.changeDetectorRef.markForCheck();f.detectChanges();expect(root.querySelector('.booking-loading-overlay')).toBeNull();expect(root.querySelector('.booking-review')).not.toBeNull();expect(root.querySelector('.request-form')?.hasAttribute('inert')).toBe(false);f.destroy();
 });
 it('submits the selected owner window rather than the default',()=>{
  const {f,http,c}=setup();c.bookingRoom.set({...room,reservation_hold_hours:12});c.moveInDate='2099-12-01';c.arrivalTime='16:30';c.bookingStep='review';c.reservationAccepted=true;c.houseRulesAccepted=true;c.submitBooking();const r=http.expectOne(api+'/bookings');expect(r.request.body.reservationQuote.holdHours).toBe(12);r.flush({});f.destroy();
 });
 it('displays PM time in the field and review while submitting the original 24-hour value',async()=>{
  const {f,http,c}=setup();c.moveInDate='2099-12-01';c.onMoveInSchedulePicked({kind:'time',value:'23:00'});f.detectChanges();await f.whenStable();f.detectChanges();
  expect((f.nativeElement.querySelector('[name=arrivalTime]') as HTMLInputElement).value).toBe('11:00 pm');expect(c.arrivalTime).toBe('23:00');
  c.reviewBooking();http.expectOne(api+'/rooms/8/availability?checkIn=2099-12-01&arrivalTime=23%3A00&stayDays=1').flush({available:true,nightlyRateCents:100000});f.changeDetectorRef.markForCheck();f.detectChanges();await f.whenStable();f.detectChanges();expect(f.nativeElement.querySelector('.booking-stay-review').textContent).toContain('11:00 pm');
  c.reservationAccepted=true;c.houseRulesAccepted=true;c.submitBooking();const request=http.expectOne(api+'/bookings');expect(request.request.body.arrivalTime).toBe('23:00');request.flush({});f.destroy();
 });
 it('shows a capacity warning below Guests and clears it when corrected',async()=>{
  const {f,c}=setup();c.moveInDate='2099-12-01';c.arrivalTime='23:00';f.detectChanges();await f.whenStable();f.detectChanges();
  const root=f.nativeElement as HTMLElement,input=root.querySelector<HTMLInputElement>('[name=guests]')!;
  input.value='5';input.dispatchEvent(new Event('input',{bubbles:true}));f.detectChanges();await f.whenStable();f.detectChanges();
  expect(input.parentElement?.querySelector('#booking-guests-error')?.textContent).toContain('Maximum capacity: 4 guests.');expect(input.getAttribute('aria-describedby')).toBe('booking-guests-error');expect(input.getAttribute('aria-invalid')).toBe('true');expect(root.querySelector<HTMLButtonElement>('.booking-next')?.disabled).toBe(true);
  input.value='4';input.dispatchEvent(new Event('input',{bubbles:true}));f.detectChanges();await f.whenStable();f.detectChanges();expect(root.querySelector('#booking-guests-error')).toBeNull();expect(input.hasAttribute('aria-invalid')).toBe(false);expect(c.bookingDetailsValid()).toBe(true);f.destroy();
 });
 it('rejects impossible dates, same-day checkout and too many guests',()=>{
  const {f,c}=setup();c.moveInDate='2099-12-01';c.arrivalTime='16:30';c.stayDays=0;expect(c.bookingDetailsValid()).toBe(false);c.moveInDate='2100-02-30';c.stayDays=1;expect(c.bookingDetailsValid()).toBe(false);c.moveInDate='2099-12-01';c.arrivalTime='16:30';c.stayDays=3;c.guestCount=5;expect(c.bookingDetailsValid()).toBe(false);c.guestCount=4;expect(c.bookingDetailsValid()).toBe(true);f.destroy();
 });
});
