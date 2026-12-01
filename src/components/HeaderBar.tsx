"use client";

import { RefreshCw, Sparkles, Zap } from "lucide-react";
import { motion } from "framer-motion";

interface HeaderBarProps {
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  isDemoMode: boolean;
  syncError: string | null;
  onRefresh: () => void;
  onOpenCoach: () => void;
  onOpenPayday: () => void;
}

function formatSyncTime(date: Date | null, isDemoMode: boolean): string {
  if (isDemoMode) return "Demo • Local";
  if (!date) return "Ready";
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 15) return "Synced • Just now";
  if (diffSec < 60) return `Synced • ${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  return `Synced • ${mins}m ago`;
}

export function HeaderBar({
  isSyncing,
  lastSyncedAt,
  isDemoMode,
  syncError,
  onRefresh,
  onOpenCoach,
  onOpenPayday,
}: HeaderBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[var(--pf-border)] bg-[var(--pf-canvas)]/85 backdrop-blur-xl safe-top">
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-3">
        {/* Left: App Icon + PaydayFlow + Live Sync Status */}
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-sm shadow-emerald-600/20">
            <svg viewBox="0 0 32 32" className="h-5 w-5" aria-hidden="true">
              <path
                d="M6 20c3.5-5.5 7-8 10.5-8 2.8 0 4.8 1.6 6.8 1.6 2 0 3.7-1.4 5.2-4"
                fill="none"
                stroke="#FFFFFF"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="26.5" cy="9.5" r="2.2" fill="#FDE68A" />
            </svg>
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="truncate text-[15px] font-bold tracking-tight text-[var(--pf-text)]">
                PaydayFlow
              </span>
            </div>
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--pf-muted)]">
              <span className="relative flex h-2 w-2 shrink-0">
                {!syncError && (
                  <span
                    className={`absolute inline-flex h-full w-full rounded-full opacity-75 ${
                      isSyncing ? "animate-ping bg-amber-400" : "animate-ping bg-emerald-400"
                    }`}
                  />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    syncError
                      ? "bg-red-500"
                      : isSyncing
                      ? "bg-amber-500"
                      : "bg-emerald-500"
                  }`}
                />
              </span>
              <span className="truncate">
                {syncError ? "Sync retry needed" : formatSyncTime(lastSyncedAt, isDemoMode)}
              </span>
              <button
                type="button"
                onClick={onRefresh}
                aria-label="Sync with Google Sheet now"
                className="ml-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full text-[var(--pf-muted)] transition hover:bg-slate-200/60 hover:text-[var(--pf-text)] dark:hover:bg-slate-800"
              >
                <RefreshCw className={`h-3 w-3 ${isSyncing ? "animate-spin text-emerald-500" : ""}`} />
              </button>
            </div>
          </div>
        </div>

        {/* Right: Ask AI pill + Amber Payday! pill */}
        <div className="flex shrink-0 items-center gap-2">
          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={onOpenCoach}
            className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-1.5 text-xs font-semibold text-[var(--pf-text)] shadow-xs transition hover:border-emerald-500/40"
          >
            <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
            <span>Ask AI</span>
          </motion.button>

          <motion.button
            whileTap={{ scale: 0.95 }}
            type="button"
            onClick={onOpenPayday}
            className="inline-flex items-center gap-1 rounded-full bg-amber-400/90 px-3 py-1.5 text-xs font-bold text-amber-950 shadow-xs shadow-amber-500/20 transition hover:bg-amber-400"
          >
            <Zap className="h-3.5 w-3.5 fill-amber-950" />
            <span>Payday!</span>
          </motion.button>
        </div>
      </div>
    </header>
  );
}
