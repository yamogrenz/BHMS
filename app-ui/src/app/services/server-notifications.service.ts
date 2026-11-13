import { credentialIdentity, sameCredentials } from './session-identity';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, computed, effect, inject, untracked } from '@angular/core';
import { timeout } from 'rxjs';
import { AuthSessionService } from './auth-session.service';
import { RecordActivityService } from './record-activity.service';
import { automaticRefresh } from './automatic-refresh';
import type { DashboardAlert } from '../components/dashboard-toolbar/dashboard-toolbar.component';

@Injectable({ providedIn: 'root' })
export class ServerNotificationsService {
  private readonly http = inject(HttpClient);
  private readonly session = inject(AuthSessionService);
  private readonly activity = inject(RecordActivityService);
  private readonly credential = computed(() => credentialIdentity(this.session.token()));
  constructor() {
    effect((onCleanup) => {
      this.credential();
      const token = untracked(() => this.session.token()),
        user = this.session.user();
      if (!token || !user || this.session.ownerOnboarding()) {
        this.activity.disconnectRemote();
        return;
      }
      let active = true,
        busy = false;
      const headers = new HttpHeaders({ Authorization: 'Bearer ' + token });
      untracked(() => this.activity.restore(user.role + ':' + user.id));
      const refresh = () => {
        if (busy) return;
        busy = true;
        this.http
          .get<DashboardAlert[]>('http://localhost:5000/api/notifications', { headers })
          .pipe(timeout(12000))
          .subscribe({
            next: (alerts) => {
              busy = false;
              if (!active || !Array.isArray(alerts)) return;
              this.activity.applyRemote(alerts, (ids) =>
                this.http
                  .post('http://localhost:5000/api/notifications/read', { ids }, { headers })
                  .subscribe({
                    error: () => {
                      /* A retrying poll restores the server's read state. */
                    },
                  }),
              );
            },
            error: () => {
              busy = false;
            },
          });
      };
      untracked(refresh);
      const stop = automaticRefresh(refresh);
      onCleanup(() => {
        active = false;
        stop();
        this.activity.disconnectRemote();
      });
    });
  }
}
