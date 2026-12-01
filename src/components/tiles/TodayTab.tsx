"use client";

import { useState } from "react";
import { motion } from "framer-motion";
import {
  CheckCircle2,
  Clock,
  CreditCard,
  Flame,
  IndianRupee,
  Plus,
  ShieldCheck,
  TrendingDown,
  Wallet,
} from "lucide-react";
import { computeDailySafeBudget, formatCurrency, getDaysLeftInMonth } from "@/lib/moneyCoach";
import {
  MonthlySnapshot,
  TransactionType,
  UserConfig,
} from "@/types/finance";

interface TodayTabProps {
  snapshot: MonthlySnapshot;
  config: UserConfig;
  streakDays: number;
  dailyChecks: Record<string, boolean>;
  onLogEntry: (input: {
    note: string;
    amount: number;
    entryKind: TransactionType | "Card";
    bankOverride?: string;
  }) => Promise<void>;
  onRecordBudgetCheck: (stayedOnBudget: boolean) => void;
}

export function TodayTab({
  snapshot,
  config,
  streakDays,
  dailyChecks,
  onLogEntry,
  onRecordBudgetCheck,
}: TodayTabProps) {
  const sym = config.currencySymbol || "₹";
  const todayIso = new Date().toISOString().slice(0, 10);

  const [note, setNote] = useState("");
  const [amountStr, setAmountStr] = useState("");
  const [entryKind, setEntryKind] = useState<TransactionType | "Card">("Debit");
  const enabledCards = config.creditFacilities.filter((f) => f.enabled);
  const [selectedCard, setSelectedCard] = useState(enabledCards[0]?.name || "");
  const [justLogged, setJustLogged] = useState(false);

  const spentToday = snapshot.transactions
    .filter(
      (t) =>
        t.date === todayIso &&
        t.type === "Debit" &&
        t.category !== "Internal Transfer" &&
        t.category !== "RD / SIP / Investments"
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const dailySafeBudget = computeDailySafeBudget(snapshot, config);
  const daysLeft = getDaysLeftInMonth();
  const todayCheck = dailyChecks[todayIso];

  const activeBills = snapshot.bills.filter((b) => b.amount > 0);
  const paidCount = activeBills.filter((b) => b.status === "Paid").length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseFloat(amountStr.replace(/[^0-9.]/g, ""));
    if (!note.trim() || !numeric || numeric <= 0) return;

    await onLogEntry({
      note: note.trim(),
      amount: numeric,
      entryKind,
      bankOverride: entryKind === "Card" ? selectedCard : undefined,
    });

    setNote("");
    setAmountStr("");
    setJustLogged(true);
    setTimeout(() => setJustLogged(false), 1800);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* 2x2 Bento KPI Tiles */}
      <div className="grid grid-cols-2 gap-3">
        <div className="bento-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
              Live Bank Balance
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <Wallet className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--pf-text)] sm:text-[26px]">
            {formatCurrency(snapshot.summary.currentBankBalance, sym)}
          </p>
          <p className="mt-1 text-[11px] font-medium text-[var(--pf-muted)]">
            Active tab: {snapshot.tabName}
          </p>
        </div>

        <div className="bento-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
              Spent Today
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-red-500/12 text-red-500">
              <TrendingDown className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--pf-text)] sm:text-[26px]">
            {formatCurrency(spentToday, sym)}
          </p>
          <p className="mt-1 text-[11px] font-medium text-[var(--pf-muted)]">
            {spentToday <= dailySafeBudget ? "Within daily safe limit" : "Above daily pace"}
          </p>
        </div>

        <div className="bento-card p-4">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
              Daily Safe Budget
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-[26px]">
            {formatCurrency(dailySafeBudget, sym)}
          </p>
          <p className="mt-1 text-[11px] font-medium text-[var(--pf-muted)]">
            {daysLeft} days left in cycle
          </p>
        </div>

        <div className="bento-card bg-gradient-to-br from-amber-50/90 to-white p-4 dark:from-amber-950/25 dark:to-[var(--pf-surface)]">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400">
              Logging Streak
            </span>
            <span className="flex h-7 w-7 items-center justify-center rounded-xl bg-amber-400/25 text-amber-600 dark:text-amber-300">
              <Flame className="h-3.5 w-3.5 fill-amber-500" />
            </span>
          </div>
          <p className="mt-2 text-2xl font-extrabold tracking-tight tabular-nums text-[var(--pf-text)] sm:text-[26px]">
            {streakDays} {streakDays === 1 ? "Day" : "Days"}
          </p>
          <p className="mt-1 text-[11px] font-medium text-amber-700/80 dark:text-amber-400/80">
            {streakDays >= 5 ? "Momentum locked in!" : "Log daily to build streak"}
          </p>
        </div>
      </div>

      {/* Quick Spend / Income Tile */}
      <form onSubmit={handleSubmit} className="bento-card p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">Quick Spend / Income</h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Instant optimistic sync directly to {snapshot.tabName}
            </p>
          </div>

          <div className="inline-flex rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-0.5">
            {(["Debit", "Credit", "Card"] as const).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => setEntryKind(kind)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
                  entryKind === kind
                    ? kind === "Credit"
                      ? "bg-emerald-600 text-white shadow-xs"
                      : kind === "Card"
                      ? "bg-amber-500 text-amber-950 shadow-xs"
                      : "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "text-[var(--pf-muted)] hover:text-[var(--pf-text)]"
                }`}
              >
                {kind}
              </button>
            ))}
          </div>
        </div>

        {entryKind === "Card" && enabledCards.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <CreditCard className="h-3.5 w-3.5 text-amber-500" />
            {enabledCards.map((card) => (
              <button
                key={card.id}
                type="button"
                onClick={() => setSelectedCard(card.name)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                  selectedCard === card.name
                    ? "bg-amber-100 text-amber-900 ring-1 ring-amber-400 dark:bg-amber-500/20 dark:text-amber-300"
                    : "bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
                }`}
              >
                {card.name}
              </button>
            ))}
          </div>
        )}

        <div className="mt-3 grid grid-cols-1 gap-2.5 sm:grid-cols-12">
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Note / Merchant (e.g. Swiggy lunch, +Refund)"
            className="sm:col-span-6 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3.5 py-2.5 text-sm text-[var(--pf-text)] placeholder:text-[var(--pf-muted)] focus:border-emerald-500 focus:outline-none"
          />
          <div className="relative sm:col-span-3">
            <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-[var(--pf-muted)]">
              {sym === "₹" ? <IndianRupee className="h-3.5 w-3.5" /> : sym}
            </span>
            <input
              type="number"
              inputMode="decimal"
              step="0.01"
              min="1"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              placeholder="Amount"
              className="w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] py-2.5 pl-8 pr-3 text-sm font-semibold tabular-nums text-[var(--pf-text)] placeholder:font-normal placeholder:text-[var(--pf-muted)] focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <motion.button
            whileTap={{ scale: 0.97 }}
            type="submit"
            className="sm:col-span-3 inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-bold text-white shadow-sm shadow-emerald-600/20 transition hover:bg-emerald-500"
          >
            {justLogged ? (
              <>
                <CheckCircle2 className="h-4 w-4" />
                <span>Logged!</span>
              </>
            ) : (
              <>
                <Plus className="h-4 w-4" />
                <span>Log Entry</span>
              </>
            )}
          </motion.button>
        </div>
      </form>

      {/* Priority Bills & Money Tasks Checklist Card */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">
              Priority Bills & Money Tasks
            </h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Synced from {snapshot.tabName} recurring & credit dues
            </p>
          </div>
          <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {paidCount}/{activeBills.length} Paid
          </span>
        </div>

        <div className="mt-3 divide-y divide-[var(--pf-border)]">
          {activeBills.length === 0 ? (
            <p className="py-4 text-center text-xs text-[var(--pf-muted)]">
              No recurring bills above {sym}0 configured for this month.
            </p>
          ) : (
            activeBills.map((bill) => (
              <div
                key={bill.label}
                className="flex items-center justify-between gap-3 py-2.5 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  {bill.status === "Paid" ? (
                    <CheckCircle2 className="h-4.5 w-4.5 shrink-0 text-emerald-500" />
                  ) : (
                    <Clock className="h-4.5 w-4.5 shrink-0 text-amber-500" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--pf-text)]">
                      {bill.label}
                    </p>
                    {bill.isCreditDue && (
                      <span className="text-[10px] font-medium text-[var(--pf-muted)]">
                        Linked from previous month
                      </span>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span className="text-sm font-bold tabular-nums text-[var(--pf-text)]">
                    {formatCurrency(bill.amount, sym)}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                      bill.status === "Paid"
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    }`}
                  >
                    {bill.status}
                  </span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Nighttime Daily Budget Check Tile */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--pf-muted)]">
              Nighttime Daily Budget Check
            </span>
            <p className="mt-0.5 text-sm font-bold text-[var(--pf-text)]">
              Did I stick to my daily budget today?
            </p>
          </div>

          <div className="flex items-center gap-2">
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => onRecordBudgetCheck(true)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                todayCheck === true
                  ? "bg-emerald-600 text-white shadow-xs"
                  : "border border-[var(--pf-border)] bg-[var(--pf-subtle)] text-[var(--pf-text)] hover:border-emerald-500/40"
              }`}
            >
              Yes!
            </motion.button>
            <motion.button
              whileTap={{ scale: 0.95 }}
              type="button"
              onClick={() => onRecordBudgetCheck(false)}
              className={`rounded-xl px-4 py-2 text-xs font-bold transition ${
                todayCheck === false
                  ? "bg-red-500 text-white shadow-xs"
                  : "border border-[var(--pf-border)] bg-[var(--pf-subtle)] text-[var(--pf-text)] hover:border-red-400/40"
              }`}
            >
              Not quite
            </motion.button>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
