export interface PhoneNormalizationResult {
  normalized: string | null;
  error?: string;
}

/**
 * Normalizes a phone number to international E.164 format (default +92 for Pakistan).
 * Returns { normalized: null } for empty input; returns { normalized: null, error } for invalid numbers.
 */
export function normalizePhone(
  input: string | null | undefined,
  defaultCountryDial = '92'
): PhoneNormalizationResult {
  const raw = (input ?? '').trim();
  if (!raw) {
    return { normalized: null };
  }

  // Keep leading + if present, strip formatting separators
  let cleaned = raw.replace(/[\s\-().]/g, '');
  if (cleaned.startsWith('00')) {
    cleaned = '+' + cleaned.slice(2);
  }

  if (cleaned.startsWith('+')) {
    const digits = cleaned.slice(1);
    if (!/^\d+$/.test(digits)) {
      return { normalized: null, error: 'Phone number contains invalid characters' };
    }
    if (digits.startsWith('92')) {
      // Pakistani numbers: +92 followed by 9-11 digits (e.g. +923001234567 -> 10 digits after 92)
      const national = digits.slice(2);
      if (national.length < 9 || national.length > 11) {
        return {
          normalized: null,
          error: 'Pakistani number must have 9 to 11 digits after +92',
        };
      }
      return { normalized: `+${digits}` };
    }
    if (digits.length < 8 || digits.length > 15) {
      return {
        normalized: null,
        error: 'International number must be 8 to 15 digits',
      };
    }
    return { normalized: `+${digits}` };
  }

  if (!/^\d+$/.test(cleaned)) {
    return { normalized: null, error: 'Phone number must contain digits only' };
  }

  // Local Pakistani format e.g. 03001234567 -> +923001234567
  if (cleaned.startsWith('0')) {
    const national = cleaned.slice(1);
    if (national.length < 9 || national.length > 11) {
      return {
        normalized: null,
        error: 'Enter a valid mobile/landline number (e.g. 03001234567)',
      };
    }
    return { normalized: `+${defaultCountryDial}${national}` };
  }

  // Country code without + (e.g. 923001234567)
  if (cleaned.startsWith(defaultCountryDial) && cleaned.length >= 11 && cleaned.length <= 13) {
    return { normalized: `+${cleaned}` };
  }

  // Local mobile without leading 0 (e.g. 3001234567)
  if (cleaned.startsWith('3') && cleaned.length === 10) {
    return { normalized: `+${defaultCountryDial}${cleaned}` };
  }

  return {
    normalized: null,
    error: 'Invalid phone number. Use 03XXXXXXXXX or +923XXXXXXXXX',
  };
}

export function maskPhoneForLogs(phone: string | null | undefined): string {
  if (!phone) return 'none';
  if (phone.length <= 4) return '****';
  return `${phone.slice(0, 3)}***${phone.slice(-2)}`;
}
