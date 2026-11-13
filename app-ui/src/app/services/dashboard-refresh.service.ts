import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { timeout } from 'rxjs';
@Injectable({ providedIn: 'root' })
export class DashboardRefreshService {
  private readonly http = inject(HttpClient);
  private previous: Record<string, string> = {};
  private token = '';
  private busy = false;
  poll(token: string, refresh: (keys: Set<string>) => void): void {
    if (this.busy) return;
    if (this.token !== token) {
      this.previous = {};
      this.token = token;
    }
    this.busy = true;
    this.http
      .get<Record<string, string>>('http://localhost:5000/api/dashboard/revision', {
        headers: new HttpHeaders({ Authorization: 'Bearer ' + token }),
      })
      .pipe(timeout(12000))
      .subscribe({
        next: (current) => {
          this.busy = false;
          if (
            this.token !== token ||
            !current ||
            typeof current !== 'object' ||
            Array.isArray(current)
          )
            return;
          const keys = new Set(
            Object.keys(current).filter((key) => current[key] !== this.previous[key]),
          );
          if (keys.has('profiles')) {
            for (const key of ['users','properties','bookings','visits','leases','payments','maintenance']) keys.add(key);
          }
          if (keys.has('billingDay')) {
            keys.add('rentReminders');
            keys.add('leases');
            keys.add('rooms');
          }
          this.previous = current;
          if (keys.size) refresh(keys);
        },
        error: () => {
          this.busy = false;
        },
      });
  }
}
