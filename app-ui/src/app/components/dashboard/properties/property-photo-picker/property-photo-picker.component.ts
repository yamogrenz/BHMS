import { transientMessage } from '../../../../services/transient-message';
import { photoDataUrl, photoSelectionError, photoPreparationError } from '../../../../services/photo-preparation';
import { Component, DestroyRef, inject, input, output, signal, viewChild } from '@angular/core';
import { RoomPhotosComponent } from '../../shared/room-photos/room-photos.component';
@Component({selector:'app-property-photo-picker',imports:[RoomPhotosComponent],templateUrl:'./property-photo-picker.component.html',styleUrl:'./property-photo-picker.component.css'})
export class PropertyPhotoPickerComponent {
  readonly photos=input<string[]>([]);
  readonly disabled=input(false);
  readonly photosChange=output<string[]>();
  readonly readingChange=output<boolean>();
  readonly reading=signal(false);
  readonly error=transientMessage();
  readonly viewer=viewChild<RoomPhotosComponent>('viewer');
  private readonly destroy=inject(DestroyRef);
  async choose(event:Event):Promise<void>{
    const input=event.target as HTMLInputElement, files=Array.from(input.files??[]);input.value='';
    if(!files.length||this.disabled()||this.reading())return;
    this.error.set('');
    if(this.photos().length+files.length>5){
      this.error.set('Choose up to 5 photos for this property.');return;
    }
    const selectionError=files.map(photoSelectionError).find(Boolean);
    if(selectionError){this.error.set(selectionError);return;}
    this.reading.set(true);this.readingChange.emit(true);
    try{
      const photos=await Promise.all(files.map(file => photoDataUrl(file, 5 * 1024 * 1024))); 
      if(!this.destroy.destroyed)this.photosChange.emit([...this.photos(),...photos]);
    }catch(error) {if(!this.destroy.destroyed)this.error.set(photoPreparationError(error));}
    finally{if(!this.destroy.destroyed){this.reading.set(false);this.readingChange.emit(false);}}
  }
  remove(index:number):void{if(!this.disabled()&&!this.reading())this.photosChange.emit(this.photos().filter((_,i)=>i!==index));}
  cover(index:number):void{if(!this.disabled()&&!this.reading())this.photosChange.emit([this.photos()[index],...this.photos().filter((_,i)=>i!==index)]);}
  enlarge(index:number,event:Event):void{this.viewer()?.openAt(index,event,event.currentTarget as HTMLElement);}
}
