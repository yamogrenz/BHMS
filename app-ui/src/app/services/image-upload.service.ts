import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
export type ImageType = 'profile' | 'property' | 'room' | 'permit' | 'other';
@Injectable({ providedIn: 'root' })
export class ImageUploadService {
  private readonly http = inject(HttpClient);
  upload(file: File, imageType: ImageType, propertyId?: number, roomId?: number, documentKind?: 'government_id' | 'business_document') {
    const body = new FormData(); body.append('image', file); body.append('imageType', imageType);
    if (propertyId) body.append('propertyId', String(propertyId)); if (roomId) body.append('roomId', String(roomId)); if (documentKind) body.append('documentKind', documentKind);
    return this.http.post('http://localhost:5000/api/images', body, { headers: new HttpHeaders({ Authorization: `Bearer ${localStorage.getItem('bhms_token') ?? ''}` }) });
  }
}
