"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Calendar, Check, Flame, Infinity as InfinityIcon, Pencil, Plus, Sparkles, TrendingUp, X } from "lucide-react";
import { formatCurrency } from "@/lib/moneyCoach";
import { MonthlySnapshot, PortfolioSummary, TransactionType, UserConfig } from "@/types/finance";

interface GoalsTabProps {
  portfolio: PortfolioSummary;
  snapshot: MonthlySnapshot;
  config: UserConfig;
  streakDays: number;
  dailyChecks: Record<string, boolean>;
  onLogSavings: (input: {
    note: string;
    amount: number;
    entryKind: TransactionType | "Card";
    categoryOverride: "RD / SIP / Investments";
    bankOverride?: string;
  }) => Promise<void>;
  onUpdateVehicleGoal: (idx: number, targetAmount: number, targetDate?: string) => void;
}

export function GoalsTab({
  portfolio,
  snapshot,
  config,
  streakDays,
  dailyChecks,
  onLogSavings,
  onUpdateVehicleGoal,
}: GoalsTabProps) {
  const sym = config.currencySymbol || "₹";
  const [quickVehicle, setQuickVehicle] = useState<string | null>(null);
  const [amountStr, setAmountStr] = useState("");
  const [savedToast, setSavedToast] = useState(false);

  const [editingGoalIdx, setEditingGoalIdx] = useState<number | null>(null);
  const [goalTargetInput, setGoalTargetInput] = useState("");
  const [goalDateInput, setGoalDateInput] = useState("");

  const handleAddSavings = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = parseFloat(amountStr.replace(/[^0-9.]/g, ""));
    if (!quickVehicle || !num || num <= 0) return;

    await onLogSavings({
      note: quickVehicle,
      amount: num,
      entryKind: "Debit",
      categoryOverride: "RD / SIP / Investments",
      bankOverride: config.salaryBankName,
    });

    setQuickVehicle(null);
    setAmountStr("");
    setSavedToast(true);
    setTimeout(() => setSavedToast(false), 1800);
  };

  // Build 28-day logging streak grid
  const txDates = new Set(
    snapshot.transactions
      .filter((t) => t.category !== "Balance Brought Forward" && t.date)
      .map((t) => t.date)
  );
  const calendarDays = Array.from({ length: 28 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (27 - i));
    const iso = d.toISOString().slice(0, 10);
    const active = txDates.has(iso) || dailyChecks[iso] !== undefined;
    return {
      iso,
      dayNum: d.getDate(),
      active,
      isToday: i === 27,
    };
  });

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* Total Active Portfolio Hero Tile */}
      <div className="bento-card overflow-hidden bg-gradient-to-br from-emerald-600 via-emerald-600 to-emerald-800 p-5 text-white shadow-lg shadow-emerald-600/15">
        <div className="flex items-start justify-between gap-3">
          <div>
            <span className="inline-flex items-center gap-1 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-emerald-50">
              <Sparkles className="h-3 w-3" />
              Total Active Portfolio
            </span>
            <p className="mt-2.5 text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">
              {formatCurrency(portfolio.totalCorpus, sym)}
            </p>
            <p className="mt-1 text-xs font-medium text-emerald-100">
              Opening Seed + All Active Months • +{formatCurrency(portfolio.monthlyTotalAdded, sym)} added this month
            </p>
          </div>
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-white/15">
            <TrendingUp className="h-5 w-5" />
          </span>
        </div>
      </div>

      {/* 3 Tracked Investment Vehicles */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {portfolio.vehicles.map((vehicle, idx) => {
          const allVehicleConfigs = [
            ...config.investmentVehicles,
            ...(config.extraVehicles || []),
          ];
          const liveTarget = allVehicleConfigs[idx]?.targetAmount ?? vehicle.targetAmount;
          const liveTargetDate = allVehicleConfigs[idx]?.targetDate ?? vehicle.targetDate;
          const vehicleType = allVehicleConfigs[idx]?.vehicleType ?? vehicle.vehicleType ?? "RD";
          const hasTarget = liveTarget > 0;
          const pct = hasTarget
            ? Math.min(100, Math.round((vehicle.totalCorpus / liveTarget) * 100))
            : 0;
          return (
            <div key={`${vehicle.name}-${idx}`} className="bento-card flex flex-col justify-between p-4">
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="inline-block rounded-md bg-[var(--pf-subtle)] px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-[var(--pf-muted)]">
                      {vehicleType}
                    </span>
                    <h3 className="mt-1 text-sm font-bold leading-snug text-[var(--pf-text)]">
                      {vehicle.name}
                    </h3>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <span className="rounded-full bg-emerald-500/12 px-2 py-0.5 text-[10px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
                      +{formatCurrency(vehicle.monthlyAdded, sym)}/mo
                    </span>
                    <button
                      type="button"
                      aria-label={`Edit goal for ${vehicle.name}`}
                      onClick={() => {
                        setEditingGoalIdx(idx);
                        setGoalTargetInput(String(liveTarget || 0));
                        setGoalDateInput(liveTargetDate || "");
                      }}
                      className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--pf-muted)] hover:bg-[var(--pf-subtle)] hover:text-[var(--pf-text)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>
                </div>

                <p className="mt-2 text-xl font-extrabold tabular-nums text-[var(--pf-text)]">
                  {formatCurrency(vehicle.totalCorpus, sym)}
                </p>
                <p className="mt-0.5 text-[11px] text-[var(--pf-muted)]">
                  Seed {formatCurrency(vehicle.openingCorpus, sym)}
                  {hasTarget
                    ? ` • Goal ${formatCurrency(liveTarget, sym)} (${pct}%)`
                    : " • Ongoing (No goal cap)"}
                </p>

                {liveTargetDate && (
                  <p className="mt-1 inline-flex items-center gap-1 rounded-md bg-[var(--pf-subtle)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--pf-muted)]">
                    <Calendar className="h-3 w-3" />
                    <span>Target Date: {liveTargetDate}</span>
                  </p>
                )}

                {hasTarget ? (
                  <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                    <div
                      className="h-full rounded-full bg-emerald-500 transition-all duration-500"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                ) : (
                  <div className="mt-3 flex items-center gap-1.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    <InfinityIcon className="h-3.5 w-3.5" />
                    <span>Open-ended compounding SIP / Fund</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setQuickVehicle(vehicle.name)}
                className="mt-3.5 inline-flex w-full items-center justify-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] py-2 text-xs font-bold text-[var(--pf-text)] transition hover:border-emerald-500/50 hover:text-emerald-600"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Add Savings</span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Edit Vehicle Goal Modal */}
      <AnimatePresence>
        {editingGoalIdx !== null && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingGoalIdx(null)}
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            />
            <motion.form
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 30 }}
              onSubmit={(e) => {
                e.preventDefault();
                const amt = Math.max(0, parseFloat(goalTargetInput) || 0);
                onUpdateVehicleGoal(editingGoalIdx, amt, goalDateInput.trim() || undefined);
                setEditingGoalIdx(null);
              }}
              className="relative z-10 w-full max-w-sm space-y-3 rounded-t-3xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-5 shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[var(--pf-text)]">
                  Edit Goal — {portfolio.vehicles[editingGoalIdx]?.name}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingGoalIdx(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div>
                <label className="text-[11px] font-bold text-[var(--pf-muted)]">
                  Target Goal Amount ({sym}) — set 0 for Ongoing
                </label>
                <input
                  type="number"
                  min={0}
                  value={goalTargetInput}
                  onChange={(e) => setGoalTargetInput(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-[var(--pf-text)]"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-[var(--pf-muted)]">
                  Optional Target End Date
                </label>
                <input
                  type="date"
                  value={goalDateInput}
                  onChange={(e) => setGoalDateInput(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditingGoalIdx(null)}
                  className="rounded-xl border border-[var(--pf-border)] px-3.5 py-2 text-xs font-bold text-[var(--pf-muted)]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Save Goal
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>

      {/* Inline Quick Add Savings Drawer */}
      {(quickVehicle || savedToast) && (
        <motion.form
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          onSubmit={handleAddSavings}
          className="bento-card border-emerald-500/40 p-4"
        >
          {savedToast ? (
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-600">
              <Check className="h-4 w-4" />
              <span>Contribution logged to RD / SIP / Investments!</span>
            </div>
          ) : (
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <span className="text-xs font-bold text-[var(--pf-text)]">
                Add to {quickVehicle}:
              </span>
              <input
                type="number"
                inputMode="decimal"
                min="1"
                autoFocus
                value={amountStr}
                onChange={(e) => setAmountStr(e.target.value)}
                placeholder={`Amount (${sym})`}
                className="flex-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm font-semibold tabular-nums text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setQuickVehicle(null)}
                  className="rounded-xl border border-[var(--pf-border)] px-3 py-2 text-xs font-semibold text-[var(--pf-muted)]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </motion.form>
      )}

      {/* Logging Streak Calendar Grid Tile */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">28-Day Logging Consistency</h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Every highlighted flame tile marks a logged day or nightly budget check
            </p>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-1 text-xs font-bold text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
            <Flame className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
            {streakDays}d streak
          </span>
        </div>

        <div className="mt-4 grid grid-cols-7 gap-2">
          {calendarDays.map((day) => (
            <div
              key={day.iso}
              title={day.iso}
              className={`flex aspect-square flex-col items-center justify-center rounded-xl border text-[11px] font-bold tabular-nums transition ${
                day.active
                  ? "border-amber-300 bg-amber-100/90 text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/20 dark:text-amber-200"
                  : "border-[var(--pf-border)] bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
              } ${day.isToday ? "ring-2 ring-emerald-500/60" : ""}`}
            >
              {day.active ? (
                <Flame className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
              ) : (
                <span className="h-1.5 w-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
              )}
              <span className="mt-0.5 text-[10px]">{day.dayNum}</span>
            </div>
          ))}
        </div>
      </div>
    </motion.div>
  );
}
