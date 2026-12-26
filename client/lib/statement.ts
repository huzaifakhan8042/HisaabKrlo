import {
  formatBalancePhrase,
  formatPKR,
  getStatusLabel,
  parsePaisa,
} from '../../shared/money.ts';
import type { AccountWithBalance, LedgerEntry } from '../../shared/types.ts';

export interface StatementData {
  businessName: string;
  account: AccountWithBalance;
  entries: LedgerEntry[];
  broughtForward: string;
  periodGiven: string;
  periodReceived: string;
  closingBalance: string;
  generatedDate: string;
  periodLabel: string;
}

/**
 * Generates text statement (SRS-050 to SRS-053):
 * - Business name, person, totals, balance, history, generation date
 * - Plain sentence: "You owe PKR X", "We owe you PKR X", or "Account settled"
 * - Lists latest 15 entries plus brought-forward line
 * - Private notes are NEVER included
 */
export function buildStatementText(data: StatementData): string {
  const {
    businessName,
    account,
    entries,
    broughtForward,
    periodGiven,
    periodReceived,
    closingBalance,
    generatedDate,
    periodLabel,
  } = data;

  const lines: string[] = [
    `${businessName} – Account Statement`,
    `Date: ${generatedDate} (${periodLabel})`,
    `Name: ${account.name}${account.title ? ` (${account.title})` : ''}`,
    `Total Given: ${formatPKR(periodGiven)}`,
    `Total Received: ${formatPKR(periodReceived)}`,
    formatBalancePhrase(closingBalance),
    '',
  ];

  const nonOpening = entries.filter((e) => e.kind === 'transaction');
  const bfPaisa = parsePaisa(broughtForward);

  if (nonOpening.length > 15) {
    const olderCount = nonOpening.length - 15;
    const latest15 = nonOpening.slice(-15);
    const firstShownPrev = nonOpening[olderCount - 1];
    lines.push(
      `Brought Forward (before latest 15): ${formatPKR(firstShownPrev.running_balance, {
        abs: true,
      })} (${getStatusLabel(firstShownPrev.status).en})`
    );
    lines.push('--- Latest 15 Entries ---');
    for (const e of latest15) {
      const tag = e.given ? `Given ${formatPKR(e.given)}` : `Received ${formatPKR(e.received ?? '0')}`;
      const desc = e.reference ? ` [${e.reference}]` : '';
      lines.push(
        `${e.txn_date} | ${tag}${desc} | Bal: ${formatPKR(e.running_balance, { abs: true })} ${getStatusLabel(e.status).en}`
      );
    }
  } else {
    if (bfPaisa !== 0) {
      lines.push(
        `Brought Forward / Opening: ${formatPKR(bfPaisa, { abs: true })} (${
          bfPaisa > 0 ? 'Receivable' : 'Payable'
        })`
      );
    }
    if (nonOpening.length === 0) {
      lines.push('No transactions in this period.');
    } else {
      lines.push('--- Transactions ---');
      for (const e of nonOpening) {
        const tag = e.given ? `Given ${formatPKR(e.given)}` : `Received ${formatPKR(e.received ?? '0')}`;
        const desc = e.reference ? ` [${e.reference}]` : '';
        lines.push(
          `${e.txn_date} | ${tag}${desc} | Bal: ${formatPKR(e.running_balance, { abs: true })} ${getStatusLabel(e.status).en}`
        );
      }
    }
  }

  return lines.join('\n');
}

/**
 * Generates paginated statement PNG data URLs at 25 entries per page (SRS-052).
 * Private notes are NEVER included.
 */
export function renderStatementImages(data: StatementData): string[] {
  const PAGE_SIZE = 25;
  const allRows = data.entries;
  const pages: LedgerEntry[][] = [];
  if (allRows.length === 0) {
    pages.push([]);
  } else {
    for (let i = 0; i < allRows.length; i += PAGE_SIZE) {
      pages.push(allRows.slice(i, i + PAGE_SIZE));
    }
  }

  return pages.map((pageRows, idx) =>
    renderSinglePageCanvas(data, pageRows, idx + 1, pages.length)
  );
}

