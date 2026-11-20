import { Component, DestroyRef, ElementRef, EventEmitter, Input, Output, inject, signal, viewChild, afterNextRender, effect } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { firstValueFrom, timeout } from 'rxjs';
import { AuthSessionService } from '../../../services/auth-session.service';
@Component({selector:'app-step-up',standalone:true,imports:[FormsModule],template:`
  <div class="verification-overlay" (keydown)="trap($event)">
    <section role="dialog" aria-modal="true" aria-labelledby="identity-title" [attr.aria-busy]="busy()">
      <header><h2 id="identity-title">Verify it’s you</h2><button type="button" aria-label="Close identity verification" (click)="cancelled.emit()" [disabled]="busy()">×</button></header>
      <p>{{ description }}</p>
      <form (ngSubmit)="submit()">
        @if (!challenge()) {
          <label for="identity-password">Current password</label><div class="password-control"><input #field id="identity-password" name="password" [type]="visible() ? 'text' : 'password'" autocomplete="current-password" [(ngModel)]="password" required [disabled]="busy()"/>
          <button type="button" (click)="visible.set(!visible())" [attr.aria-label]="visible() ? 'Hide password' : 'Show password'" [attr.aria-pressed]="visible()"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>@if(visible()){<path d="m3 3 18 18"/>}</svg></button></div>
        } @else {
          <p>{{ method() === 'email' ? 'Enter the six-digit code sent to ' + maskedEmail() + '. It expires in five minutes.' : 'Enter a current six-digit authenticator code, or an unused recovery code.' }}</p>
          <label for="identity-code">Verification code</label><input #field id="identity-code" name="code" autocomplete="one-time-code" [inputMode]="method() === 'email' ? 'numeric' : 'text'" [maxLength]="method() === 'email' ? 6 : 16" [(ngModel)]="code" [disabled]="busy()" required/>
        }
        @if(error()){<p class="verification-error" role="alert">{{ error() }}</p>}
        <footer><button type="button" (click)="cancelled.emit()" [disabled]="busy()">Cancel</button><button class="primary" [class.destructive]="destructive" [disabled]="busy() || (challenge() ? !validCode() : !password)">{{busy() ? 'Verifying…' : challenge() ? confirmLabel : 'Continue'}}</button></footer>
        @if(challenge()){<button class="restart" type="button" (click)="restart()" [disabled]="busy()">Start verification again</button>}
      </form>
    </section>
  </div>`,styleUrl:'./step-up.component.css'})
export class StepUpComponent {
  @Input({required:true}) action='';
  @Input() description='Confirm your identity before changing account security.';
  @Input() confirmLabel='Verify & continue';
  @Input() destructive=false;
  @Output() verified=new EventEmitter<string>();
  @Output() cancelled=new EventEmitter<void>();
  private readonly http=inject(HttpClient);
  private readonly session=inject(AuthSessionService);
  private readonly destroy=inject(DestroyRef);
  private readonly element=inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly field=viewChild<ElementRef<HTMLInputElement>>('field');
  readonly busy=signal(false);readonly visible=signal(false);readonly challenge=signal('');readonly method=signal('');readonly maskedEmail=signal('');readonly error=signal('');
  password='';code='';private alive=true;private readonly previous=document.activeElement as HTMLElement|null;
  constructor(){afterNextRender(()=>this.field()?.nativeElement.focus());effect(()=>this.field()?.nativeElement.focus());this.destroy.onDestroy(()=>{this.alive=false;this.password='';this.code='';this.previous?.focus({preventScroll:true});});}
  validCode(){return /^\d{6}$/.test(this.code) || (this.method()==='authenticator' && /^[a-fA-F0-9]{16}$/.test(this.code));}
  restart(){this.challenge.set('');this.password='';this.code='';this.visible.set(false);this.error.set('');}
  trap(event:KeyboardEvent){if(event.key!=='Tab')return;const nodes=Array.from(this.element.nativeElement.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)'));const first=nodes[0],last=nodes[nodes.length-1];if(event.shiftKey&&document.activeElement===first){event.preventDefault();last?.focus();}else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first?.focus();}}
  async submit(){if(this.busy() || (this.challenge() ? !this.validCode() : !this.password))return;this.busy.set(true);this.error.set('');
    const verifying=!!this.challenge();try{
      const result=await firstValueFrom(this.http.post<any>('http://localhost:5000/api/auth/step-up/'+(verifying?'verify':'request'),verifying ? {challenge:this.challenge(),code:this.code}:{action:this.action,currentPassword:this.password},{headers:{Authorization:'Bearer '+this.session.token()}}).pipe(timeout(15000)));
      if(!this.alive)return;this.password='';this.code='';this.visible.set(false);
      if(verifying)this.verified.emit(result.grant);else{this.challenge.set(result.challenge);this.method.set(result.method);this.maskedEmail.set(result.maskedEmail || '');}
    }catch(error:any){if(this.alive)this.error.set(error?.error?.message || 'Verification is temporarily unavailable. Please try again.');this.code='';}finally{if(this.alive)this.busy.set(false);}
  }
}
