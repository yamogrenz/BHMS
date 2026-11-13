import { Directive, ElementRef, afterEveryRender, inject } from '@angular/core';
@Directive({selector:'textarea[compactComposer]'})
export class CompactComposerDirective {
  private readonly element=inject(ElementRef<HTMLTextAreaElement>);
  private previous:string|undefined;
  constructor(){afterEveryRender(()=>{const textarea=this.element.nativeElement;if(textarea.value===this.previous)return;this.previous=textarea.value;textarea.style.height='auto';textarea.style.height=Math.min(120,Math.max(44,textarea.scrollHeight))+'px';});}
}
