import { Injectable, DestroyRef, inject, signal } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { timeout } from 'rxjs';
import { sameCredentials } from '../../services/session-identity';
import { transientMessage } from '../../services/transient-message';

@Injectable()
export class SavedRoomsService {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly api = 'http://localhost:5000/api/rooms';
  private token = '';
  private version = 0;
  private revision = 0;
  private refreshing = false;
  readonly ids = signal(new Set<number>());
  readonly busy = signal(new Set<number>());
  readonly ready = signal(false);
  readonly error = signal('');
  readonly feedback = transientMessage();
  connect(token: string): void {
    if(token === this.token) return;
    if(sameCredentials(token,this.token)){this.token=token;return;}
    this.token=token;this.version++;this.revision++;this.refreshing=false;
    this.ids.set(new Set());this.busy.set(new Set());this.ready.set(false);this.error.set('');this.feedback.set('');
    this.refresh();
  }
  refresh(): void {
    if(!this.token || this.refreshing || this.busy().size) return;
    const version=this.version,revision=this.revision;this.refreshing=true;
    this.http.get<{roomIds:number[]}>(this.api+'/saved',{headers:this.headers()})
      .pipe(timeout(15000),takeUntilDestroyed(this.destroyRef)).subscribe({
      next:result=>{
        if(version!==this.version)return;
        this.refreshing=false;
        if(revision!==this.revision || this.busy().size)return;
        if(!Array.isArray(result.roomIds)){this.error.set('Could not load saved rooms. Retrying automatically.');return;}
        this.ids.set(new Set(result.roomIds.map(Number).filter(id=>Number.isSafeInteger(id)&&id>0)));
        this.ready.set(true);this.error.set('');
      },
      error:()=>{if(version===this.version){this.refreshing=false;if(revision===this.revision)this.error.set('Could not load saved rooms. Retrying automatically.');}},
    });
  }
  toggle(value: number): void {
    const id=Number(value);
    if(!this.ready() || this.busy().has(id) || !Number.isSafeInteger(id) || id<=0)return;
    const version=this.version,saving=!this.ids().has(id);this.revision++;
    this.busy.update(ids=>new Set([...ids,id]));
    const options={headers:this.headers()},url=this.api+'/'+id+'/saved';
    const request=saving?this.http.put<{roomId:number;saved:boolean}>(url,{},options):this.http.delete<{roomId:number;saved:boolean}>(url,options);
    request.pipe(timeout(15000),takeUntilDestroyed(this.destroyRef)).subscribe({
      next:result=>{
        if(version!==this.version)return;
        this.finish(id);
        if(Number(result.roomId)!==id || result.saved!==saving){this.feedback.set('Could not confirm this change. Please try again.');this.refresh();return;}
        this.ids.update(ids=>{const next=new Set(ids);saving?next.add(id):next.delete(id);return next;});
        this.feedback.set(saving?'Room saved. Find it in Saved rooms on your dashboard.':'Room removed from Saved rooms.');
      },
      error:()=>{if(version===this.version){this.finish(id);this.feedback.set('Could not update saved rooms. Please try again.');}},
    });
  }
  private finish(id:number):void{this.busy.update(ids=>{const next=new Set(ids);next.delete(id);return next;});}
  private headers():HttpHeaders{return new HttpHeaders({Authorization:'Bearer '+this.token});}
}
