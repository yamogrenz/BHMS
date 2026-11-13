import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { AuthSessionService } from './auth-session.service';
export interface MessageVideo {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  duration: number;
}
export interface VideoUploadEvent {
  progress: number;
  video?: MessageVideo;
}
@Injectable({ providedIn: 'root' })
export class MessageMediaService {
  private readonly session = inject(AuthSessionService);
  private readonly http = inject(HttpClient);
  private readonly api = 'http://localhost:5000/api/message-media';
  upload(file: File, scope: 'chat' | 'support'): Observable<VideoUploadEvent> {
    return new Observable((observer) => {
      const xhr = new XMLHttpRequest(),
        form = new FormData();
      form.append('video', file);
      xhr.open('POST', this.api + '/' + scope);
      xhr.setRequestHeader('Authorization', 'Bearer ' + this.session.token());
      xhr.timeout = 120000;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable)
          observer.next({ progress: Math.min(100, Math.round((e.loaded / e.total) * 100)) });
      };
      xhr.onload = () => {
        let body: any;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = {};
        }
        if (xhr.status >= 200 && xhr.status < 300 && body.id) {
          observer.next({ progress: 100, video: body });
          observer.complete();
        } else observer.error(new Error(body.message || 'Video upload failed. Please try again.'));
      };
      xhr.onerror = () =>
        observer.error(new Error('Video upload failed. Check your connection and try again.'));
      xhr.ontimeout = () => observer.error(new Error('Video upload timed out. Please try again.'));
      xhr.send(form);
      return () => {
        xhr.onload = xhr.onerror = xhr.ontimeout = null;
        xhr.upload.onprogress = null;
        if (xhr.readyState !== 4) xhr.abort();
      };
    });
  }
  remove(id: string) {
    return this.http.delete(this.api + '/' + id, {
      headers: { Authorization: 'Bearer ' + this.session.token() },
    });
  }
  load(id: string) {
    return this.http.get(this.api + '/' + id, {
      headers: { Authorization: 'Bearer ' + this.session.token() },
      responseType: 'blob',
    });
  }
}
