import crypto from 'node:crypto';
import type { DB } from './db.ts';
import { withTransaction } from './db.ts';
import {
  formatPKR,
  getBalanceStatus,
  getStatusLabel,
  paisaToDecimalString,
  parsePaisa,
} from '../shared/money.ts';
import { normalizePhone } from '../shared/phone.ts';
import {
  clampToSendHours,
  computeNextFutureSlot,
  computeNextRunAt,
  getTodayInTimezone,
  getZonedParts,
  isWithinSendHours,
  validateInterval,
} from '../shared/schedule.ts';
import { getAccountWithBalance, HttpError } from './ledgerService.ts';
import type {
  ExecutionStatus,
  IntervalUnit,
  ReminderExecutionRecord,
  ReminderMode,
  ReminderRecord,
  ReminderStatus,
} from '../shared/types.ts';

interface RawReminderRow {
  id: string;
  owner_id: string;
  account_id: string;
  account_name?: string;
  balance_paisa?: number;
  archived_at?: string | null;
  wa_opt_in_at?: string | null;
  whatsapp: string;
  interval_value: number;
  interval_unit: IntervalUnit;
  message: string | null;
  template_name: string | null;
  mode: ReminderMode;
  start_at: string;
  end_at: string | null;
  next_run_at: string | null;
  status: ReminderStatus;
  created_at: string;
  updated_at: string;
}

interface RawExecutionRow {
  id: string;
  owner_id: string;
  reminder_id: string;
  account_id?: string;
  account_name?: string;
  whatsapp?: string;
  mode?: ReminderMode;
  message?: string | null;
  business_name?: string;
  scheduled_for: string;
  status: ExecutionStatus;
  amount_paisa: number | null;
  provider_message_id: string | null;
  attempts: number;
  next_retry_at: string | null;
  error_code: string | null;
  error_message: string | null;
  sent_at: string | null;
  created_at: string;
}

export function renderReminderMessage(
  template: string | null | undefined,
  ctx: {
    name: string;
    balancePaisa: number;
    businessName: string;
  }
): string {
  const status = getBalanceStatus(ctx.balancePaisa);
  const statusText = getStatusLabel(status).en;
  const formattedAmt = formatPKR(ctx.balancePaisa, { abs: true });
  const raw =
    template?.trim() ||
    'Assalam-o-Alaikum {{name}}, your khata with {{business_name}} shows {{status}} balance of {{balance}}. {{payment_request}}';

  return raw
    .replaceAll('{{name}}', ctx.name)
    .replaceAll('{{person_name}}', ctx.name)
    .replaceAll('{{balance}}', formattedAmt)
    .replaceAll('{{status}}', statusText)
    .replaceAll('{{business_name}}', ctx.businessName)
    .replaceAll(
      '{{payment_request}}',
      'Please arrange payment at your convenience or let us know if you need details.'
    );
}

function mapReminderRow(r: RawReminderRow): ReminderRecord {
  const bal = r.balance_paisa ?? 0;
  return {
    id: r.id,
    owner_id: r.owner_id,
    account_id: r.account_id,
    account_name: r.account_name,
    account_balance: paisaToDecimalString(bal),
    account_status: getBalanceStatus(bal),
    account_archived: Boolean(r.archived_at),
    account_wa_opt_in_at: r.wa_opt_in_at ?? null,
    whatsapp: r.whatsapp,
    interval_value: r.interval_value,
    interval_unit: r.interval_unit,
    message: r.message,
    template_name: r.template_name,
    mode: r.mode,
    start_at: r.start_at,
    end_at: r.end_at,
    next_run_at: r.next_run_at,
    status: r.status,
    created_at: r.created_at,
    updated_at: r.updated_at,
  };
}

