import { preparePhoto, photoSelectionError, photoPreparationError } from '../../../services/photo-preparation';
import { Component, DestroyRef, EventEmitter, Input, Output, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { finalize } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthSessionService } from '../../../services/auth-session.service';
import { backendUrl } from '../../../services/backend-origin.interceptor';
@Component({selector:'app-profile-photo-editor',templateUrl:'./profile-photo-editor.component.html',styleUrl:'./profile-photo-editor.component.css',host:{'[class.embedded]':'embedded','[class.compact]':'compact'}})
export class ProfilePhotoEditorComponent {
  private readonly http=inject(HttpClient);
  private readonly session=inject(AuthSessionService);
  private readonly destroyRef=inject(DestroyRef);
  @Input() setupToken='';
  @Input() currentPhoto='';
  @Input() name='';
  @Input() optional=false;
  @Input() embedded=false;
  @Input() compact=false;
  @Output() readonly saved=new EventEmitter<string>();
  @Output() readonly cancelled=new EventEmitter<void>();
  @Output() readonly busyChanged=new EventEmitter<boolean>();
  readonly preview=signal('');
  readonly error=signal('');
  readonly busy=signal(false);
  readonly failedCurrent=signal('');
  private readonly photoRetry=signal(0);
  private selected?:File;
  readonly reading=signal(false);
  private selectionVersion=0;
  constructor(){this.destroyRef.onDestroy(()=>{this.selectionVersion++;this.releasePreview();});}
  private savedPhotoUrl():string {
    if(!this.currentPhoto)return '';
    const url=backendUrl(this.currentPhoto.startsWith('/uploads/')?'http://localhost:5000'+this.currentPhoto:this.currentPhoto,window.location);
    if(!this.photoRetry() || !(url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/uploads/')))return url;
    const retry=new URL(url,window.location.origin);
    retry.searchParams.set('photoRetry',String(this.photoRetry()));
    return retry.href;
  }
  photo():string {
    if(this.preview())return this.preview();
    const saved=this.savedPhotoUrl();
    return this.failedCurrent()===saved ? '' : saved;
  }
  photoFailed(url:string):void {
    if(url===this.preview()) {
      this.error.set('This photo could not be previewed. Choose a different image.');
    } else if(url===this.savedPhotoUrl()) {
      this.failedCurrent.set(url);
    }
  }
  savedPhotoFailed():boolean {
    return !this.preview() && !!this.currentPhoto && this.failedCurrent()===this.savedPhotoUrl();
  }
  retryPhoto():void {
    this.photoRetry.update(value=>value+1);
    this.failedCurrent.set('');
  }
  select(event:Event):void {
    const input=event.target as HTMLInputElement,file=input.files?.[0];input.value='';
    if(!file || this.busy() || this.reading())return;
    const error=photoSelectionError(file);if(error){this.error.set(error);return;}
    const version=++this.selectionVersion;this.error.set('');
    const selected=(photo:File)=>{this.releasePreview();this.selected=photo;this.preview.set(URL.createObjectURL(photo));};
    if(file.size<=1024*1024){selected(file);return;}
    this.reading.set(true);this.busyChanged.emit(true);
    void preparePhoto(file).then(photo=>{if(version===this.selectionVersion&&!this.destroyRef.destroyed)selected(photo);})
      .catch(error=>{if(version===this.selectionVersion&&!this.destroyRef.destroyed)this.error.set(photoPreparationError(error));})
      .finally(()=>{if(version===this.selectionVersion&&!this.destroyRef.destroyed){this.reading.set(false);this.busyChanged.emit(false);}});
  }
  clear():void {if(this.busy()||this.reading())return;this.selectionVersion++;this.releasePreview();this.selected=undefined;this.error.set('');}
  private releasePreview():void {if(this.preview())URL.revokeObjectURL(this.preview());this.preview.set('');}
  save():void {
    if(this.busy()||this.reading()||!this.selected)return;
    const body=new FormData();body.append('image',this.selected);
    let headers:HttpHeaders;
    if(this.setupToken)headers=new HttpHeaders({'X-Profile-Setup-Token':this.setupToken});
    else {body.append('imageType','profile');headers=new HttpHeaders({Authorization:'Bearer '+this.session.token()});}
    this.busy.set(true);this.busyChanged.emit(true);this.error.set('');
    this.http.post<{file_url:string}>('http://localhost:5000/api/'+(this.setupToken?'auth/registration-photo':this.session.ownerOnboarding()?'auth/owner-onboarding/profile-photo':'images'),body,{headers})
      .pipe(takeUntilDestroyed(this.destroyRef),finalize(()=>{this.busy.set(false);this.busyChanged.emit(false);})).subscribe({
        next:image=>{if(!image.file_url){this.error.set('Could not save your photo. Please try again.');return;}this.saved.emit(image.file_url);},
        error:error=>this.error.set(error.error?.message||'Could not upload your photo. Please try again.'),
      });
  }
}
