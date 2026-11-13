import { Component, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import type { Property } from './property';
@Component({
  selector: 'app-permit-details',
  imports: [DatePipe],
  template: `@if (details(); as p) {
    <section aria-label="Mayor’s Permit details">
      <h3>Mayor’s Permit</h3>
      <dl>
        <div>
          <dt>Date issued</dt>
          <dd>{{ (p.issuedDate + 'T00:00:00Z') | date: 'mediumDate' : 'UTC' }}</dd>
        </div>
        <div>
          <dt>Permit expiry</dt>
          <dd>{{ (p.expiryDate + 'T00:00:00Z') | date: 'mediumDate' : 'UTC' }}</dd>
        </div>
        <div>
          <dt>Permit number</dt>
          <dd>{{ p.permitNumber }}</dd>
        </div>
        <div>
          <dt>Plate number</dt>
          <dd>{{ p.plateNumber }}</dd>
        </div>
        <div>
          <dt>Permit year</dt>
          <dd>{{ p.permitYear }}</dd>
        </div>
        <div>
          <dt>Classification</dt>
          <dd>{{ p.classification }}</dd>
        </div>
      </dl>
    </section>
  }`,
  styles: [
    `
      :host {
        display: block;
      }
      section {
        padding: 14px;
        border: 1px solid #dae6df;
        border-radius: 10px;
        background: #f7faf8;
        margin: 12px 0;
        color: #26473e;
      }
      h3 {
        font-size: 14px;
        margin: 0 0 10px;
      }
      dl {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
        margin: 0;
      }
      dt {
        font-size: 11px;
        color: #6a8177;
        margin: 0 0 4px;
      }
      dd {
        margin: 0;
        font-size: 13px;
        overflow-wrap: anywhere;
      }
      @media (max-width: 380px) {
        dl {
          grid-template-columns: 1fr;
        }
      }
    `,
  ],
})
export class PermitDetailsComponent {
  readonly details = input<Property['permit_details']>();
}
