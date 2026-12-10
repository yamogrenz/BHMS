import {Router} from '@angular/router';
import {CommonModule} from '@angular/common';
import {Component, DestroyRef, ElementRef, HostListener, Injector, ViewChild, afterNextRender, computed, inject, input, output, signal} from '@angular/core';
import {Property} from '../property';

export type OwnerPropertyDestination = {property:Property;event?:Event};
@Component({
  selector:'app-owner-property-card',
  imports:[CommonModule],
  templateUrl:'./owner-property-card.component.html',
  styleUrl:'./owner-property-card.component.css',
})
export class OwnerPropertyCardComponent {
  private readonly router=inject(Router);
  readonly property=input.required<Property>();
  readonly view=input<'grid'|'list'>('list');
  readonly photo=input<string|null>(null);
  readonly roomCount=input(0);
  readonly opened=output<OwnerPropertyDestination>();
  readonly editRequested=output<Property>();
  readonly deleteRequested=output<Property>();
  readonly roomsRequested=output<Property>();
  readonly availabilityRequested=output<Property>();
  readonly menuOpen=signal(false);
  readonly failedPhoto=signal<string|null>(null);
  @ViewChild('actions',{static:true}) private actions!:ElementRef<HTMLDialogElement>;
  private trigger?:HTMLElement;
  private readonly injector=inject(Injector);
  readonly location=computed(()=>[this.property().address_line,this.property().barangay,this.property().municipality,this.property().province].filter(Boolean).join(', '));
  readonly primary=computed(()=>{
    const p=this.property();
    if(p.status==='rejected')return {kind:'status',label:'Review feedback',tone:'neutral'};
    if(p.owner_deactivated)return {kind:'reactivate',label:'Reactivate property',tone:'primary'};
    return p.status==='approved'?{kind:'rooms',label:'Manage rooms',tone:'primary'}:{kind:'status',label:'View status',tone:'neutral'};
  });
  readonly approvalLabel=computed(()=>({approved:'Property approved',pending:'Awaiting approval',rejected:'Property rejected',suspended:'Property suspended'} as Record<string,string>)[this.property().status]||this.property().status);
  constructor(){
    const scroll=(event:Event)=>{if(this.actions?.nativeElement.open&&event.target instanceof Node&&!this.actions.nativeElement.contains(event.target))this.closeMenu();};
    document.addEventListener('scroll',scroll,true);
    inject(DestroyRef).onDestroy(()=>{document.removeEventListener('scroll',scroll,true);if(this.actions?.nativeElement.open)this.actions.nativeElement.close();});
  }
  openDetails(event:Event):void{event.stopPropagation();this.opened.emit({property:this.property(),event});}
  onCardKey(event:KeyboardEvent):void{if(event.currentTarget===event.target&&['Enter',' '].includes(event.key)){event.preventDefault();this.openDetails(event);}}
  activate(event:Event):void{event.stopPropagation();if(this.primary().kind==='reactivate'){this.availabilityRequested.emit(this.property());return;}if(this.primary().kind==='rooms')this.roomsRequested.emit(this.property());else this.openDetails(event);}
  openMenu(event:Event):void{
    event.stopPropagation();if(!(event.currentTarget instanceof HTMLElement))return;
    if(this.actions.nativeElement.open){this.closeMenu();return;}
    this.trigger=event.currentTarget;this.trigger.focus({preventScroll:true});this.actions.nativeElement.showModal();this.menuOpen.set(true);this.positionMenu();
    afterNextRender(()=>{if(this.actions.nativeElement.open){this.positionMenu();this.actions.nativeElement.querySelector<HTMLButtonElement>('button')?.focus({preventScroll:true});}},{injector:this.injector});
  }
  private positionMenu():void{
    const dialog=this.actions.nativeElement,r=this.trigger!.getBoundingClientRect(),box=dialog.getBoundingClientRect();
    dialog.style.left=Math.max(8,Math.min(r.right-box.width,window.innerWidth-box.width-8))+'px';
    dialog.style.top=Math.max(8,Math.min(r.bottom+box.height+6<=window.innerHeight-8?r.bottom+6:r.top-box.height-6,window.innerHeight-box.height-8))+'px';
  }
  closeMenu():void{if(this.actions.nativeElement.open)this.actions.nativeElement.close();this.menuOpen.set(false);if(this.trigger?.isConnected)this.trigger.focus({preventScroll:true});}
  choose(action:'details'|'edit'|'rooms'|'delete'|'availability'|'team',event:Event):void{
    event.stopPropagation();this.closeMenu();
    if(action==='team'){void this.router.navigate(['/property-team'],{queryParams:{property:this.property().id}});return;}
    if(action==='availability'){this.availabilityRequested.emit(this.property());return;}if(action==='edit')this.editRequested.emit(this.property());else if(action==='rooms')this.roomsRequested.emit(this.property());else if(action==='delete')this.deleteRequested.emit(this.property());else this.opened.emit({property:this.property()});
  }
  backdrop(event:MouseEvent):void{event.stopPropagation();const d=this.actions.nativeElement,r=d.getBoundingClientRect();if(event.target===d&&(event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom))this.closeMenu();}
  onMenuKey(event:KeyboardEvent):void{
    event.stopPropagation();if(event.key==='Escape'||event.key==='Tab'){event.preventDefault();this.closeMenu();return;}
    if(!['ArrowUp','ArrowDown','Home','End'].includes(event.key))return;event.preventDefault();
    const buttons=[...this.actions.nativeElement.querySelectorAll<HTMLButtonElement>('button')],index=buttons.indexOf(document.activeElement as HTMLButtonElement);
    buttons[event.key==='Home'?0:event.key==='End'?buttons.length-1:(index+(event.key==='ArrowUp'?-1:1)+buttons.length)%buttons.length]?.focus();
  }
  @HostListener('window:resize') onResize():void{if(this.menuOpen())this.closeMenu();}
}
