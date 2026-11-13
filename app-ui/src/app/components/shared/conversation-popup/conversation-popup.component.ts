import { Component, DestroyRef, ElementRef, afterNextRender, inject, input, output, signal, viewChild } from '@angular/core';
import { MessagesComponent } from '../../messages/messages.component';
import { EditorConfirmationComponent } from '../../dashboard/shared/editor-confirmation/editor-confirmation.component';

@Component({selector:'app-conversation-popup',imports:[MessagesComponent,EditorConfirmationComponent],templateUrl:'./conversation-popup.component.html',styleUrl:'./conversation-popup.component.css'})
export class ConversationPopupComponent {
  readonly conversationId=input.required<number>();
  readonly closed=output<void>();
  readonly discard=signal(false);
  readonly dialog=viewChild<ElementRef<HTMLDialogElement>>('dialog');
  readonly thread=viewChild(MessagesComponent);
  constructor(){
    afterNextRender(()=>{this.dialog()?.nativeElement.showModal();this.thread()?.onScroll();});
    inject(DestroyRef).onDestroy(()=>this.dialog()?.nativeElement.close());
  }
  requestClose():void {
    if(this.thread()?.sending()||this.thread()?.conversationBusy()||this.thread()?.attachmentBusy())return;
    if(this.thread()?.draft.trim()||this.thread()?.hasAttachments()){this.discard.set(true);return;}
    this.finishClose();
  }
  finishClose():void {if(this.thread()?.sending()||this.thread()?.conversationBusy()||this.thread()?.attachmentBusy())return;this.dialog()?.nativeElement.close();this.closed.emit();}
}
