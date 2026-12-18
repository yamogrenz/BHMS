import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TenantLeasesComponent } from './tenant-leases.component';
import type { LeaseRecord } from '../lease-records';

describe('Tenant lease records and safe rent actions', () => {
  let fixture: ComponentFixture<TenantLeasesComponent>, component: TenantLeasesComponent;
  const lease: LeaseRecord = { id:1, booking_id:31, owner_id:7, room_number:'101', room_type:'single', boarding_house_name:'Greenview Residences', start_date:'2026-10-14', monthly_rate:2009, status:'active', booking_status:'confirmed', booking_reference:'BK-LEASE-31', billing_month:'2026-10', current_due_date:'2026-10-14', due_day:14, current_payment_status:'overdue', current_remaining_amount:2009, current_paid_amount:0, deposit_amount:500, notes:'Please provide a desk.', property_rules:'Quiet hours after 10 PM.' };
  const root = () => fixture.nativeElement as HTMLElement;
  const rows = () => root().querySelectorAll<HTMLElement>('.tenant-lease-row');
  const open = async () => { rows()[0].click(); await fixture.whenStable(); };
  beforeEach(async () => {
    TestBed.configureTestingModule({imports:[TenantLeasesComponent]});
    fixture = TestBed.createComponent(TenantLeasesComponent); component = fixture.componentInstance;
    fixture.componentRef.setInput('leases',[lease,{...lease,id:2,status:'ended',current_payment_status:'not_due',current_due_date:null,current_remaining_amount:0}]);
    await fixture.whenStable();
  });
  it('highlights room numbers, shows real references and billing balances, and summarizes only active leases', () => {
    expect(rows()).toHaveLength(2); expect(rows()[0].querySelector('.lease-room strong')?.textContent).toContain('Room 101');
    expect(rows()[0].textContent).toContain('Greenview Residences'); expect(rows()[0].textContent).toContain('BK-LEASE-31');
    expect(component.active()).toHaveLength(1); expect(component.monthlyRent()).toBe(2009); expect(component.balance()).toBe(2009);
    expect(root().querySelectorAll('.pay-rent')).toHaveLength(1); expect(root().textContent).toContain('not an all-time statement');
  });
  it('keeps outstanding bills visible after move-out, then reflects settlement', async () => {
    const ended = {...lease, status:'ended', current_due_date:null, current_payment_status:'not_due', current_remaining_amount:0,
      settlement:{rent_cents:100000, utility_cents:15000, pending_cents:15000, verified_cents:0, balance_cents:115000}};
    fixture.componentRef.setInput('leases', [ended]); await fixture.whenStable();
    expect(rows()[0].textContent).toContain('Balance due');
    expect(rows()[0].textContent).toContain('1,150.00');
    await open();
    const panel = () => root().querySelector('.tenant-lease-dialog')?.textContent;
    expect(panel()).toContain('Ended · Balance due');
    expect(panel()).toContain('Pending verification');
    expect(panel()).not.toContain('Remaining this month');
    fixture.componentRef.setInput('leases', [{...ended, settlement:{rent_cents:0, utility_cents:0, pending_cents:0, verified_cents:115000, balance_cents:0}}]);
    await fixture.whenStable(); expect(panel()).toContain('Ended · Settled');
  });
  it('filters by room, property, reference and lease status without losing the summary', async () => {
    component.search.set('bk-lease-31'); component.status.set('active'); await fixture.whenStable(); expect(rows()).toHaveLength(1);
    component.search.set('missing'); await fixture.whenStable(); expect(rows()).toHaveLength(0); expect(root().textContent).toContain('No matching leases'); expect(component.monthlyRent()).toBe(2009);
    component.search.set('greenview'); component.status.set('ended'); await fixture.whenStable(); expect(rows()).toHaveLength(1);
  });
  it('opens compact read-only details on record click with an X, notes, rules and actionable footer', async () => {
    await open(); const modal = root().querySelector('.tenant-lease-dialog')!;
    expect(modal.getAttribute('aria-modal')).toBe('true'); expect(root().querySelector('.tenant-leases-card')?.hasAttribute('inert')).toBe(true);
    expect(modal.textContent).toContain('Please provide a desk.'); expect(modal.textContent).toContain('Quiet hours after 10 PM.'); expect(modal.textContent).toContain('not proof of payment');
    expect(modal.querySelectorAll('input,select,textarea')).toHaveLength(0); expect(modal.textContent).not.toMatch(/Delete lease|End lease|Edit lease/);
    expect(document.activeElement?.classList.contains('lease-close')).toBe(true);
    modal.querySelector<HTMLButtonElement>('.lease-close')!.click(); await fixture.whenStable(); expect(component.selected()).toBeNull(); expect(document.activeElement).toBe(rows()[0]);
  });
  it('supports keyboard opening, focus trapping, and Escape with focus restoration', async () => {
    rows()[0].dispatchEvent(new KeyboardEvent('keydown',{key:' ',bubbles:true,cancelable:true})); await fixture.whenStable();
    const modal = root().querySelector<HTMLElement>('.tenant-lease-dialog')!;
    const buttons = [...modal.querySelectorAll<HTMLButtonElement>('button')]; for (const button of buttons) vi.spyOn(button,'getClientRects').mockReturnValue([{}] as unknown as DOMRectList);
    buttons.at(-1)!.focus(); modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true})); expect(document.activeElement).toBe(buttons[0]);
    buttons[0].focus(); modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true})); expect(document.activeElement).toBe(buttons.at(-1));
    modal.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})); await fixture.whenStable(); expect(component.selected()).toBeNull(); expect(document.activeElement).toBe(rows()[0]);
  });
  it('opens review for the exact booking and current billing month without opening details', () => {
    const pay = vi.fn(); component.payRequested.subscribe(pay); rows()[0].querySelector<HTMLButtonElement>('.pay-rent')!.click();
    expect(pay).toHaveBeenCalledWith({booking_id:31,rent_month:'2026-10',can_pay:true}); expect(component.selected()).toBeNull();
  });
  it.each(['paid','pending','not_due','unknown'])('does not offer duplicate or inapplicable rent payments for %s', async status => {
    const record = {...lease,current_payment_status:status}; fixture.componentRef.setInput('leases',[record]); await fixture.whenStable();
    const pay = vi.fn(); component.payRequested.subscribe(pay); component.pay(record);
    expect(component.canPay(record)).toBe(false); expect(root().querySelector('.pay-rent')).toBeNull(); expect(pay).not.toHaveBeenCalled();
  });
  it('blocks partial, ended, future, missing or invalid billing data and unconfirmed bookings', () => {
    const pay = vi.fn(); component.payRequested.subscribe(pay);
    for (const record of [{...lease,current_paid_amount:100,current_remaining_amount:1909},{...lease,status:'ended'},{...lease,booking_status:'pending'},{...lease,booking_id:undefined},{...lease,current_due_date:null},{...lease,billing_month:'2026-99'},{...lease,current_remaining_amount:0}]) {
      expect(component.canPay(record)).toBe(false); component.pay(record);
    }
    expect(pay).not.toHaveBeenCalled(); expect(component.rentStatus({...lease,current_paid_amount:100})).toBe('Partially paid');
  });
  it('disables rent review and explains a payment status refresh failure', async () => {
    fixture.componentRef.setInput('paymentError','Unavailable'); await fixture.whenStable(); expect(component.canPay(lease)).toBe(false);
    expect(root().querySelector('.pay-rent')).toBeNull(); expect(root().querySelector('[role=alert]')?.textContent).toContain('Review your payments');
  });
  it('opens owner messaging without closing lease details and routes payment history and payment history to the existing payments screen', async () => {
    const message = vi.fn(), payments = vi.fn(); component.messageRequested.subscribe(message); component.paymentsRequested.subscribe(payments);
    await open(); component.message(lease); expect(message).toHaveBeenCalledWith({record:expect.objectContaining({kind:'lease'}),ownerId:7,context:'Greenview Residences · Room 101'}); expect(component.selected()?.id).toBe(lease.id);
    component.message({...lease,owner_id:undefined}); expect(message).toHaveBeenCalledTimes(1);
    component.payments(); expect(payments).toHaveBeenCalledOnce();
  });
  it('reflects refreshed rent data immediately and removes stale actions while details remain open', async () => {
    await open(); fixture.componentRef.setInput('leases',[{...lease,current_payment_status:'paid',current_paid_amount:2009,current_remaining_amount:0}]); await fixture.whenStable();
    expect(component.selected()?.current_payment_status).toBe('paid'); expect(root().querySelector('.pay-rent')).toBeNull(); expect(component.balance()).toBe(0);
    fixture.componentRef.setInput('leases',[]); await fixture.whenStable(); expect(root().querySelector('.tenant-lease-dialog')).toBeNull(); expect(root().textContent).toContain('No leases yet');
  });

  it('offers the exact one-time deposit independently from the rent balance',async()=>{
    const action=vi.fn();component.depositRequested.subscribe(action);await open();expect(component.depositBalance(lease)).toEqual({remaining:500,status:'Unpaid',canPay:true});component.payDeposit(lease);expect(action).toHaveBeenCalledWith(31);expect(component.selected()).toBeNull();expect(component.balance()).toBe(2009);
  });
  it('separates rent from deposits and prevents pending, paid, refunded and inactive deposit actions',()=>{
    for(const status of ['pending','paid','refunded']){
      fixture.componentRef.setInput('paymentRecords',[{id:91,booking_id:31,payment_for:'deposit',amount:500,payment_status:status}]);expect(component.depositBalance(lease).canPay).toBe(false);
    }
    fixture.componentRef.setInput('paymentRecords',[{id:92,booking_id:31,payment_for:'rent',amount:2009,payment_status:'paid'}]);expect(component.depositBalance(lease).remaining).toBe(500);
    expect(component.depositBalance({...lease,deposit_amount:0}).canPay).toBe(false);expect(component.depositBalance({...lease,status:'ended'}).canPay).toBe(false);
  });

});
