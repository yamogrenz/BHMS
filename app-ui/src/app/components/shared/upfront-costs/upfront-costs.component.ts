import {CurrencyPipe} from '@angular/common';
import {Component,input} from '@angular/core';
import {DepositRecord,depositRuleLabel,requiredDeposit} from './deposit-rule';
@Component({selector:'app-upfront-costs',imports:[CurrencyPipe],template:
  '<section class="upfront-costs" [class.compact]="compact()" aria-label="Estimated upfront costs"><div><span>Required deposit</span><strong>{{label(record())}}@if(amount(record())>0){<small>{{amount(record())|currency:"PHP":"symbol-narrow":"1.2-2"}}</small>}</strong></div><div><span>Estimated upfront</span><strong>{{total()|currency:"PHP":"symbol-narrow":"1.2-2"}}</strong></div>@if(record().reservation_fee_cents){<p>Reservation: {{(record().reservation_fee_cents||0)/100|currency:"PHP":"symbol-narrow"}} / spot · Credits first rent</p>}@if(!compact()){<p>Monthly rent + required deposit. Estimate only; no payment is collected here.</p>}</section>',
  styleUrl:'./upfront-costs.component.css'})
export class UpfrontCostsComponent {
  readonly record=input.required<DepositRecord>(); readonly compact=input(false);
  readonly label=depositRuleLabel;readonly amount=requiredDeposit;
  total():number{return Math.round((Number(this.record().monthly_rate || 0)+requiredDeposit(this.record()))*100)/100;}
}