function mapExecutionRow(r: RawExecutionRow): ReminderExecutionRecord {
  const amountPaisa = r.amount_paisa ?? 0;
  return {
    id: r.id,
    owner_id: r.owner_id,
    reminder_id: r.reminder_id,
    account_id: r.account_id,
    account_name: r.account_name,
    whatsapp: r.whatsapp,
    mode: r.mode,
    message_preview:
      r.account_name && r.business_name
        ? renderReminderMessage(r.message, {
            name: r.account_name,
            balancePaisa: amountPaisa,
            businessName: r.business_name,
          })
        : r.message ?? undefined,
    scheduled_for: r.scheduled_for,
    status: r.status,
    amount: r.amount_paisa !== null ? paisaToDecimalString(r.amount_paisa) : null,
    provider_message_id: r.provider_message_id,
    attempts: r.attempts,
    next_retry_at: r.next_retry_at,
    error_code: r.error_code,
    error_message: r.error_message,
    sent_at: r.sent_at,
    created_at: r.created_at,
  };
}

function getSettingsRow(db: DB, ownerId: string) {
  return db
    .prepare('SELECT * FROM business_settings WHERE owner_id = ?')
    .get(ownerId) as {
    owner_id: string;
    business_name: string;
    timezone: string;
    send_start: string;
    send_end: string;
    wa_policy_cleared: number;
    wa_status: string;
  };
}

