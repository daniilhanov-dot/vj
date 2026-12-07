import type { BusinessConfig } from './schema.ts';

// Проверка бизнес-настроек перед переводом студии из preview в live.
export function liveProblems(c: BusinessConfig): string[] {
  const problems: string[] = [];
  const digits = c.phone.replace(/\D/g, '');
  if (digits.length < 10 || /0{5,}/.test(digits)) {
    problems.push('phone: похоже на заглушку, укажите реальный номер');
  }
  if (c.address.trim().length < 5 || /образц/i.test(c.address)) {
    problems.push('address: укажите реальный адрес');
  }
  if (c.description.trim().length < 20) {
    problems.push('description: нужно описание хотя бы из 20 символов');
  }
  if (/@(example\.(com|org|net)|[^@]+\.example)$/i.test(c.owner.email)) {
    problems.push('owner.email: нужен реальный адрес владельца, не example');
  }
  return problems;
}
