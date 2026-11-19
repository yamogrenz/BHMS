import {TestBed} from '@angular/core/testing';
import {BookingSchedulePickerComponent} from './booking-schedule-picker.component';

describe('Booking schedule popup',()=>{
  let originalShow:PropertyDescriptor|undefined,originalClose:PropertyDescriptor|undefined,originalScroll:PropertyDescriptor|undefined;
  beforeEach(()=>{
    originalShow=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'showModal');originalClose=Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype,'close');originalScroll=Object.getOwnPropertyDescriptor(HTMLElement.prototype,'scrollIntoView');
    Object.defineProperty(HTMLDialogElement.prototype,'showModal',{configurable:true,value:function(this:HTMLDialogElement){this.setAttribute('open','');}});
    Object.defineProperty(HTMLDialogElement.prototype,'close',{configurable:true,value:function(this:HTMLDialogElement){this.removeAttribute('open');}});
    Object.defineProperty(HTMLElement.prototype,'scrollIntoView',{configurable:true,value:vi.fn()});
  });
  afterEach(()=>{
    for(const [prototype,name,value] of [[HTMLDialogElement.prototype,'showModal',originalShow],[HTMLDialogElement.prototype,'close',originalClose],[HTMLElement.prototype,'scrollIntoView',originalScroll]] as const){if(value)Object.defineProperty(prototype,name,value);else Reflect.deleteProperty(prototype,name);}
  });
  async function setup(kind:'date'|'time',value:string){const fixture=TestBed.createComponent(BookingSchedulePickerComponent);await fixture.whenStable();const component=fixture.componentInstance,picked=vi.fn();component.picked.subscribe(picked);component.open(kind,value,new Event('click'));await fixture.whenStable();return {fixture,component,picked,root:fixture.nativeElement as HTMLElement};}
  it('shows the correct leap-year calendar and commits only after Done',async()=>{
    const {fixture,component,picked,root}=await setup('date','2028-02-01');
    expect(component.monthLabel).toBe('February 2028');expect(root.querySelector('[data-date="2028-02-29"]')).not.toBeNull();expect(root.querySelector('[data-date="2028-02-30"]')).toBeNull();
    root.querySelector<HTMLButtonElement>('[data-date="2028-02-29"]')!.click();expect(picked).not.toHaveBeenCalled();root.querySelector<HTMLButtonElement>('.schedule-done')!.click();expect(picked).toHaveBeenCalledWith({kind:'date',value:'2028-02-29'});expect(root.querySelector('dialog')?.open).toBe(false);fixture.destroy();
  });
  it('navigates across a year boundary without changing the current selection',async()=>{
    const {fixture,component,picked}=await setup('date','2026-12-31');component.changeMonth(1);expect(component.monthLabel).toBe('January 2027');component.changeMonth(-1);expect(component.monthLabel).toBe('December 2026');expect(component.draftDate).toBe('2026-12-31');expect(picked).not.toHaveBeenCalled();fixture.destroy();
  });
  it('discards tentative choices when Cancel is pressed',async()=>{
    const {fixture,component,picked,root}=await setup('date','2028-02-01');component.draftDate='2028-02-29';root.querySelector<HTMLButtonElement>('.schedule-cancel')!.click();expect(picked).not.toHaveBeenCalled();expect(root.querySelector('dialog')?.open).toBe(false);fixture.destroy();
  });
  it.each([['00:05',12,5,'AM'],['12:30',12,30,'PM'],['16:28',4,28,'PM'],['23:59',11,59,'PM']] as const)('preserves precise 24-hour time %s',async(value,hour,minute,period)=>{
    const {fixture,component,picked,root}=await setup('time',value);expect(component.hour).toBe(hour);expect(component.minute).toBe(minute);expect(component.period).toBe(period);expect(root.querySelectorAll('.schedule-minute')).toHaveLength(60);component.confirm();expect(picked).toHaveBeenCalledWith({kind:'time',value});fixture.destroy();
  });
  it('converts the selected time to the existing booking payload format',async()=>{
    const {fixture,component,picked,root}=await setup('time','09:00');root.querySelectorAll<HTMLButtonElement>('.schedule-hour')[3].click();root.querySelectorAll<HTMLButtonElement>('.schedule-minute')[28].click();root.querySelectorAll<HTMLButtonElement>('.schedule-period')[1].click();component.confirm();expect(picked).toHaveBeenCalledWith({kind:'time',value:'16:28'});fixture.destroy();
  });
  it('closes only the picker on Escape without passing it to the booking dialog',async()=>{
    const {fixture,picked,root}=await setup('time','16:30');const parentKey=vi.fn();document.addEventListener('keydown',parentKey);
    root.querySelector('dialog')!.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));expect(root.querySelector('dialog')?.open).toBe(false);expect(parentKey).not.toHaveBeenCalled();expect(picked).not.toHaveBeenCalled();document.removeEventListener('keydown',parentKey);fixture.destroy();
  });
});