export function listReminders(db: DB, ownerId: string): ReminderRecord[] {
  const rows = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.owner_id = ?
       ORDER BY
         CASE r.status WHEN 'active' THEN 0 WHEN 'paused' THEN 1 WHEN 'completed' THEN 2 ELSE 3 END,
         COALESCE(r.next_run_at, r.start_at) ASC`
    )
    .all(ownerId) as unknown as RawReminderRow[];
  return rows.map(mapReminderRow);
}

export function createReminder(
  db: DB,
  ownerId: string,
  input: {
    account_id: string;
    whatsapp?: string;
    interval_value: number;
    interval_unit: IntervalUnit;
    message?: string | null;
    template_name?: string | null;
    mode?: ReminderMode;
    start_at: string;
    end_at?: string | null;
    enabled?: boolean;
  },
  now = new Date()
): ReminderRecord {
  const account = getAccountWithBalance(db, ownerId, input.account_id);
  const waInput = input.whatsapp?.trim() || account.whatsapp || account.mobile;
  const waNorm = normalizePhone(waInput);
  if (waNorm.error || !waNorm.normalized) {
    throw new HttpError(
      400,
      'WHATSAPP_REQUIRED',
      waNorm.error || 'A valid WhatsApp number is required for reminders',
      'whatsapp'
    );
  }

  const unit = input.interval_unit;
  if (unit !== 'hour' && unit !== 'day' && unit !== 'month') {
    throw new HttpError(400, 'INVALID_INTERVAL', 'Invalid interval unit', 'interval_unit');
  }
  const intervalErr = validateInterval(Number(input.interval_value), unit);
  if (intervalErr) {
    throw new HttpError(400, 'INVALID_INTERVAL', intervalErr, 'interval_value');
  }

  const mode: ReminderMode = input.mode ?? 'assisted';
  const settings = getSettingsRow(db, ownerId);

  if (mode === 'automatic') {
    if (!settings.wa_policy_cleared) {
      throw new HttpError(
        400,
        'POLICY_CLEARANCE_REQUIRED',
        'Automatic WhatsApp reminders are disabled until written Meta policy clearance is confirmed in Settings.',
        'mode'
      );
    }
    if (settings.wa_status !== 'connected') {
      throw new HttpError(
        400,
        'WHATSAPP_NOT_CONNECTED',
        'Connect a WhatsApp Business number in Settings before creating automatic reminders.',
        'mode'
      );
    }
    if (!account.wa_opt_in_at) {
      throw new HttpError(
        400,
        'OPT_IN_REQUIRED',
        'Recipient WhatsApp opt-in consent must be recorded on the account before enabling automatic reminders.',
        'mode'
      );
    }
  }

  const startDate = new Date(input.start_at);
  if (Number.isNaN(startDate.getTime())) {
    throw new HttpError(400, 'INVALID_START', 'Invalid start date/time', 'start_at');
  }
  // Allow 1-minute tolerance for clock skew or immediate scheduling tests if desired,
  // while validating start is not clearly in the past unless explicit test mode
  if (startDate.getTime() < now.getTime() - 60_000) {
    throw new HttpError(
      400,
      'START_MUST_BE_FUTURE',
      'Reminder start time must be in the future',
      'start_at'
    );
  }

  let endAtIso: string | null = null;
  if (input.end_at) {
    const endDate = new Date(input.end_at);
    if (Number.isNaN(endDate.getTime())) {
      throw new HttpError(400, 'INVALID_END', 'Invalid end date', 'end_at');
    }
    if (endDate.getTime() <= startDate.getTime()) {
      throw new HttpError(
        400,
        'END_BEFORE_START',
        'End date must be after start date/time',
        'end_at'
      );
    }
    endAtIso = endDate.toISOString();
  }

  const enabled = input.enabled !== false;
  const status: ReminderStatus = enabled ? 'active' : 'paused';
  const clampedStart = clampToSendHours(
    startDate,
    settings.send_start,
    settings.send_end,
    settings.timezone
  ).toISOString();

  const nowIso = now.toISOString();
  const id = crypto.randomUUID();

  db.prepare(
    `INSERT INTO reminders (
       id, owner_id, account_id, whatsapp, interval_value, interval_unit,
       message, template_name, mode, start_at, end_at, next_run_at, status,
       created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    ownerId,
    account.id,
    waNorm.normalized,
    Number(input.interval_value),
    unit,
    input.message?.trim() || null,
    input.template_name?.trim() || 'balance_utility_v1',
    mode,
    startDate.toISOString(),
    endAtIso,
    status === 'active' ? clampedStart : null,
    status,
    nowIso,
    nowIso
  );

  const created = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.id = ? AND r.owner_id = ?`
    )
    .get(id, ownerId) as unknown as RawReminderRow;

  return mapReminderRow(created);
}

export function updateReminder(
  db: DB,
  ownerId: string,
  reminderId: string,
  input: {
    action?: 'pause' | 'resume' | 'stop';
    whatsapp?: string;
    interval_value?: number;
    interval_unit?: IntervalUnit;
    message?: string | null;
    mode?: ReminderMode;
    start_at?: string;
    end_at?: string | null;
  },
  now = new Date()
): ReminderRecord {
  const existing = db
    .prepare('SELECT * FROM reminders WHERE id = ? AND owner_id = ?')
    .get(reminderId, ownerId) as RawReminderRow | undefined;
  if (!existing) {
    throw new HttpError(404, 'REMINDER_NOT_FOUND', 'Reminder not found');
  }

  const settings = getSettingsRow(db, ownerId);
  const nowIso = now.toISOString();

  if (input.action === 'pause') {
    if (existing.status === 'stopped' || existing.status === 'completed') {
      throw new HttpError(400, 'INVALID_TRANSITION', 'Cannot pause a stopped or completed reminder');
    }
    db.prepare(
      `UPDATE reminders SET status = 'paused', updated_at = ? WHERE id = ? AND owner_id = ?`
    ).run(nowIso, reminderId, ownerId);
  } else if (input.action === 'resume') {
    if (existing.status === 'stopped' || existing.status === 'completed') {
      throw new HttpError(400, 'INVALID_TRANSITION', 'Cannot resume a stopped or completed reminder');
    }
    // SRS-064: Resume schedules next future slot; missed slots are NOT sent
    const nextSlot = computeNextFutureSlot(
      existing.start_at,
      nowIso,
      existing.interval_value,
      existing.interval_unit,
      settings.send_start,
      settings.send_end,
      settings.timezone
    );
    if (existing.end_at && new Date(nextSlot) > new Date(existing.end_at)) {
      db.prepare(
        `UPDATE reminders SET status = 'completed', next_run_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?`
      ).run(nowIso, reminderId, ownerId);
    } else {
      db.prepare(
        `UPDATE reminders SET status = 'active', next_run_at = ?, updated_at = ? WHERE id = ? AND owner_id = ?`
      ).run(nextSlot, nowIso, reminderId, ownerId);
    }
  } else if (input.action === 'stop') {
    db.prepare(
      `UPDATE reminders SET status = 'stopped', next_run_at = NULL, updated_at = ? WHERE id = ? AND owner_id = ?`
    ).run(nowIso, reminderId, ownerId);
  } else {
    // Field edits
    let whatsapp = existing.whatsapp;
    if (input.whatsapp !== undefined) {
      const waNorm = normalizePhone(input.whatsapp);
      if (waNorm.error || !waNorm.normalized) {
        throw new HttpError(400, 'WHATSAPP_REQUIRED', waNorm.error || 'Invalid WhatsApp number');
      }
      whatsapp = waNorm.normalized;
    }

    const nextUnit = input.interval_unit ?? existing.interval_unit;
    const nextVal = input.interval_value ?? existing.interval_value;
    const intervalErr = validateInterval(Number(nextVal), nextUnit);
    if (intervalErr) {
      throw new HttpError(400, 'INVALID_INTERVAL', intervalErr);
    }

    const nextMode = input.mode ?? existing.mode;
    if (nextMode === 'automatic') {
      const acc = getAccountWithBalance(db, ownerId, existing.account_id);
      if (!settings.wa_policy_cleared || settings.wa_status !== 'connected' || !acc.wa_opt_in_at) {
        throw new HttpError(
          400,
          'AUTOMATIC_BLOCKED',
          'Automatic mode requires policy clearance, connected WhatsApp Business number, and recipient opt-in.'
        );
      }
    }

    const nextStart = input.start_at ? new Date(input.start_at).toISOString() : existing.start_at;
    const nextEnd =
      input.end_at !== undefined
        ? input.end_at
          ? new Date(input.end_at).toISOString()
          : null
        : existing.end_at;
    if (nextEnd && new Date(nextEnd) <= new Date(nextStart)) {
      throw new HttpError(400, 'END_BEFORE_START', 'End date must be after start date');
    }

    const nextMsg = input.message !== undefined ? (input.message?.trim() || null) : existing.message;
    const nextRun =
      existing.status === 'active'
        ? computeNextFutureSlot(
            nextStart,
            nowIso,
            Number(nextVal),
            nextUnit,
            settings.send_start,
            settings.send_end,
            settings.timezone
          )
        : existing.next_run_at;

    db.prepare(
      `UPDATE reminders SET
         whatsapp = ?, interval_value = ?, interval_unit = ?,
         message = ?, mode = ?, start_at = ?, end_at = ?, next_run_at = ?, updated_at = ?
       WHERE id = ? AND owner_id = ?`
    ).run(
      whatsapp,
      Number(nextVal),
      nextUnit,
      nextMsg,
      nextMode,
      nextStart,
      nextEnd,
      nextRun,
      nowIso,
      reminderId,
      ownerId
    );
  }

  const updated = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.id = ? AND r.owner_id = ?`
    )
    .get(reminderId, ownerId) as unknown as RawReminderRow;
  return mapReminderRow(updated);
}

