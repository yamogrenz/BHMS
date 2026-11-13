// Permit metadata is private and retained with the supporting document for admin review.
function permitDetails(value) {
  const bad = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!value || typeof value !== 'object' || Array.isArray(value))
    bad("Complete the Mayor's Permit information.");
  const text = (key, label, max) => {
    if (typeof value[key] !== 'string' || !value[key].trim() || value[key].trim().length > max)
      bad(`Enter ${label} (up to ${max} characters).`);
    return value[key].trim();
  };
  const date = (key, label) => {
    const v = value[key];
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
        !Number.isFinite(Date.parse(v)) || new Date(v).toISOString().slice(0, 10) !== v)
      bad(`Enter a valid ${label}.`);
    return v;
  };
  const issuedDate = date('issuedDate', 'date issued');
  if(value.expiryDate){const suppliedExpiry=date('expiryDate','permit expiry date');if(suppliedExpiry<issuedDate)bad('Permit expiry must be on or after the date issued.');}
  const year = Number(value.permitYear);
  if (!/^\d{4}$/.test(String(value.permitYear)) || !Number.isInteger(year) || year < 1900 || year > 2100)
    bad('Enter a valid four-digit permit year.');
  const expiryDate=String(year)+'-12-31';
  if(expiryDate<issuedDate)bad('The issue date must fall on or before December 31 of the permit year.');
  return {
    issuedDate, expiryDate,
    permitNumber: text('permitNumber', "the Mayor's Permit number", 100),
    plateNumber: text('plateNumber', 'the plate number', 50),
    permitYear: year,
    classification: text('classification', 'the classification printed on the permit', 100),
  };
}
module.exports = { permitDetails };
