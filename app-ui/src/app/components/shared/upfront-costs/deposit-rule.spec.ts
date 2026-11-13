import {depositMonthsFor,requiredDeposit,depositRuleLabel} from './deposit-rule';
describe('Deposit month estimates',()=>{
 it.each([[0,0],[1,2000],[2,4000]])('uses %i months of rent without recording a payment',(months,amount)=>{expect(requiredDeposit({monthly_rate:2000,deposit_months:months})).toBe(amount);});
 it('calculates in centavos',()=>{expect(requiredDeposit({monthly_rate:'1234.57',deposit_months:2})).toBe(2469.14);});
 it('retains a nonstandard historical agreement and labels it honestly',()=>{const legacy={monthly_rate:1500,deposit_amount:500,deposit_months:null};expect(depositMonthsFor(legacy)).toBeNull();expect(requiredDeposit(legacy)).toBe(500);expect(depositRuleLabel(legacy)).toBe('Previous agreement');expect(depositRuleLabel({...legacy,monthly_rate:500})).toBe('Previous agreement');});
 it('recognizes old exact month amounts and respects an explicit None rule',()=>{expect(depositMonthsFor({monthly_rate:1500,deposit_amount:3000})).toBe(2);expect(requiredDeposit({monthly_rate:1500,deposit_amount:3000,deposit_months:0})).toBe(0);});
});