/**
 * Core scheduler tick (SRS-065 through SRS-074, Section 6.1 State Models).
 * Safe to invoke concurrently or repeatedly after restart: uses unique (reminder_id, scheduled_for).
 */
export function processDueReminders(
  db: DB,
  opts: { now?: Date; ownerId?: string; simulateOutcome?: 'sent' | 'temp_error' | 'perm_error' | 'unknown' } = {}
): { processed: number; skipped: number; created_executions: ReminderExecutionRecord[] } {
  const now = opts.now ?? new Date();
  const nowIso = now.toISOString();
  const createdExecutions: ReminderExecutionRecord[] = [];
  let processed = 0;
  let skipped = 0;

  const ownerFilter = opts.ownerId ? 'AND r.owner_id = ?' : '';
  const dueParams: string[] = [nowIso];
  if (opts.ownerId) dueParams.push(opts.ownerId);

  const dueReminders = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.status = 'active' AND r.next_run_at IS NOT NULL AND r.next_run_at <= ? ${ownerFilter}
       ORDER BY r.next_run_at ASC`
    )
    .all(...dueParams) as unknown as RawReminderRow[];

  for (const r of dueReminders) {
    const settings = getSettingsRow(db, r.owner_id);
    const scheduledFor = r.next_run_at!;
    const anchorDay = getZonedParts(new Date(r.start_at), settings.timezone).day;

    // 1. Check end_at
    if (r.end_at && new Date(scheduledFor) > new Date(r.end_at)) {
      db.prepare(
        `UPDATE reminders SET status = 'completed', next_run_at = NULL, updated_at = ? WHERE id = ?`
      ).run(nowIso, r.id);
      continue;
    }

    // 2. Check send hours (SRS-068): if currently outside send hours, shift next_run_at to next opening without creating duplicate
    if (!isWithinSendHours(now, settings.send_start, settings.send_end, settings.timezone)) {
      const nextOpening = clampToSendHours(
        now,
        settings.send_start,
        settings.send_end,
        settings.timezone
      ).toISOString();
      if (nextOpening > scheduledFor) {
        db.prepare(
          `UPDATE reminders SET next_run_at = ?, updated_at = ? WHERE id = ?`
        ).run(nextOpening, nowIso, r.id);
        continue;
      }
    }

    // 3. Expire any prior awaiting_owner assisted executions for this reminder (SRS 6.1)
    db.prepare(
      `UPDATE reminder_executions SET status = 'expired'
       WHERE reminder_id = ? AND status = 'awaiting_owner' AND scheduled_for < ?`
    ).run(r.id, scheduledFor);

    // 4. Advance next_run_at (at most one catch-up per reminder after downtime -> compute from now if behind)
    let nextSlot = computeNextRunAt(
      scheduledFor,
      r.interval_value,
      r.interval_unit,
      settings.send_start,
      settings.send_end,
      settings.timezone,
      anchorDay
    );
    if (new Date(nextSlot) <= now) {
      nextSlot = computeNextFutureSlot(
        r.start_at,
        nowIso,
        r.interval_value,
        r.interval_unit,
        settings.send_start,
        settings.send_end,
        settings.timezone
      );
    }

    const balPaisa = r.balance_paisa ?? 0;
    let execStatus: ExecutionStatus = 'pending';
    let errorCode: string | null = null;
    let errorMessage: string | null = null;
    let providerMsgId: string | null = null;
    let sentAt: string | null = null;
    let nextRetryAt: string | null = null;
    let pauseReminder = false;

    // 5. Evaluate guards (SRS-066)
    if (r.archived_at) {
      execStatus = 'skipped';
      errorCode = 'ACCOUNT_ARCHIVED';
      errorMessage = 'Account is archived';
      skipped++;
    } else if (balPaisa <= 0) {
      execStatus = 'skipped';
      errorCode = balPaisa === 0 ? 'ACCOUNT_SETTLED' : 'BALANCE_PAYABLE';
      errorMessage = balPaisa === 0 ? 'Account balance is settled (0)' : 'Account balance is payable';
      skipped++;
    } else if (r.mode === 'assisted') {
      execStatus = 'awaiting_owner';
      processed++;
    } else {
      // Automatic mode (Priority C)
      const todayStr = getTodayInTimezone(settings.timezone, now);
      const sentToday = db
        .prepare(
          `SELECT COUNT(*) AS cnt FROM reminder_executions re
           JOIN reminders rem ON rem.id = re.reminder_id
           WHERE rem.account_id = ? AND re.owner_id = ?
             AND rem.mode = 'automatic'
             AND re.status IN ('sent', 'delivered', 'read')
             AND substr(re.sent_at, 1, 10) = ?`
        )
        .get(r.account_id, r.owner_id, todayStr) as { cnt: number };

      if (!settings.wa_policy_cleared || settings.wa_status !== 'connected') {
        execStatus = 'skipped';
        errorCode = 'AUTO_DISABLED';
        errorMessage = 'Policy clearance or WhatsApp Business connection missing';
        skipped++;
      } else if (!r.wa_opt_in_at) {
        execStatus = 'skipped';
        errorCode = 'NO_OPT_IN';
        errorMessage = 'Recipient has not opted in or opted out';
        pauseReminder = true;
        skipped++;
      } else if (sentToday.cnt >= 1) {
        execStatus = 'skipped';
        errorCode = 'DAILY_CAP_REACHED';
        errorMessage = 'Daily cap of 1 automatic message per contact reached';
        skipped++;
      } else {
        const outcome = opts.simulateOutcome ?? 'sent';
        if (outcome === 'sent') {
          execStatus = 'sent';
          providerMsgId = `wamid.sim_${crypto.randomUUID().slice(0, 12)}`;
          sentAt = nowIso;
          processed++;
        } else if (outcome === 'temp_error') {
          execStatus = 'pending';
          errorCode = 'TEMP_RATE_LIMIT';
          errorMessage = 'Temporary delivery error; scheduled retry in 1 minute';
          nextRetryAt = new Date(now.getTime() + 60_000).toISOString();
          processed++;
        } else if (outcome === 'perm_error') {
          execStatus = 'failed';
          errorCode = 'INVALID_WA_NUMBER';
          errorMessage = 'Number not registered on WhatsApp (permanent error)';
          pauseReminder = true;
          processed++;
        } else {
          // SRS-071: unknown send outcome shall not be resent automatically
          execStatus = 'unknown';
          errorCode = 'GATEWAY_TIMEOUT';
          errorMessage = 'Send outcome unknown; manual check required before resending';
          processed++;
        }
      }
    }

    const execId = crypto.randomUUID();
    const inserted = withTransaction(db, () => {
      // Unique (reminder_id, scheduled_for) guarantees zero duplicates even on crash/restart
      const res = db
        .prepare(
          `INSERT OR IGNORE INTO reminder_executions (
             id, owner_id, reminder_id, scheduled_for, status, amount_paisa,
             provider_message_id, attempts, next_retry_at, error_code, error_message, sent_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          execId,
          r.owner_id,
          r.id,
          scheduledFor,
          execStatus,
          balPaisa,
          providerMsgId,
          execStatus === 'skipped' ? 0 : 1,
          nextRetryAt,
          errorCode,
          errorMessage,
          sentAt,
          nowIso
        );

      const nextStatus: ReminderStatus = pauseReminder
        ? 'paused'
        : r.end_at && new Date(nextSlot) > new Date(r.end_at)
        ? 'completed'
        : 'active';

      db.prepare(
        `UPDATE reminders SET
           status = ?,
           next_run_at = ?,
           updated_at = ?
         WHERE id = ?`
      ).run(
        nextStatus,
        nextStatus === 'active' ? nextSlot : null,
        nowIso,
        r.id
      );

      return res.changes > 0;
    });

    if (inserted) {
      const row = db
        .prepare(
          `SELECT re.*, rem.account_id, rem.whatsapp, rem.mode, rem.message,
                  a.name AS account_name, bs.business_name
           FROM reminder_executions re
           JOIN reminders rem ON rem.id = re.reminder_id
           JOIN accounts a ON a.id = rem.account_id
           JOIN business_settings bs ON bs.owner_id = re.owner_id
           WHERE re.id = ?`
        )
        .get(execId) as unknown as RawExecutionRow;
      createdExecutions.push(mapExecutionRow(row));
    }
  }

  // Process automatic retries (1, 5, 30 minutes per SRS-070)
  const retryParams: string[] = [nowIso];
  if (opts.ownerId) retryParams.push(opts.ownerId);
  const dueRetries = db
    .prepare(
      `SELECT re.*, rem.mode FROM reminder_executions re
       JOIN reminders rem ON rem.id = re.reminder_id
       WHERE re.status = 'pending' AND re.next_retry_at IS NOT NULL AND re.next_retry_at <= ?
         ${opts.ownerId ? 'AND re.owner_id = ?' : ''}`
    )
    .all(...retryParams) as unknown as Array<RawExecutionRow & { mode: ReminderMode }>;

  const retryDelaysMin = [1, 5, 30];
  for (const ex of dueRetries) {
    const attempt = ex.attempts + 1;
    if (attempt > 3) {
      db.prepare(
        `UPDATE reminder_executions SET status = 'failed', next_retry_at = NULL,
           error_message = 'Failed after 3 retries (1m, 5m, 30m)'
         WHERE id = ?`
      ).run(ex.id);
    } else {
      const nextDelayMin = retryDelaysMin[attempt - 1] ?? 30;
      db.prepare(
        `UPDATE reminder_executions SET attempts = ?, next_retry_at = ? WHERE id = ?`
      ).run(attempt, new Date(now.getTime() + nextDelayMin * 60_000).toISOString(), ex.id);
    }
  }

  return { processed, skipped, created_executions: createdExecutions };
}

