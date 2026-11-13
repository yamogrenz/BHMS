import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { EMPTY, Observable, expand, map, reduce } from 'rxjs';
import type { User } from '../models';
interface Page {
  records: User[];
  total: number;
  page: number;
  pageSize: number;
}
@Injectable({ providedIn: 'root' })
export class UserDirectoryService {
  private readonly http = inject(HttpClient);
  load(url: string, headers: HttpHeaders): Observable<User[]> {
    const page = (number: number) =>
      this.http.get<Page | User[]>(url, { headers, params: { page: number, pageSize: 100 } });
    return page(1).pipe(
      expand((value) =>
        !Array.isArray(value) && value.page * value.pageSize < value.total
          ? page(value.page + 1)
          : EMPTY,
      ),
      map((value) => (Array.isArray(value) ? value : value.records)),
      reduce((all, records) => [...all, ...records], [] as User[]),
    );
  }
}
