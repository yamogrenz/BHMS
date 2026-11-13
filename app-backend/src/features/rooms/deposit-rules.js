const { cents } = require('../payments/payment-fields');
const validDepositMonths = value => [0,1,2,'0','1','2'].includes(value);
function depositAmount(rate, months) {
  const amount = cents(rate) * Number(months);
  return validDepositMonths(months) && Number.isSafeInteger(amount) && amount <= 999999999999 ? amount / 100 : NaN;
}
module.exports = { validDepositMonths, depositAmount };
