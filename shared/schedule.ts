import type { IntervalUnit } from './types.js';

export interface ZonedDateParts {
  year: number;
  month: number; // 1-12
  day: number;   // 1-31
  hour: number;  // 0-23
  minute: number;// 0-59
  second: number;// 0-59
}

export function getZonedParts(date: Date, timeZone = 'Asia/Karachi'): ZonedDateParts {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = fmt.formatToParts(date);
  const get = (type: string): number => {
    const found = parts.find((p) => p.type === type)?.value ?? '0';
    return Number(found);
  };
  let hour = get('hour');
  if (hour === 24) hour = 0;
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
    minute: get('minute'),
    second: get('second'),
  };
}

/**
 * Converts wall-clock date/time in a given IANA timezone to a UTC Date.
 * Uses iterative offset resolution so DST/zone offsets are exact.
 */
export function zonedPartsToUtcDate(
  parts: ZonedDateParts,
  timeZone = 'Asia/Karachi'
): Date {
  const approxUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  // First estimate
  let candidate = new Date(approxUtc);
  for (let i = 0; i < 3; i++) {
    const actual = getZonedParts(candidate, timeZone);
    const actualMs = Date.UTC(
      actual.year,
      actual.month - 1,
      actual.day,
      actual.hour,
      actual.minute,
      actual.second
    );
    const diff = approxUtc - actualMs;
    if (diff === 0) break;
    candidate = new Date(candidate.getTime() + diff);
  }
  return candidate;
}

