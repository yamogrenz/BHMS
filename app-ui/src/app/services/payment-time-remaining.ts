export function paymentTimeRemaining(deadline: string | null | undefined, now = Date.now()): string {
  if (!deadline) return '';
  const end = Date.parse(deadline);
  if (!Number.isFinite(end)) return '';
  const minutes = Math.ceil((end - now) / 60000);
  if (minutes <= 0) return 'Payment deadline reached';
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  return (hours ? hours + 'h' + (rest ? ' ' + rest + 'm' : '') : minutes + 'm') + ' remaining';
}
