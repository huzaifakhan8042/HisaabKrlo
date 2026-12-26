import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Image as ImageIcon,
  Share2,
  X,
} from 'lucide-react';
import { api } from '../lib/api.ts';
import {
  buildStatementText,
  buildWhatsAppLink,
  renderStatementImages,
  type StatementData,
} from '../lib/statement.ts';
import { getTodayInTimezone } from '../../shared/schedule.ts';
import type { AccountWithBalance } from '../../shared/types.ts';

interface Props {
  account: AccountWithBalance;
  businessName: string;
  timezone: string;
  initialFrom?: string;
  initialTo?: string;
  onClose: () => void;
}

export const StatementModal: React.FC<Props> = ({
  account,
  businessName,
  timezone,
  initialFrom,
  initialTo,
  onClose,
}) => {
  const today = getTodayInTimezone(timezone);
  const [format, setFormat] = useState<'text' | 'image'>('text');
  const [from, setFrom] = useState(initialFrom ?? '');
  const [to, setTo] = useState(initialTo ?? '');
  const [loading, setLoading] = useState(true);
  const [statementData, setStatementData] = useState<StatementData | null>(null);
  const [images, setImages] = useState<string[]>([]);
  const [pageIdx, setPageIdx] = useState(0);
  const [imageRenderFailed, setImageRenderFailed] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.getLedger(account.id, from || undefined, to || undefined);
        if (!active) return;
        const periodLabel =
          from && to
            ? `${from} to ${to}`
            : from
            ? `From ${from}`
            : 'All Time';
        const data: StatementData = {
          businessName,
          account: res.account,
          entries: res.entries,
          broughtForward: res.brought_forward,
          periodGiven: res.period_given,
          periodReceived: res.period_received,
          closingBalance: res.closing_balance,
          generatedDate: today,
          periodLabel,
        };
        setStatementData(data);
        try {
          const imgs = renderStatementImages(data);
          setImages(imgs);
          setImageRenderFailed(false);
        } catch {
          setImageRenderFailed(true);
          setFormat('text');
        }
        setPageIdx(0);
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [account.id, businessName, from, to, today]);

  const textBody = statementData ? buildStatementText(statementData) : '';
  const waTarget = account.whatsapp || account.mobile;

  const handleCopyText = async () => {
    await navigator.clipboard.writeText(textBody);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadImage = () => {
    const src = images[pageIdx];
    if (!src) return;
    const a = document.createElement('a');
    a.href = src;
    a.download = `${account.name.replace(/\s+/g, '_')}_statement_p${pageIdx + 1}.png`;
    a.click();
  };

  const handleNativeShare = async () => {
    if (!navigator.share) {
      if (format === 'text') {
        await handleCopyText();
      } else {
        handleDownloadImage();
      }
      return;
    }
    try {
      if (format === 'image' && images[pageIdx]) {
        const res = await fetch(images[pageIdx]);
        const blob = await res.blob();
        const file = new File(
          [blob],
          `${account.name.replace(/\s+/g, '_')}_statement_p${pageIdx + 1}.png`,
          { type: 'image/png' }
        );
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          await navigator.share({
            title: `${businessName} Statement - ${account.name}`,
            files: [file],
          });
          return;
        }
      }
      await navigator.share({
        title: `${businessName} Statement`,
        text: textBody,
      });
    } catch {
      // fallback silently or offer text
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900">
            Statement Preview · {account.name}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="touch-target flex items-center justify-center text-slate-500"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3.5">
          {!waTarget && (
            <div className="rounded-lg bg-amber-50 border border-amber-200 px-3 py-2 text-xs text-amber-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              No WhatsApp number on this account. You can still copy or share generically.
            </div>
          )}

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex rounded-xl bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setFormat('text')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold ${
                  format === 'text' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Text (Latest 15)
              </button>
              <button
                type="button"
                disabled={imageRenderFailed}
                onClick={() => setFormat('image')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 ${
                  format === 'image' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Image (25/page)
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                aria-label="Statement from date"
                className="h-10 rounded-lg border border-slate-300 px-2 text-xs"
              />
              <span className="text-xs text-slate-400">to</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                aria-label="Statement to date"
                className="h-10 rounded-lg border border-slate-300 px-2 text-xs"
              />
            </div>
          </div>

          {/* Preview */}
          {loading ? (
            <div className="p-8 text-center text-xs text-slate-500">
              Preparing statement...
            </div>
          ) : format === 'text' ? (
            <pre className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-xs font-mono text-slate-800 whitespace-pre-wrap leading-relaxed max-h-72 overflow-y-auto">
              {textBody}
            </pre>
          ) : (
            <div className="space-y-2">
              {images.length > 1 && (
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    disabled={pageIdx === 0}
                    onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40"
                  >
                    Prev Page
                  </button>
                  <span className="font-semibold text-slate-600">
                    Page {pageIdx + 1} of {images.length}
                  </span>
                  <button
                    type="button"
                    disabled={pageIdx >= images.length - 1}
                    onClick={() =>
                      setPageIdx((i) => Math.min(images.length - 1, i + 1))
                    }
                    className="px-3 py-1.5 rounded-lg border border-slate-300 disabled:opacity-40"
                  >
                    Next Page
                  </button>
                </div>
              )}
              {images[pageIdx] && (
                <div className="rounded-xl border border-slate-200 overflow-hidden bg-slate-50">
                  <img
                    src={images[pageIdx]}
                    alt="Statement preview"
                    className="w-full h-auto"
                  />
                </div>
              )}
            </div>
          )}

          {/* Share Actions */}
          <div className="flex flex-wrap gap-2 pt-1">
            {format === 'text' ? (
              <>
                <button
                  type="button"
                  onClick={handleCopyText}
                  className="touch-target px-4 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  {copied ? 'Copied' : 'Copy Text'}
                </button>
                {waTarget && (
                  <a
                    href={buildWhatsAppLink(waTarget, textBody)}
                    target="_blank"
                    rel="noreferrer"
                    className="touch-target flex-1 px-4 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-emerald-700"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Send on WhatsApp
                  </a>
                )}
              </>
            ) : (
              <>
                <button
                  type="button"
                  onClick={handleDownloadImage}
                  className="touch-target px-4 rounded-xl border border-slate-300 text-xs font-bold text-slate-800 inline-flex items-center gap-1.5"
                >
                  <Download className="w-4 h-4" />
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={handleNativeShare}
                  className="touch-target flex-1 px-4 rounded-xl bg-teal-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 hover:bg-teal-800"
                >
                  <Share2 className="w-4 h-4" />
                  Share Image
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
