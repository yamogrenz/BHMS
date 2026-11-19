import {Component,DestroyRef,ElementRef,afterNextRender,inject,input,output,viewChild} from '@angular/core';
@Component({
 selector:'app-booking-error-dialog',
 templateUrl:'./booking-error-dialog.component.html',
 styleUrl:'./booking-error-dialog.component.css',
})
export class BookingErrorDialogComponent {
 readonly message=input.required<string>();readonly dismissed=output<void>();
 private readonly dialog=viewChild<ElementRef<HTMLDialogElement>>('dialog');
 private readonly opener=document.activeElement instanceof HTMLElement?document.activeElement:null;
 constructor(){
  afterNextRender(()=>{const dialog=this.dialog()?.nativeElement;dialog?.showModal();dialog?.querySelector<HTMLButtonElement>('.booking-error-return')?.focus({preventScroll:true});});
  document.addEventListener('keydown',this.key,true);
  inject(DestroyRef).onDestroy(()=>{document.removeEventListener('keydown',this.key,true);this.dialog()?.nativeElement.close?.();if(this.opener?.isConnected)this.opener.focus({preventScroll:true});});
 }
 private readonly key=(event:KeyboardEvent)=>{
  const dialog=this.dialog()?.nativeElement;if(!dialog?.open)return;
  event.stopImmediatePropagation();
  if(event.key==='Escape'){event.preventDefault();this.dismissed.emit();}
  if(event.key!=='Tab')return;
  const controls=[...dialog.querySelectorAll<HTMLButtonElement>('button')],first=controls[0],last=controls.at(-1);
  if(!controls.includes(document.activeElement as HTMLButtonElement)){event.preventDefault();(event.shiftKey?last:first)?.focus();}
  else if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}
  else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}
 };
}
