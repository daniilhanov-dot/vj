export function formatPrice(cents: number, currency = 'RUB', locale = 'ru-RU'): string {
  const whole = cents % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: whole ? 0 : 2,
    maximumFractionDigits: whole ? 0 : 2,
  }).format(cents / 100);
}

export function formatDuration(minutes: number): string {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const mins = minutes % 60;
  return [days && `${days} дн`, hours && `${hours} ч`, mins && `${mins} мин`].filter(Boolean).join(' ') || '0 мин';
}
