import { TestBed, ComponentFixture } from '@angular/core/testing';
import { PaymentRefundFormComponent } from './payment-refund-form.component';

describe('Payment refund popup', () => {
  let fixture: ComponentFixture<PaymentRefundFormComponent>;
  const originalShow = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');
  const originalClose = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');
  beforeEach(async () => {
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    await TestBed.configureTestingModule({imports:[PaymentRefundFormComponent]}).compileComponents();
    fixture=TestBed.createComponent(PaymentRefundFormComponent);
    fixture.componentRef.setInput('payment',{id:1,amount:600,payment_for:'rent',payment_status:'paid',created_at:'2026-11-13',tenant_name:'Maria',room_number:'101',boarding_house_name:'Garden House'});
    await fixture.whenStable();
  });
  afterEach(()=>{fixture.destroy();if(originalShow)Object.defineProperty(HTMLDialogElement.prototype,'showModal',originalShow);else Reflect.deleteProperty(HTMLDialogElement.prototype,'showModal');if(originalClose)Object.defineProperty(HTMLDialogElement.prototype,'close',originalClose);else Reflect.deleteProperty(HTMLDialogElement.prototype,'close');});
  it('shows the payment context and requires a reason and returned-money consent before continuing',()=>{
    const c=fixture.componentInstance,done=vi.fn();c.continued.subscribe(done);
    expect(fixture.nativeElement.textContent).toContain('600.00');expect(fixture.nativeElement.textContent).toContain('Maria');
    c.next();expect(done).not.toHaveBeenCalled();fixture.componentRef.setInput('reason','Money returned');fixture.detectChanges();
    c.next();expect(done).not.toHaveBeenCalled();fixture.componentRef.setInput('returned',true);fixture.detectChanges();
    c.next();expect(done).toHaveBeenCalledOnce();
  });
  it('cancels the form on Escape but yields to the final confirmation when suspended',()=>{
    const cancelled=vi.fn();fixture.componentInstance.cancelled.subscribe(cancelled);
    const first=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});document.dispatchEvent(first);
    expect(cancelled).toHaveBeenCalledOnce();expect(first.defaultPrevented).toBe(true);
    fixture.componentRef.setInput('suspended',true);fixture.detectChanges();
    const next=new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true});document.dispatchEvent(next);
    expect(cancelled).toHaveBeenCalledOnce();expect(next.defaultPrevented).toBe(false);
  });
  it('blocks close and repeat continuation while saving',()=>{
    const c=fixture.componentInstance,cancelled=vi.fn(),done=vi.fn();c.cancelled.subscribe(cancelled);c.continued.subscribe(done);
    fixture.componentRef.setInput('reason','Money returned');fixture.componentRef.setInput('returned',true);fixture.componentRef.setInput('busy',true);fixture.detectChanges();
    c.cancel();c.next();expect(cancelled).not.toHaveBeenCalled();expect(done).not.toHaveBeenCalled();
  });
});
