"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import { ChevronLeft, ChevronRight, Landmark, PiggyBank, TrendingUp } from "lucide-react";
import { computeCategoryBreakdown, formatCurrency } from "@/lib/moneyCoach";
import { MasterPeriodMode, MonthlySnapshot, UserConfig } from "@/types/finance";

interface MonthlyTabProps {
  snapshot: MonthlySnapshot;
  config: UserConfig;
  periodMode: MasterPeriodMode;
  onSwitchMonth: (tabName: string) => void;
  onChangePeriodMode: (mode: MasterPeriodMode) => void;
}

const CATEGORY_COLORS: Record<string, string> = {
  "Fixed Liabilities": "bg-slate-600",
  "Food & Groceries": "bg-emerald-500",
  "Transport & Fuel": "bg-sky-500",
  Shopping: "bg-amber-500",
  Entertainment: "bg-purple-500",
  Health: "bg-rose-500",
  "Variable Expenses": "bg-teal-500",
};

export function MonthlyTab({
  snapshot,
  config,
  periodMode,
  onSwitchMonth,
  onChangePeriodMode,
}: MonthlyTabProps) {
  const sym = config.currencySymbol || "₹";
  const [selectedCat, setSelectedCat] = useState<string | null>(null);

  const tabs = snapshot.availableTabs.length > 0 ? snapshot.availableTabs : [snapshot.tabName];
  const currentIdx = Math.max(0, tabs.indexOf(snapshot.tabName));
  const hasPrev = currentIdx < tabs.length - 1;
  const hasNext = currentIdx > 0;

  const spendingPct = config.buckets.house + config.buckets.travel + config.buckets.guiltFree;
  const savingsPct = config.buckets.investment + config.buckets.savings;
  const breakdown = computeCategoryBreakdown(snapshot.transactions);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* Month Switcher & Filter Mode Pill */}
      <div className="bento-card flex flex-wrap items-center justify-between gap-3 p-3.5 sm:px-5">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!hasPrev}
            onClick={() => hasPrev && onSwitchMonth(tabs[currentIdx + 1])}
            aria-label="Previous month"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] text-[var(--pf-text)] transition hover:border-emerald-500/40 disabled:opacity-35"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>

          <span className="min-w-[96px] text-center text-sm font-extrabold text-[var(--pf-text)]">
            {snapshot.tabName}
          </span>

          <button
            type="button"
            disabled={!hasNext}
            onClick={() => hasNext && onSwitchMonth(tabs[currentIdx - 1])}
            aria-label="Next month"
            className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] text-[var(--pf-text)] transition hover:border-emerald-500/40 disabled:opacity-35"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>

        <div className="inline-flex rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-0.5">
          {(["Single Month", "Overall", "Single Year"] as MasterPeriodMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => onChangePeriodMode(mode)}
              className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold transition ${
                periodMode === mode
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "text-[var(--pf-muted)] hover:text-[var(--pf-text)]"
              }`}
            >
              {mode}
            </button>
          ))}
        </div>
      </div>

      {/* 2x2 Overview Tiles */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bento-card p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
            Monthly Income
          </span>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--pf-text)]">
            {formatCurrency(snapshot.summary.totalIncome, sym)}
          </p>
        </div>
        <div className="bento-card p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
            Operating Spend
          </span>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-[var(--pf-text)]">
            {formatCurrency(snapshot.summary.totalOperatingSpend, sym)}
          </p>
        </div>
        <div className="bento-card p-4">
          <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
            Net Investments
          </span>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
            {formatCurrency(snapshot.summary.netInvestments, sym)}
          </p>
        </div>
        <div className="bento-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
              Save & Invest Rate
            </span>
            <TrendingUp className="h-3.5 w-3.5 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
            {Math.round(snapshot.summary.saveInvestRate * 10) / 10}%
          </p>
        </div>
      </div>

      {/* 5-Bucket Payday Plan Progress Tiles */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">5-Bucket Payday Plan</h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Distributable Fund: {formatCurrency(snapshot.paydaySummary.finalAllocationFund, sym)}
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
            {snapshot.verificationStatus}
          </span>
        </div>

        <div className="mt-4 space-y-3.5">
          {snapshot.buckets.map((bucket) => {
            const pctUsed =
              bucket.allocated > 0
                ? Math.min(100, Math.round((bucket.spent / bucket.allocated) * 100))
                : 0;
            const isOver = bucket.spent > bucket.allocated && bucket.allocated > 0;
            return (
              <div key={bucket.key}>
                <div className="flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="font-bold text-[var(--pf-text)]">
                      {bucket.label} ({bucket.percentage}%)
                    </span>
                    <span className="rounded-md bg-[var(--pf-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--pf-muted)]">
                      → {bucket.targetBank}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums text-[var(--pf-text)]">
                    {formatCurrency(bucket.spent, sym)} / {formatCurrency(bucket.allocated, sym)}
                  </span>
                </div>
                <div className="mt-1.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isOver
                        ? "bg-red-500"
                        : bucket.isSavingsSide
                        ? "bg-emerald-500"
                        : "bg-emerald-600/80"
                    }`}
                    style={{ width: `${pctUsed}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {/* 2 Bold Transfer Summary Tiles */}
        <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-[var(--pf-muted)]">
              <Landmark className="h-4 w-4 text-slate-500" />
              <span>Spending Bank Total ({spendingPct}%)</span>
            </div>
            <p className="mt-1.5 text-xl font-extrabold tabular-nums text-[var(--pf-text)]">
              {formatCurrency(snapshot.paydaySummary.spendingBankTotal, sym)}
            </p>
            <p className="mt-0.5 text-[11px] text-[var(--pf-muted)]">
              Target: {snapshot.paydaySummary.spendingBankLabel || config.spendingBankName || "Spending Bank"}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-500/25 bg-emerald-500/8 p-4">
            <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-400">
              <PiggyBank className="h-4 w-4" />
              <span>Savings / RD Bank Total ({savingsPct}%)</span>
            </div>
            <p className="mt-1.5 text-xl font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
              {formatCurrency(snapshot.paydaySummary.savingsBankTotal, sym)}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-700/75 dark:text-emerald-400/75">
              Target: {snapshot.paydaySummary.savingsBankLabel || config.salaryBankName || "Savings / RD Bank"}
            </p>
          </div>
        </div>
      </div>

      {/* Category Breakdown Tile */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">Operating Category Breakdown</h2>
            <p className="text-xs text-[var(--pf-muted)]">Tap a category bar to inspect share</p>
          </div>
          {selectedCat && (
            <button
              type="button"
              onClick={() => setSelectedCat(null)}
              className="text-xs font-semibold text-emerald-600"
            >
              Reset
            </button>
          )}
        </div>

        <div className="mt-4 space-y-3">
          {breakdown.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--pf-muted)]">
              No operating spend recorded yet.
            </p>
          ) : (
            breakdown.map((item) => {
              const active = selectedCat === item.category;
              return (
                <button
                  key={item.category}
                  type="button"
                  onClick={() => setSelectedCat(active ? null : item.category)}
                  className={`block w-full rounded-xl p-2 text-left transition ${
                    active ? "bg-[var(--pf-subtle)] ring-1 ring-emerald-500/40" : "hover:bg-[var(--pf-subtle)]"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[var(--pf-text)]">{item.category}</span>
                    <span className="font-bold tabular-nums text-[var(--pf-text)]">
                      {formatCurrency(item.amount, sym)} ({item.percentage}%)
                    </span>
                  </div>
                  <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className={`h-full rounded-full ${CATEGORY_COLORS[item.category] || "bg-emerald-500"}`}
                      style={{ width: `${Math.max(4, item.percentage)}%` }}
                    />
                  </div>
                </button>
              );
            })
          )}
        </div>
      </div>
    </motion.div>
  );
}
