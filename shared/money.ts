import type { BalanceStatus } from './types.js';

export const MAX_AMOUNT_PAISA = 99_999_999_999; // 999,999,999.99 PKR

export class MoneyValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MoneyValidationError';
  }
}

/**
 * Parses a decimal string or number into integer paisas (1 PKR = 100 paisas)
 * without floating-point arithmetic.
 */
export function parsePaisa(input: string | number): number {
  const raw = typeof input === 'number' ? input.toFixed(2) : String(input).trim();
  if (!raw) {
    throw new MoneyValidationError('Amount is required');
  }
  const cleaned = raw.replace(/,/g, '');
  const match = /^([+-])?(\d{1,12})(?:\.(\d+))?$/.exec(cleaned);
  if (!match) {
    throw new MoneyValidationError('Invalid monetary amount');
  }
  const sign = match[1] === '-' ? -1 : 1;
  const wholePart = match[2];
  const fracPart = match[3] ?? '';
  if (fracPart.length > 2) {
    throw new MoneyValidationError('Amount cannot have more than 2 decimal places');
  }
  const paddedFrac = fracPart.padEnd(2, '0');
  const paisa = sign * (Number(wholePart) * 100 + Number(paddedFrac));
  if (!Number.isSafeInteger(paisa)) {
    throw new MoneyValidationError('Amount out of range');
  }
  return paisa;
}

/**
 * Parses a positive transaction amount (> 0 and <= 999,999,999.99).
 */
export function parsePositiveTransactionPaisa(input: string | number): number {
  const paisa = parsePaisa(input);
  if (paisa <= 0) {
    throw new MoneyValidationError('Amount must be greater than 0');
  }
  if (paisa > MAX_AMOUNT_PAISA) {
    throw new MoneyValidationError('Amount cannot exceed 999,999,999.99');
  }
  return paisa;
}

/**
 * Converts integer paisas to a fixed 2-decimal string (e.g. "12000.00" or "-3000.00").
 */
export function paisaToDecimalString(paisa: number): string {
  const rounded = Math.trunc(paisa);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const frac = abs % 100;
  return `${sign}${whole}.${String(frac).padStart(2, '0')}`;
}

/**
 * Formats integer paisas (or decimal string) for human display in PKR.
 * Omits .00 when whole rupees unless alwaysShowDecimals is true.
 */
export function formatPKR(
  value: number | string,
  options: { abs?: boolean; prefix?: boolean; alwaysShowDecimals?: boolean } = {}
): string {
  const { abs = false, prefix = true, alwaysShowDecimals = false } = options;
  const paisa = typeof value === 'string' ? parsePaisa(value) : Math.trunc(value);
  const effective = abs ? Math.abs(paisa) : paisa;
  const sign = effective < 0 ? '-' : '';
  const absVal = Math.abs(effective);
  const whole = Math.floor(absVal / 100);
  const frac = absVal % 100;
  const formattedWhole = whole.toLocaleString('en-US');
  const dec =
    frac !== 0 || alwaysShowDecimals ? `.${String(frac).padStart(2, '0')}` : '';
  return `${sign}${prefix ? 'PKR ' : ''}${formattedWhole}${dec}`;
}

export function getBalanceStatus(paisa: number | string): BalanceStatus {
  const val = typeof paisa === 'string' ? parsePaisa(paisa) : paisa;
  if (val > 0) return 'receivable';
  if (val < 0) return 'payable';
  return 'settled';
}

export function formatBalancePhrase(paisa: number | string): string {
  const val = typeof paisa === 'string' ? parsePaisa(paisa) : paisa;
  if (val > 0) return `You owe ${formatPKR(val, { abs: true })}`;
  if (val < 0) return `We owe you ${formatPKR(val, { abs: true })}`;
  return 'Account settled';
}

export function getStatusLabel(status: BalanceStatus): { en: string; ur: string } {
  switch (status) {
    case 'receivable':
      return { en: 'Receivable', ur: 'لینے ہیں' };
    case 'payable':
      return { en: 'Payable', ur: 'دینے ہیں' };
    case 'settled':
      return { en: 'Settled', ur: 'حساب برابر' };
  }
}
