"use client";

import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Landmark, PiggyBank, X, Zap } from "lucide-react";
import { formatCurrency } from "@/lib/moneyCoach";
import { MonthlySnapshot, UserConfig } from "@/types/finance";

interface PaydayModalProps {
  open: boolean;
  onClose: () => void;
  snapshot: MonthlySnapshot;
  config: UserConfig;
}

export function PaydayModal({ open, onClose, snapshot, config }: PaydayModalProps) {
  const sym = config.currencySymbol || "₹";
  const p = snapshot.paydaySummary;
  const spendingPct = config.buckets.house + config.buckets.travel + config.buckets.guiltFree;
  const savingsPct = config.buckets.investment + config.buckets.savings;

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
          />

          <motion.div
            initial={{ opacity: 0, y: 40, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 40, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="relative z-10 max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400 text-amber-950">
                  <Zap className="h-4 w-4 fill-amber-950" />
                </span>
                <div>
                  <h2 className="text-base font-extrabold text-[var(--pf-text)]">
                    Payday Mode!
                  </h2>
                  <p className="text-xs text-[var(--pf-muted)]">
                    {snapshot.tabName} Allocation Breakdown
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Payday Mode"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--pf-subtle)] text-[var(--pf-muted)] hover:text-[var(--pf-text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Waterfall Equation */}
            <div className="mt-4 space-y-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-[var(--pf-muted)]">Opening Balance</span>
                <span className="font-bold tabular-nums">{formatCurrency(p.openingBalance, sym)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--pf-muted)]">+ Monthly Salary</span>
                <span className="font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                  +{formatCurrency(p.salary, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--pf-border)] pt-2">
                <span className="font-semibold text-[var(--pf-text)]">= Total Available</span>
                <span className="font-extrabold tabular-nums">{formatCurrency(p.totalAvailable, sym)}</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--pf-muted)]">− Recurring & Credit Dues</span>
                <span className="font-bold tabular-nums text-red-500">
                  −{formatCurrency(p.totalRecurringAndDebts, sym)}
                </span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-amber-300/80 bg-amber-100 px-3 py-2.5 dark:border-amber-500/40 dark:bg-amber-500/20">
                <span className="font-extrabold text-amber-950 dark:text-amber-200">
                  Final Distributable Fund
                </span>
                <span className="text-lg font-extrabold tabular-nums text-amber-950 dark:text-amber-100">
                  {formatCurrency(p.finalAllocationFund, sym)}
                </span>
              </div>
            </div>

            {/* 5-Bucket Split */}
            <div className="mt-4">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--pf-muted)]">
                5-Bucket Split
              </h3>
              <div className="mt-2 space-y-2">
                {snapshot.buckets.map((b) => (
                  <div
                    key={b.key}
                    className="flex items-center justify-between rounded-xl border border-[var(--pf-border)] px-3.5 py-2.5 text-xs"
                  >
                    <div>
                      <span className="font-bold text-[var(--pf-text)]">
                        {b.label} ({b.percentage}%)
                      </span>
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-[var(--pf-muted)]">
                        <ArrowRight className="h-2.5 w-2.5" />
                        <span>{b.targetBank}</span>
                      </div>
                    </div>
                    <span className="text-sm font-extrabold tabular-nums text-[var(--pf-text)]">
                      {formatCurrency(b.allocated, sym)}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Transfer Totals */}
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <div className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--pf-muted)]">
                  <Landmark className="h-3.5 w-3.5" />
                  <span>Spending ({spendingPct}%)</span>
                </div>
                <p className="mt-1 text-base font-extrabold tabular-nums text-[var(--pf-text)]">
                  {formatCurrency(p.spendingBankTotal, sym)}
                </p>
                <p className="truncate text-[10px] text-[var(--pf-muted)]">
                  {p.spendingBankLabel || config.spendingBankName}
                </p>
              </div>

              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-3.5">
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                  <PiggyBank className="h-3.5 w-3.5" />
                  <span>Savings / RD ({savingsPct}%)</span>
                </div>
                <p className="mt-1 text-base font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                  {formatCurrency(p.savingsBankTotal, sym)}
                </p>
                <p className="truncate text-[10px] text-emerald-700/80 dark:text-emerald-400/80">
                  {p.savingsBankLabel || config.salaryBankName}
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
