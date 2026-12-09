import { Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { BrandLogoComponent } from '../brand-logo/brand-logo.component';
import {
  LEGAL_DOCUMENT_REVISION_DATE,
  PRIVACY_CONTACT,
  PRIVACY_NOTICE_VERSION,
  TERMS_OF_USE_VERSION,
  PRIVACY_SECTIONS,
  TERMS_SECTIONS,
} from '../../services/legal-policy';
@Component({
  selector: 'app-legal-document',
  imports: [BrandLogoComponent],
  templateUrl: './legal-document.component.html',
  styleUrl: './legal-document.component.css',
})
export class LegalDocumentComponent {
  readonly privacy = inject(ActivatedRoute).snapshot.data['document'] !== 'terms';
  readonly title = this.privacy ? 'Privacy Notice' : 'Terms of Use';
  readonly version = this.privacy ? PRIVACY_NOTICE_VERSION : TERMS_OF_USE_VERSION;
  readonly sections = this.privacy ? PRIVACY_SECTIONS : TERMS_SECTIONS;
  readonly revisionDate = LEGAL_DOCUMENT_REVISION_DATE;
  readonly contact = PRIVACY_CONTACT;
}
