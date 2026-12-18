import { Component, inject, signal, OnInit, OnDestroy } from '@angular/core';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { Subscription, switchMap, map, of, catchError } from 'rxjs';
import { AuthSessionService } from '../../services/auth-session.service';
import { TeamInboxComponent, InboxProperty } from './team-inbox.component';

@Component({
  selector:'app-dashboard-team-inbox',
  imports:[TeamInboxComponent,RouterLink],
  template: `
    <header>
      <a routerLink="/dashboard" [queryParams]="{tab:'messages'}">← Personal messages</a>
      @if (properties().length>1) {
        <select aria-label="Property team" (change)="choose($event)">
          @for (item of properties(); track item.id) {
            <option [value]="item.id" [selected]="item.id===selected()?.id">{{item.name}}</option>
          }
        </select>
      } @else { <strong>{{selected()?.name || 'Property team'}}</strong> }
    </header>
    @if (selected(); as property) {
      @for (key of [property.id + '-' + thread]; track key) {
        <app-team-inbox [property]="property" [initialThread]="thread" />
      }
    } @else { <p role="status">{{notice()}}</p> }
  `,
  styles:[`
    :host { display:flex; flex:1; flex-direction:column; height:100%; min-height:0; gap:10px }
    header { margin:0; display:flex; gap:10px; align-items:center; flex-wrap:wrap; justify-content:space-between; color:#14383e }
    a,select { color:#12675e; border:1px solid #cbded9; background:white; padding:10px; border-radius:9px; text-decoration:none; font:inherit; font-size:14px; max-width:100% }
    strong { overflow-wrap:anywhere }
    select { max-width:min(100%,360px); flex:1; min-width:128px }
  `],
})
export class DashboardTeamInboxComponent implements OnInit,OnDestroy {
  private readonly route=inject(ActivatedRoute);
  private readonly session=inject(AuthSessionService);
  private readonly http=inject(HttpClient);
  readonly selected=signal<InboxProperty | undefined>(undefined);
  readonly properties=signal<InboxProperty[]>([]);
  readonly notice=signal('Loading property teams…');
  private sub?:Subscription;
  thread=0;
  ngOnInit() {
    this.sub=this.route.queryParamMap.pipe(switchMap(params =>
      this.http.get<InboxProperty[]>('http://localhost:5000/api/property-team/properties',{
        headers:new HttpHeaders({Authorization:'Bearer '+this.session.token()}),
      }).pipe(map(items=>({items,params})),catchError(()=>of(null)))
    )).subscribe(data=>{
      const items=(data?.items.filter(p=>p.relationship!=='manager' || p.permissions.includes('messages')) ?? [])
        .sort((a,b)=>Number(a.relationship==='manager')-Number(b.relationship==='manager'));
      this.properties.set(items);
      const property=items.find(p=>Number(p.id)===Number(data?.params.get('teamProperty')));
      this.thread=property ? Number(data?.params.get('teamThread')) || 0 : 0;
      this.selected.set(property ?? items[0]);
      this.notice.set(!data ? 'Unable to load property teams. Reopen Messages to try again.' :
        this.session.user()?.role==='tenant' ? 'Choose Message property on a listing to start a chat. You can also contact teams for your bookings, visits and leases.' :
        'No properties with messaging access.');
    });
  }
  choose(event:Event) {
    this.thread=0;
    this.selected.set(this.properties().find(p=>String(p.id)===(event.target as HTMLSelectElement).value));
  }
  ngOnDestroy() { this.sub?.unsubscribe(); }
}
