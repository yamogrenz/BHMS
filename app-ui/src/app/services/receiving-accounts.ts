export type ReceivingMethod = 'gcash' | 'bank_transfer' | 'cash';
export interface ReceivingDetails {
 gcash_account_name?:string|null;gcash_number?:string|null;bank_name?:string|null;bank_account_name?:string|null;bank_account_number?:string|null;cash_enabled?:boolean;preferred_payment_method?:string|null;
}
export function receivingMethods(account:ReceivingDetails|null|undefined):ReceivingMethod[]{
 if(!account)return [];
 const methods:ReceivingMethod[]=[];
 if(account.gcash_account_name&&account.gcash_number)methods.push('gcash');
 if(account.bank_name&&account.bank_account_name&&account.bank_account_number)methods.push('bank_transfer');
 if(account.cash_enabled!==false)methods.push('cash');
 return methods;
}
export function preferredReceivingMethod(account:ReceivingDetails|null|undefined):ReceivingMethod{
 const methods=receivingMethods(account);return methods.includes(account?.preferred_payment_method as ReceivingMethod)?account!.preferred_payment_method as ReceivingMethod:methods[0]||'cash';
}
export function reservationReceivingAccount(record:{reservation_receiving_accounts?:ReceivingDetails|null;reservation_account_name?:string;reservation_account_number?:string}|null):ReceivingDetails{
 return record?.reservation_receiving_accounts||{gcash_account_name:record?.reservation_account_name,gcash_number:record?.reservation_account_number,cash_enabled:true};
}
export function receivingMethodLabel(method:string):string{return method==='gcash'?'GCash':method==='bank_transfer'?'Bank transfer':'Cash with receipt';}
