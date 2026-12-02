"use client";

import { useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowDownLeft, ArrowUpRight, CreditCard, Pencil, Search, Trash2, X } from "lucide-react";
import { formatCurrency } from "@/lib/moneyCoach";
import {
  ALL_CATEGORIES,
  MonthlySnapshot,
  PAYMENT_MODES,
  TransactionCategory,
  TransactionRow,
  TransactionType,
  UserConfig,
} from "@/types/finance";

interface WeeklyTabProps {
  snapshot: MonthlySnapshot;
  config: UserConfig;
  onUpdateCategory: (rowIndex: number, category: TransactionCategory) => Promise<void>;
  onEditTransaction: (
    rowIndex: number,
    updated: Omit<TransactionRow, "rowIndex">
  ) => Promise<void>;
  onDeleteTransaction: (rowIndex: number) => Promise<void>;
}

export function WeeklyTab({
  snapshot,
  config,
  onUpdateCategory,
  onEditTransaction,
  onDeleteTransaction,
}: WeeklyTabProps) {
  const sym = config.currencySymbol || "₹";
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"All" | "Debit" | "Credit" | "Debit Card">("All");
  const [editingTx, setEditingTx] = useState<TransactionRow | null>(null);

  const debitCardSpent = useMemo(
    () =>
      snapshot.transactions
        .filter((t) => t.type === "Debit" && t.mode === "Debit Card")
        .reduce((s, t) => s + t.amount, 0),
    [snapshot.transactions]
  );

  const filteredTx = useMemo(() => {
    const q = search.trim().toLowerCase();
    return snapshot.transactions.filter((tx) => {
      if (typeFilter === "Debit Card") {
        if (tx.mode !== "Debit Card") return false;
      } else if (typeFilter !== "All" && tx.type !== typeFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx.merchant.toLowerCase().includes(q) ||
        tx.category.toLowerCase().includes(q) ||
        tx.bank.toLowerCase().includes(q) ||
        tx.mode.toLowerCase().includes(q)
      );
    });
  }, [search, snapshot.transactions, typeFilter]);

  const activeCreditFacilities = snapshot.creditFacilities.filter(
    (c) => c.limit > 0 || c.spent > 0
  );
  const creditDues = snapshot.bills.filter((b) => b.isCreditDue && b.amount > 0);

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 28 }}
      className="space-y-4"
    >
      {/* 3-Column Summary Tiles */}
      <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
        <div className="bento-card p-3.5 sm:p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Income
          </span>
          <p className="mt-1.5 truncate text-base font-extrabold tabular-nums text-[var(--pf-text)] sm:text-xl">
            {formatCurrency(snapshot.summary.totalIncome, sym)}
          </p>
        </div>
        <div className="bento-card p-3.5 sm:p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-red-500">
            Spent
          </span>
          <p className="mt-1.5 truncate text-base font-extrabold tabular-nums text-[var(--pf-text)] sm:text-xl">
            {formatCurrency(snapshot.summary.totalOperatingSpend, sym)}
          </p>
        </div>
        <div className="bento-card p-3.5 sm:p-4">
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
            Net Saved
          </span>
          <p className="mt-1.5 truncate text-base font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400 sm:text-xl">
            {formatCurrency(snapshot.summary.netInvestments + Math.max(0, snapshot.summary.netCashSurplus), sym)}
          </p>
        </div>
      </div>

      {/* Bills & Credit Dues + Credit Utilization Tiles */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">Bills & Credit Dues</h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Live utilization vs 30% healthy credit benchmark
            </p>
          </div>
          <CreditCard className="h-4 w-4 text-[var(--pf-muted)]" />
        </div>

        {creditDues.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-2">
            {creditDues.map((due) => (
              <div
                key={due.label}
                className="flex items-center gap-2 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-1.5 text-xs"
              >
                <span className="font-semibold text-[var(--pf-text)]">{due.label}:</span>
                <span className="font-bold tabular-nums">{formatCurrency(due.amount, sym)}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    due.status === "Paid"
                      ? "bg-emerald-500/15 text-emerald-600"
                      : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                  }`}
                >
                  {due.status}
                </span>
              </div>
            ))}
          </div>
        )}

        <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          {activeCreditFacilities.map((card) => {
            const pct = Math.min(100, Math.max(0, card.utilization));
            const isHealthy = pct <= 30;
            return (
              <div
                key={card.name}
                className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-xs font-bold text-[var(--pf-text)]">
                    {card.name}
                  </span>
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold tabular-nums ${
                      isHealthy
                        ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                        : pct > 60
                        ? "bg-red-500/15 text-red-500"
                        : "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                    }`}
                  >
                    {Math.round(pct)}%
                  </span>
                </div>

                {/* Progress Bar with 30% benchmark marker */}
                <div className="relative mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${
                      isHealthy ? "bg-emerald-500" : pct > 60 ? "bg-red-500" : "bg-amber-500"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  <div
                    title="30% Healthy Benchmark"
                    className="absolute top-0 bottom-0 left-[30%] w-0.5 bg-slate-500/60"
                  />
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] text-[var(--pf-muted)]">
                  <span className="tabular-nums">Spent {formatCurrency(card.spent, sym)}</span>
                  <span className="font-semibold tabular-nums text-[var(--pf-text)]">
                    Avail {formatCurrency(card.available, sym)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Recent Transactions Feed with inline Column D category editing */}
      <div className="bento-card p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-sm font-bold text-[var(--pf-text)]">Recent Transactions</h2>
            <p className="text-xs text-[var(--pf-muted)]">
              Tap pencil to edit any field • Debit Card spend: <strong className="tabular-nums text-[var(--pf-text)]">{formatCurrency(debitCardSpent, sym)}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 sm:w-44">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--pf-muted)]" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search merchant..."
                className="w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] py-1.5 pl-8 pr-3 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
              />
            </div>

            <div className="inline-flex rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-0.5">
              {(["All", "Debit", "Credit", "Debit Card"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`rounded-lg px-2 py-1 text-[11px] font-semibold transition ${
                    typeFilter === t
                      ? "bg-[var(--pf-surface)] text-[var(--pf-text)] shadow-xs"
                      : "text-[var(--pf-muted)]"
                  }`}
                >
                  {t === "Debit Card" ? "DC" : t}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-3 divide-y divide-[var(--pf-border)]">
          {filteredTx.length === 0 ? (
            <p className="py-6 text-center text-xs text-[var(--pf-muted)]">
              No matching transactions found.
            </p>
          ) : (
            filteredTx.map((tx) => (
              <div
                key={`${tx.rowIndex}-${tx.date}-${tx.merchant}`}
                className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-1"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      tx.type === "Credit"
                        ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400"
                        : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                    }`}
                  >
                    {tx.type === "Credit" ? (
                      <ArrowDownLeft className="h-4 w-4" />
                    ) : (
                      <ArrowUpRight className="h-4 w-4" />
                    )}
                  </span>

                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-[var(--pf-text)]">
                      {tx.merchant || "Transaction"}
                    </p>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--pf-muted)]">
                      <span className="tabular-nums">{tx.date}</span>
                      <span>•</span>
                      <span className="truncate">{tx.bank}</span>
                      <span>•</span>
                      <span>{tx.mode}</span>
                    </div>
                  </div>
                </div>

                <div className="flex shrink-0 flex-col items-end gap-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`text-sm font-bold tabular-nums ${
                        tx.type === "Credit"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-[var(--pf-text)]"
                      }`}
                    >
                      {tx.type === "Credit" ? "+" : "-"}
                      {formatCurrency(tx.amount, sym)}
                    </span>
                    <button
                      type="button"
                      onClick={() => setEditingTx({ ...tx })}
                      aria-label={`Edit ${tx.merchant}`}
                      className="flex h-6 w-6 items-center justify-center rounded-lg text-[var(--pf-muted)] transition hover:bg-[var(--pf-subtle)] hover:text-[var(--pf-text)]"
                    >
                      <Pencil className="h-3 w-3" />
                    </button>
                  </div>

                  <select
                    aria-label={`Category for ${tx.merchant}`}
                    value={tx.category}
                    onChange={(e) =>
                      onUpdateCategory(tx.rowIndex, e.target.value as TransactionCategory)
                    }
                    className="max-w-[145px] cursor-pointer truncate rounded-full border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2 py-0.5 text-[10px] font-semibold text-[var(--pf-muted)] focus:border-emerald-500 focus:outline-none"
                  >
                    {ALL_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Inline Full Transaction Editor Modal */}
      <AnimatePresence>
        {editingTx && (
          <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setEditingTx(null)}
              className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            />

            <motion.form
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              onSubmit={async (e) => {
                e.preventDefault();
                await onEditTransaction(editingTx.rowIndex, {
                  date: editingTx.date,
                  bank: editingTx.bank,
                  type: editingTx.type,
                  category: editingTx.category,
                  merchant: editingTx.merchant,
                  amount: Number(editingTx.amount) || 0,
                  mode: editingTx.mode,
                  rawSms: editingTx.rawSms,
                });
                setEditingTx(null);
              }}
              className="relative z-10 w-full max-w-md space-y-3 rounded-t-3xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-5 shadow-2xl sm:rounded-3xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-extrabold text-[var(--pf-text)]">
                  Edit Transaction (Row {editingTx.rowIndex})
                </h3>
                <button
                  type="button"
                  onClick={() => setEditingTx(null)}
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">Date</label>
                  <input
                    type="date"
                    value={editingTx.date}
                    onChange={(e) => setEditingTx({ ...editingTx, date: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">Type</label>
                  <select
                    value={editingTx.type}
                    onChange={(e) =>
                      setEditingTx({ ...editingTx, type: e.target.value as TransactionType })
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                  >
                    <option value="Debit">Debit</option>
                    <option value="Credit">Credit</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="text-[10px] font-bold text-[var(--pf-muted)]">Merchant / Note</label>
                <input
                  type="text"
                  value={editingTx.merchant}
                  onChange={(e) => setEditingTx({ ...editingTx, merchant: e.target.value })}
                  className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                    Amount ({sym})
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={editingTx.amount}
                    onChange={(e) =>
                      setEditingTx({ ...editingTx, amount: parseFloat(e.target.value) || 0 })
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs font-bold tabular-nums text-[var(--pf-text)]"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">Bank / Card</label>
                  <input
                    type="text"
                    value={editingTx.bank}
                    onChange={(e) => setEditingTx({ ...editingTx, bank: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">Category</label>
                  <select
                    value={editingTx.category}
                    onChange={(e) =>
                      setEditingTx({
                        ...editingTx,
                        category: e.target.value as TransactionCategory,
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                  >
                    {ALL_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-[var(--pf-muted)]">Mode</label>
                  <select
                    value={editingTx.mode}
                    onChange={(e) => setEditingTx({ ...editingTx, mode: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs text-[var(--pf-text)]"
                  >
                    {PAYMENT_MODES.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onDeleteTransaction(editingTx.rowIndex);
                    setEditingTx(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-xl bg-red-500/12 px-3.5 py-2 text-xs font-bold text-red-600 hover:bg-red-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Delete</span>
                </button>

                <button
                  type="submit"
                  className="rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500"
                >
                  Save to Sheet
                </button>
              </div>
            </motion.form>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
