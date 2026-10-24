import { CurrencyPipe, DatePipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router } from '@angular/router';
import { AuthSessionService } from '../../services/auth-session.service';
import type { User } from '../../models';
interface InvitedLease { id:number; room_number:string; boarding_house_name:string; start_date:string; end_date:string|null; monthly_rate:number; property_rules?:string; }
interface Invitation { email:string; leases:InvitedLease[]; expires_at:string; }
@Component({
  selector:'app-tenant-invitation', imports:[FormsModule,CurrencyPipe,DatePipe],
  templateUrl:'./tenant-invitation.component.html', styleUrl:'./tenant-invitation.component.css',
})
export class TenantInvitationComponent {
  private readonly http=inject(HttpClient);
  private readonly router=inject(Router);
  private readonly session=inject(AuthSessionService);
  private readonly route=inject(ActivatedRoute);
  private readonly destroyRef=inject(DestroyRef);
  private readonly token=new URLSearchParams(this.route.snapshot.fragment || '').get('invitation') || '';
  readonly invitation=signal<Invitation|null>(null);
  readonly loading=signal(true);
  readonly saving=signal(false);
  readonly error=signal('');
  fullName=''; phoneNumber=''; password=''; termsAccepted=false;
  showPassword=false;
  roomLabel(room: string): string { return /^(room|bedspace)\b/i.test(room) ? room : `Room ${room}`; }
  constructor() { this.reload(); }
  reload():void {
    this.loading.set(true); this.error.set(''); this.invitation.set(null); this.termsAccepted=false;
    if(!/^[A-Za-z0-9_-]{43}$/.test(this.token)) {this.loading.set(false);this.error.set('This invitation is invalid. Ask your property owner to resend it.');return;}
    this.http.post<Invitation>('http://localhost:5000/api/auth/tenant-invitations/preview',{token:this.token})
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:invitation=>{this.invitation.set(invitation);this.loading.set(false);},error:error=>{this.loading.set(false);this.error.set(error.error?.message || 'Could not load your invitation. Try again.');}});
  }
  submit():void {
    const invitation=this.invitation();
    if(!invitation || this.saving()) return;
    if(!this.fullName.trim() || !this.phoneNumber.trim() || this.password.length<8 || new TextEncoder().encode(this.password).length>72 || !this.termsAccepted){this.error.set('Complete your name, phone number and password, and accept the lease terms.');return;}
    this.saving.set(true);this.error.set('');
    this.http.post<{user:User;accessToken:string}>('http://localhost:5000/api/auth/tenant-invitations/claim',{
      token:this.token,fullName:this.fullName.trim(),phoneNumber:this.phoneNumber.trim(),password:this.password,termsAccepted:true,leaseIds:invitation.leases.map(lease=>Number(lease.id)),
    }).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({next:result=>{this.password='';this.saving.set(false);this.session.startSession(result.user,result.accessToken);this.router.navigate(['/dashboard'],{queryParams:{tab:'leases'},replaceUrl:true});},error:error=>{this.saving.set(false);this.error.set(error.error?.message || 'Could not claim your account. Try again.');}});
  }
}
