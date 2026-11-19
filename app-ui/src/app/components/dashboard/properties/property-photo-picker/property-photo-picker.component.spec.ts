import {TestBed} from '@angular/core/testing';
import {PropertyPhotoPickerComponent} from './property-photo-picker.component';

describe('Property photo selection warnings',()=>{
 beforeEach(()=>{vi.useFakeTimers();TestBed.configureTestingModule({imports:[PropertyPhotoPickerComponent]});});
 afterEach(()=>{vi.restoreAllMocks();vi.useRealTimers();});
 const photo=()=>new File(['photo'],'photo.png',{type:'image/png'});
 const choose=(component:PropertyPhotoPickerComponent,files:File[])=>component.choose({target:{files,value:'selected'}} as unknown as Event);
 it('reports the total limit rather than the format error and preserves selected photos',async()=>{
  const f=TestBed.createComponent(PropertyPhotoPickerComponent);f.componentRef.setInput('photos',['one','two','three','four']);f.detectChanges();const selected=vi.fn(),reading=vi.fn();f.componentInstance.photosChange.subscribe(selected);f.componentInstance.readingChange.subscribe(reading);
  await choose(f.componentInstance,[photo(),photo()]);f.detectChanges();
  expect(f.componentInstance.error()).toBe('Choose up to 5 photos for this property.');expect(f.componentInstance.photos()).toHaveLength(4);expect(selected).not.toHaveBeenCalled();expect(reading).not.toHaveBeenCalled();expect(f.nativeElement.querySelector('.listing-photo-warning')?.getAttribute('role')).toBe('alert');expect(f.nativeElement.querySelector('.listing-photo-error')).toBeNull();f.destroy();
 });
 it('rejects more than five photos in the first selection',async()=>{const f=TestBed.createComponent(PropertyPhotoPickerComponent);await choose(f.componentInstance,Array.from({length:6},photo));expect(f.componentInstance.error()).toContain('up to 5 photos');expect(f.componentInstance.reading()).toBe(false);f.destroy();});
 it('still identifies an actual invalid image type',async()=>{const f=TestBed.createComponent(PropertyPhotoPickerComponent);await choose(f.componentInstance,[new File(['document'],'file.pdf',{type:'application/pdf'})]);expect(f.componentInstance.error()).toBe('Choose a valid JPG, PNG or WebP photo.');f.destroy();});
 it('closes automatically at ten seconds and gives repeated warnings a fresh lifetime',async()=>{
  const f=TestBed.createComponent(PropertyPhotoPickerComponent),c=f.componentInstance;await choose(c,Array.from({length:6},photo));vi.advanceTimersByTime(9000);expect(c.error()).not.toBe('');await choose(c,Array.from({length:6},photo));vi.advanceTimersByTime(9999);expect(c.error()).not.toBe('');vi.advanceTimersByTime(1);expect(c.error()).toBe('');f.destroy();
 });
 it('allows manual dismissal and clears its warning timer when destroyed',async()=>{
  const timers=vi.spyOn(globalThis,'setTimeout'),clear=vi.spyOn(globalThis,'clearTimeout'),f=TestBed.createComponent(PropertyPhotoPickerComponent);f.detectChanges();
  const warningTimer=()=>timers.mock.results[timers.mock.calls.map(call=>call[1]).lastIndexOf(10000)].value;
  await choose(f.componentInstance,Array.from({length:6},photo));const first=warningTimer();f.detectChanges();f.nativeElement.querySelector('button[aria-label="Dismiss property photo warning"]').click();expect(f.componentInstance.error()).toBe('');expect(clear).toHaveBeenCalledWith(first);
  await choose(f.componentInstance,Array.from({length:6},photo));const second=warningTimer();f.destroy();expect(clear).toHaveBeenCalledWith(second);
 });
});
