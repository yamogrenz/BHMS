import { TestBed } from '@angular/core/testing';
import type { Booking } from '../../bookings/booking';
import { TenantOverviewComponent } from './tenant-overview.component';

describe('Tenant overview',()=>{
  const bookings:Booking[]=Array.from({length:7},(_,index)=>({id:index+1,booking_reference:'BK-'+(index+1),boarding_house_name:'Main property',room_number:'101',move_in_date:'2026-10-30',monthly_rate:1500,status:['pending','confirmed','checked_in','cancelled','rejected','completed','pending'][index]}));
  it('shows tenant counts, only five recent bookings and the original status labels',async()=>{
    const fixture=TestBed.createComponent(TenantOverviewComponent);fixture.componentRef.setInput('bookings',bookings);fixture.componentRef.setInput('paymentCount',3);await fixture.whenStable();
    const root:HTMLElement=fixture.nativeElement;
    expect([...root.querySelectorAll('.metric strong')].map(node=>node.textContent?.trim())).toEqual(['7','3','2']);
    expect(root.querySelectorAll('tbody tr')).toHaveLength(5);expect(root.textContent).toContain('Confirmed');expect(root.textContent).not.toContain('BK-6');
    fixture.componentRef.setInput('bookings',[]);await fixture.whenStable();expect(root.querySelector('.empty')?.textContent).toContain('No booking records yet');expect(fixture.componentInstance.activeBookingCount()).toBe(0);
  });
  it('emits refresh and bookings navigation without loading data itself',async()=>{
    const fixture=TestBed.createComponent(TenantOverviewComponent),refresh=vi.fn(),navigate=vi.fn();fixture.componentInstance.refreshRequested.subscribe(refresh);fixture.componentInstance.navigateRequested.subscribe(navigate);await fixture.whenStable();
    fixture.nativeElement.querySelector('.secondary').click();fixture.nativeElement.querySelector('.text-button').click();expect(refresh).toHaveBeenCalledOnce();expect(navigate).toHaveBeenCalledWith('bookings');
  });
  it('preserves the guest overview fallback without displaying tenant metrics',async()=>{
    const fixture=TestBed.createComponent(TenantOverviewComponent);fixture.componentRef.setInput('role','guest');await fixture.whenStable();expect(fixture.nativeElement.querySelector('h2').textContent).toContain('System activity');expect(fixture.nativeElement.querySelectorAll('.metric')).toHaveLength(0);
  });
});
