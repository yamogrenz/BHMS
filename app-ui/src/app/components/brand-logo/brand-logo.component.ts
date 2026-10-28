import { Component } from '@angular/core';

@Component({
  selector: 'app-brand-logo',
  template: `
    <span class="brand-logo" role="img" aria-label="KALIrent">
      <span class="brand-emblem" aria-hidden="true"><img src="/assets/branding/kalirent-logo.jpg" alt="" width="1008" height="1048" decoding="async" /></span>
      <span class="brand-wordmark" aria-hidden="true"><img src="/assets/branding/kalirent-logo.jpg" alt="" width="1008" height="1048" decoding="async" /></span>
    </span>
  `,
  styleUrl: './brand-logo.component.css',
})
export class BrandLogoComponent {}