export function listReminderHistory(
  db: DB,
  ownerId: string,
  statusFilter?: string
): ReminderExecutionRecord[] {
  const where = ['re.owner_id = ?'];
  const params: string[] = [ownerId];
  if (statusFilter && statusFilter !== 'all') {
    where.push('re.status = ?');
    params.push(statusFilter);
  }
  const rows = db
    .prepare(
      `SELECT re.*, rem.account_id, rem.whatsapp, rem.mode, rem.message,
              a.name AS account_name, bs.business_name
       FROM reminder_executions re
       JOIN reminders rem ON rem.id = re.reminder_id
       JOIN accounts a ON a.id = rem.account_id
       JOIN business_settings bs ON bs.owner_id = re.owner_id
       WHERE ${where.join(' AND ')}
       ORDER BY re.scheduled_for DESC, re.created_at DESC
       LIMIT 200`
    )
    .all(...params) as unknown as RawExecutionRow[];
  return rows.map(mapExecutionRow);
}

export function confirmAssistedExecution(
  db: DB,
  ownerId: string,
  executionId: string,
  sent: boolean
): ReminderExecutionRecord {
  const ex = db
    .prepare('SELECT * FROM reminder_executions WHERE id = ? AND owner_id = ?')
    .get(executionId, ownerId) as RawExecutionRow | undefined;
  if (!ex) {
    throw new HttpError(404, 'EXECUTION_NOT_FOUND', 'Reminder execution not found');
  }
  if (ex.status !== 'awaiting_owner' && ex.status !== 'expired') {
    throw new HttpError(
      400,
      'INVALID_STATE',
      `Execution is already in ${ex.status} state`
    );
  }
  const nowIso = new Date().toISOString();
  const nextStatus: ExecutionStatus = sent ? 'sent' : 'skipped';
  db.prepare(
    `UPDATE reminder_executions SET status = ?, sent_at = ?, error_message = ? WHERE id = ? AND owner_id = ?`
  ).run(
    nextStatus,
    sent ? nowIso : null,
    sent ? null : 'Owner marked as Not Sent',
    executionId,
    ownerId
  );

  const updated = db
    .prepare(
      `SELECT re.*, rem.account_id, rem.whatsapp, rem.mode, rem.message,
              a.name AS account_name, bs.business_name
       FROM reminder_executions re
       JOIN reminders rem ON rem.id = re.reminder_id
       JOIN accounts a ON a.id = rem.account_id
       JOIN business_settings bs ON bs.owner_id = re.owner_id
       WHERE re.id = ?`
    )
    .get(executionId) as unknown as RawExecutionRow;
  return mapExecutionRow(updated);
}

