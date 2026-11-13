import { Component, DestroyRef, ElementRef, Injector, Input, afterNextRender, inject, signal, viewChild } from '@angular/core';
import { backendUrl } from '../../../services/backend-origin.interceptor';
@Component({selector:'app-profile-avatar',templateUrl:'./profile-avatar.component.html',styleUrl:'./profile-avatar.component.css',host:{'[style.--avatar-size.px]':'size'}})
export class ProfileAvatarComponent {
  @Input() name:string|null|undefined='';
  @Input() photo:string|null|undefined='';
  @Input() size=36;
  readonly expanded=signal(false);
  readonly failed=signal('');
  private readonly dialog=viewChild<ElementRef<HTMLDialogElement>>('viewer');
  private readonly injector=inject(Injector);
  private opener?:HTMLElement;
  constructor(){inject(DestroyRef).onDestroy(()=>document.removeEventListener('keydown',this.viewerKey,true));}
  initials():string{return (this.name||'?').trim().split(/\s+/).slice(0,2).map(value=>value[0]).join('').toUpperCase()||'?';}
  url():string {
    const value=this.photo?.trim();if(!value||this.failed()===value)return '';
    if(/^\/uploads\//.test(value))return backendUrl('http://localhost:5000'+value,window.location);
    if(/^(https?:\/\/|data:image\/)/i.test(value))return backendUrl(value,window.location);
    return '';
  }
  open(event:Event):void {
    event.stopPropagation();if(!this.url())return;
    this.opener=event.currentTarget as HTMLElement;this.expanded.set(true);
    document.addEventListener('keydown',this.viewerKey,true);
    afterNextRender(()=>{const dialog=this.dialog()?.nativeElement;if(dialog&&!dialog.open){dialog.showModal();dialog.querySelector<HTMLButtonElement>('button')?.focus();}},{injector:this.injector});
  }
  close(event?:Event):void {
    event?.preventDefault();event?.stopPropagation();this.dialog()?.nativeElement.close();this.expanded.set(false);
    document.removeEventListener('keydown',this.viewerKey,true);if(this.opener?.isConnected)this.opener.focus();
  }
  backdrop(event:MouseEvent):void {
    event.stopPropagation();const dialog=this.dialog()?.nativeElement;if(event.target!==dialog||!dialog)return;
    const box=dialog.getBoundingClientRect();if(event.clientX<box.left||event.clientX>box.right||event.clientY<box.top||event.clientY>box.bottom)this.close(event);
  }
  stopActivation(event:KeyboardEvent):void{if(event.key==='Enter'||event.key===' ')event.stopPropagation();}
  private readonly viewerKey=(event:KeyboardEvent)=>{if(!this.expanded())return;event.stopImmediatePropagation();if(event.key==='Escape')this.close(event);};
}