export function getTodayInTimezone(timeZone = 'Asia/Karachi', now = new Date()): string {
  const p = getZonedParts(now, timeZone);
  return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

export function formatDateTimeInTimezone(
  isoUtc: string,
  timeZone = 'Asia/Karachi'
): string {
  const date = new Date(isoUtc);
  if (Number.isNaN(date.getTime())) return isoUtc;
  return new Intl.DateTimeFormat('en-PK', {
    timeZone,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function parseTimeHHMM(hhmm: string): { hour: number; minute: number } {
  const m = /^(\d{2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return { hour: 9, minute: 0 };
  return { hour: Math.min(23, Number(m[1])), minute: Math.min(59, Number(m[2])) };
}

export function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

export function addDaysToZoned(parts: ZonedDateParts, days: number): ZonedDateParts {
  const d = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + days));
  return {
    ...parts,
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
  };
}

/**
 * Clamps a UTC Date to fall within [sendStart, sendEnd) in the owner's timezone.
 * If before sendStart, moves to sendStart of that day.
 * If at or after sendEnd, moves to sendStart of the next day (SRS-068).
 */
export function clampToSendHours(
  utcDate: Date,
  sendStart = '09:00',
  sendEnd = '21:00',
  timeZone = 'Asia/Karachi'
): Date {
  const start = parseTimeHHMM(sendStart);
  const end = parseTimeHHMM(sendEnd);
  const startMins = start.hour * 60 + start.minute;
  const endMins = end.hour * 60 + end.minute;

  // Guard against inverted or degenerate send window
  if (endMins <= startMins) {
    return utcDate;
  }

  const p = getZonedParts(utcDate, timeZone);
  const curMins = p.hour * 60 + p.minute;

  if (curMins < startMins) {
    return zonedPartsToUtcDate(
      { ...p, hour: start.hour, minute: start.minute, second: 0 },
      timeZone
    );
  }
  if (curMins >= endMins) {
    const nextDay = addDaysToZoned(p, 1);
    return zonedPartsToUtcDate(
      { ...nextDay, hour: start.hour, minute: start.minute, second: 0 },
      timeZone
    );
  }
  return utcDate;
}

export function isWithinSendHours(
  utcDate: Date,
  sendStart = '09:00',
  sendEnd = '21:00',
  timeZone = 'Asia/Karachi'
): boolean {
  const start = parseTimeHHMM(sendStart);
  const end = parseTimeHHMM(sendEnd);
  const startMins = start.hour * 60 + start.minute;
  const endMins = end.hour * 60 + end.minute;
  if (endMins <= startMins) return true;
  const p = getZonedParts(utcDate, timeZone);
  const curMins = p.hour * 60 + p.minute;
  return curMins >= startMins && curMins < endMins;
}

/**
 * Validates custom interval: 1 hour to 365 days (SRS-061).
 */
export function validateInterval(value: number, unit: IntervalUnit): string | null {
  if (!Number.isInteger(value) || value < 1) {
    return 'Interval must be at least 1';
  }
  if (unit === 'hour' && value > 365 * 24) {
    return 'Interval cannot exceed 365 days (8760 hours)';
  }
  if (unit === 'day' && value > 365) {
    return 'Interval cannot exceed 365 days';
  }
  if (unit === 'month' && value > 12) {
    return 'Monthly interval cannot exceed 12 months';
  }
  return null;
}

/**
 * Computes the next scheduled UTC ISO timestamp from a previous slot.
 * For monthly reminders, preserves anchorDay or uses month's last day if shorter (SRS-062).
 */
export function computeNextRunAt(
  fromUtcIso: string,
  intervalValue: number,
  intervalUnit: IntervalUnit,
  sendStart = '09:00',
  sendEnd = '21:00',
  timeZone = 'Asia/Karachi',
  anchorDay?: number
): string {
  const base = new Date(fromUtcIso);
  let nextUtc: Date;

  if (intervalUnit === 'hour') {
    nextUtc = new Date(base.getTime() + intervalValue * 3600 * 1000);
  } else if (intervalUnit === 'day') {
    const p = getZonedParts(base, timeZone);
    const nextParts = addDaysToZoned(p, intervalValue);
    nextUtc = zonedPartsToUtcDate(nextParts, timeZone);
  } else {
    // month
    const p = getZonedParts(base, timeZone);
    const targetDay = anchorDay ?? p.day;
    const totalMonths = p.year * 12 + (p.month - 1) + intervalValue;
    const targetYear = Math.floor(totalMonths / 12);
    const targetMonth = (totalMonths % 12) + 1;
    const maxDay = daysInMonth(targetYear, targetMonth);
    const clampedDay = Math.min(targetDay, maxDay);
    nextUtc = zonedPartsToUtcDate(
      {
        year: targetYear,
        month: targetMonth,
        day: clampedDay,
        hour: p.hour,
        minute: p.minute,
        second: p.second,
      },
      timeZone
    );
  }

  return clampToSendHours(nextUtc, sendStart, sendEnd, timeZone).toISOString();
}

/**
 * Computes the next future slot strictly after `nowIso`, advancing from `startAtIso`
 * so resuming a paused reminder never sends missed slots (SRS-064).
 */
export function computeNextFutureSlot(
  startAtIso: string,
  nowIso: string,
  intervalValue: number,
  intervalUnit: IntervalUnit,
  sendStart = '09:00',
  sendEnd = '21:00',
  timeZone = 'Asia/Karachi'
): string {
  const nowMs = new Date(nowIso).getTime();
  const anchorParts = getZonedParts(new Date(startAtIso), timeZone);
  let slotIso = clampToSendHours(
    new Date(startAtIso),
    sendStart,
    sendEnd,
    timeZone
  ).toISOString();

  // Fast-forward for hour/day intervals if start_at is very old to avoid huge loops
  const slotMs = new Date(slotIso).getTime();
  if (slotMs <= nowMs) {
    if (intervalUnit === 'hour') {
      const stepMs = intervalValue * 3600 * 1000;
      const jumps = Math.floor((nowMs - slotMs) / stepMs);
      if (jumps > 1) {
        slotIso = new Date(slotMs + jumps * stepMs).toISOString();
      }
    } else if (intervalUnit === 'day') {
      const approxStepMs = intervalValue * 86400 * 1000;
      const jumps = Math.floor((nowMs - slotMs) / approxStepMs);
      if (jumps > 1) {
        const p = getZonedParts(new Date(slotIso), timeZone);
        const jumped = addDaysToZoned(p, jumps * intervalValue);
        slotIso = zonedPartsToUtcDate(jumped, timeZone).toISOString();
      }
    }
  }

  let guard = 0;
  while (new Date(slotIso).getTime() <= nowMs && guard < 1000) {
    slotIso = computeNextRunAt(
      slotIso,
      intervalValue,
      intervalUnit,
      sendStart,
      sendEnd,
      timeZone,
      anchorParts.day
    );
    guard++;
  }
  return slotIso;
}