export function retryExecution(
  db: DB,
  ownerId: string,
  executionId: string
): ReminderExecutionRecord {
  const ex = db
    .prepare(
      `SELECT re.*, rem.account_id, rem.mode
       FROM reminder_executions re
       JOIN reminders rem ON rem.id = re.reminder_id
       WHERE re.id = ? AND re.owner_id = ?`
    )
    .get(executionId, ownerId) as (RawExecutionRow & { account_id: string; mode: ReminderMode }) | undefined;
  if (!ex) {
    throw new HttpError(404, 'EXECUTION_NOT_FOUND', 'Execution not found');
  }
  if (ex.status !== 'failed' && ex.status !== 'unknown') {
    throw new HttpError(400, 'CANNOT_RETRY', 'Only failed or unknown items can be retried');
  }
  const account = getAccountWithBalance(db, ownerId, ex.account_id);
  const balPaisa = parsePaisa(account.balance);
  if (balPaisa <= 0) {
    throw new HttpError(
      400,
      'NOT_RECEIVABLE',
      'Cannot retry reminder because account balance is no longer Receivable'
    );
  }
  const nowIso = new Date().toISOString();
  const nextStatus: ExecutionStatus = ex.mode === 'assisted' ? 'awaiting_owner' : 'sent';
  db.prepare(
    `UPDATE reminder_executions SET
       status = ?, amount_paisa = ?, attempts = attempts + 1,
       error_code = NULL, error_message = NULL,
       sent_at = ?
     WHERE id = ? AND owner_id = ?`
  ).run(
    nextStatus,
    balPaisa,
    nextStatus === 'sent' ? nowIso : null,
    executionId,
    ownerId
  );

  const updated = db
    .prepare(
      `SELECT re.*, rem.account_id, rem.whatsapp, rem.mode, rem.message,
              a.name AS account_name, bs.business_name
       FROM reminder_executions re
       JOIN reminders rem ON rem.id = re.reminder_id
       JOIN accounts a ON a.id = rem.account_id
       JOIN business_settings bs ON bs.owner_id = re.owner_id
       WHERE re.id = ?`
    )
    .get(executionId) as unknown as RawExecutionRow;
  return mapExecutionRow(updated);
}

