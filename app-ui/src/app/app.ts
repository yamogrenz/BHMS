import { ProtectedImagesDirective } from './services/protected-images.directive';
import { Component } from '@angular/core';
import { LegalDocumentPopupComponent } from './components/legal/legal-document-popup.component';
import { SignOutProgressComponent } from './components/sign-out-progress/sign-out-progress.component';
import { SessionWarningComponent } from './components/session-warning/session-warning.component';
import { RouterOutlet } from '@angular/router';
import { MobileSelectComponent } from './components/shared/mobile-select/mobile-select.component';

@Component({
  selector: 'app-root',
  hostDirectives: [ProtectedImagesDirective],
  imports: [LegalDocumentPopupComponent, RouterOutlet, MobileSelectComponent, SessionWarningComponent, SignOutProgressComponent],
  templateUrl: './app.html',
  styleUrl: './app-root.css',
  styles: [
    `
      .home-link {
        align-self: flex-start;
        border: 0;
        background: none;
        color: #176b65;
        font-weight: 800;
        font-size: 0.78rem;
        padding: 0;
        margin-bottom: 1.5rem;
        cursor: pointer;
      }
      .home-link:hover {
        text-decoration: underline;
      }
    `,
  ],
})
export class App {}
