import { defer, from, switchMap } from 'rxjs';
import { preparePhoto } from './photo-preparation';
import { AuthSessionService } from './auth-session.service';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
export type ImageType = 'profile' | 'property' | 'room' | 'permit' | 'other';
@Injectable({ providedIn: 'root' })
export class ImageUploadService {
  private readonly http = inject(HttpClient);
  private readonly session=inject(AuthSessionService);
  upload(file: File, imageType: ImageType, propertyId?: number, roomId?: number, documentKind?: 'government_id' | 'business_document') {
    return defer(()=>from(preparePhoto(file))).pipe(switchMap(photo=>{
    const body = new FormData(); body.append('image', photo); body.append('imageType', imageType);
    if (propertyId) body.append('propertyId', String(propertyId)); if (roomId) body.append('roomId', String(roomId)); if (documentKind) body.append('documentKind', documentKind);
    return this.http.post('http://localhost:5000/api/images', body, { headers: new HttpHeaders({ Authorization: `Bearer ${this.session.token()}` }) });
    }));
  }
}