export function getNotificationsFeed(db: DB, ownerId: string) {
  const now = new Date();
  const in24h = new Date(now.getTime() + 24 * 3600 * 1000).toISOString();

  const dueAssisted = listReminderHistory(db, ownerId, 'awaiting_owner');
  const failed = listReminderHistory(db, ownerId, 'failed');

  const upcomingRows = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.owner_id = ? AND r.status = 'active'
         AND r.next_run_at IS NOT NULL AND r.next_run_at <= ?
       ORDER BY r.next_run_at ASC`
    )
    .all(ownerId, in24h) as unknown as RawReminderRow[];

  const completedOrSettledRows = db
    .prepare(
      `SELECT r.*, a.name AS account_name, a.archived_at, a.wa_opt_in_at, ab.balance_paisa
       FROM reminders r
       JOIN accounts a ON a.id = r.account_id
       JOIN account_balances ab ON ab.account_id = a.id
       WHERE r.owner_id = ? AND (r.status = 'completed' OR (r.status = 'active' AND ab.balance_paisa <= 0))
       ORDER BY r.updated_at DESC
       LIMIT 20`
    )
    .all(ownerId) as unknown as RawReminderRow[];

  return {
    due_assisted: dueAssisted,
    failed,
    upcoming: upcomingRows.map(mapReminderRow),
    completed_or_settled: completedOrSettledRows.map(mapReminderRow),
  };
}