function renderSinglePageCanvas(
  data: StatementData,
  rows: LedgerEntry[],
  pageNum: number,
  totalPages: number
): string {
  const width = 920;
  const rowHeight = 42;
  const headerHeight = 250;
  const tableHeaderH = 44;
  const footerHeight = 76;
  const bodyRows = Math.max(1, rows.length);
  const height = headerHeight + tableHeaderH + bodyRows * rowHeight + footerHeight;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D unavailable');

  // Background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, width, height);

  // Top accent bar
  ctx.fillStyle = '#0F766E';
  ctx.fillRect(0, 0, width, 10);

  // Business Header
  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(data.businessName, 40, 58);

  ctx.fillStyle = '#64748B';
  ctx.font = '15px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`Account Statement • ${data.periodLabel}`, 40, 84);
  ctx.textAlign = 'right';
  ctx.fillText(`Generated: ${data.generatedDate}`, width - 40, 58);
  ctx.fillText(`Page ${pageNum} of ${totalPages}`, width - 40, 84);
  ctx.textAlign = 'left';

  // Person & Balance Card
  ctx.fillStyle = '#F8FAFC';
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  roundRect(ctx, 40, 108, width - 80, 120, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#0F172A';
  ctx.font = 'bold 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(data.account.name, 62, 144);

  ctx.fillStyle = '#475569';
  ctx.font = '15px "Plus Jakarta Sans", sans-serif';
  const contactLine = [
    data.account.category_name_en,
    data.account.mobile || data.account.whatsapp || null,
  ]
    .filter(Boolean)
    .join(' · ');
  ctx.fillText(contactLine, 62, 170);

  // Totals row inside summary box
  ctx.fillStyle = '#EA580C';
  ctx.font = 'bold 15px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`Given: ${formatPKR(data.periodGiven)}`, 62, 206);

  ctx.fillStyle = '#16A34A';
  ctx.fillText(`Received: ${formatPKR(data.periodReceived)}`, 290, 206);

  // Plain status sentence on right
  const closingPaisa = parsePaisa(data.closingBalance);
  ctx.textAlign = 'right';
  ctx.fillStyle =
    closingPaisa > 0 ? '#16A34A' : closingPaisa < 0 ? '#DC2626' : '#475569';
  ctx.font = 'bold 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(formatBalancePhrase(closingPaisa), width - 62, 160);
  ctx.font = '14px "Plus Jakarta Sans", sans-serif';
  ctx.fillStyle = '#64748B';
  ctx.fillText(
    `Brought Forward: ${formatPKR(data.broughtForward, { abs: true })}`,
    width - 62,
    206
  );
  ctx.textAlign = 'left';

  // Table header
  const tableTop = headerHeight;
  ctx.fillStyle = '#0F172A';
  ctx.fillRect(40, tableTop, width - 80, tableHeaderH);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = 'bold 14px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Date', 56, tableTop + 27);
  ctx.fillText('Details', 180, tableTop + 27);
  ctx.textAlign = 'right';
  ctx.fillText('Given', 550, tableTop + 27);
  ctx.fillText('Received', 700, tableTop + 27);
  ctx.fillText('Balance', width - 56, tableTop + 27);
  ctx.textAlign = 'left';

  // Rows
  let y = tableTop + tableHeaderH;
  if (rows.length === 0) {
    ctx.fillStyle = '#64748B';
    ctx.font = '15px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('No transactions in this period.', 56, y + 28);
  } else {
    rows.forEach((row, idx) => {
      if (idx % 2 === 1) {
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(40, y, width - 80, rowHeight);
      }
      ctx.strokeStyle = '#E2E8F0';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(40, y + rowHeight);
      ctx.lineTo(width - 40, y + rowHeight);
      ctx.stroke();

      ctx.fillStyle = '#334155';
      ctx.font = '14px "Plus Jakarta Sans", sans-serif';
      ctx.fillText(row.txn_date, 56, y + 26);

      // Wrap/truncate details safely (notes are excluded from public statement? Wait: method & ref only, private account notes excluded; txn note vs account note: SRS-053 says "private notes shall never be included" -> exclude private account notes and even txn note if marked private; show method & reference!)
      const desc = [
        row.kind === 'opening'
          ? 'Opening Balance'
          : row.method
          ? row.method.toUpperCase()
          : 'Entry',
        row.reference ? `Ref: ${row.reference}` : null,
      ]
        .filter(Boolean)
        .join(' · ');
      ctx.fillText(truncateText(ctx, desc, 250), 180, y + 26);

      ctx.textAlign = 'right';
      if (row.given) {
        ctx.fillStyle = '#EA580C';
        ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatPKR(row.given, { prefix: false }), 550, y + 26);
      }
      if (row.received) {
        ctx.fillStyle = '#16A34A';
        ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
        ctx.fillText(formatPKR(row.received, { prefix: false }), 700, y + 26);
      }

      const bal = parsePaisa(row.running_balance);
      ctx.fillStyle = bal > 0 ? '#16A34A' : bal < 0 ? '#DC2626' : '#475569';
      ctx.font = 'bold 14px "Plus Jakarta Sans", sans-serif';
      const suffix = bal > 0 ? ' Rec' : bal < 0 ? ' Pay' : '';
      ctx.fillText(
        `${formatPKR(bal, { abs: true, prefix: false })}${suffix}`,
        width - 56,
        y + 26
      );
      ctx.textAlign = 'left';

      y += rowHeight;
    });
  }

  // Footer
  ctx.fillStyle = '#94A3B8';
  ctx.font = '13px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(
    'Generated by Digital Khata · All amounts in PKR',
    40,
    height - 28
  );

  return canvas.toDataURL('image/png');
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function truncateText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let t = text;
  while (t.length > 3 && ctx.measureText(t + '...').width > maxWidth) {
    t = t.slice(0, -1);
  }
  return t + '...';
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
}
