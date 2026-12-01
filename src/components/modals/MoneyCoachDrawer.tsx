"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Send, Sparkles, X } from "lucide-react";
import {
  answerCoachQuery,
  CoachInsight,
  QUICK_COACH_CHIPS,
} from "@/lib/moneyCoach";
import {
  MasterPeriodMode,
  MonthlySnapshot,
  PortfolioSummary,
  UserConfig,
} from "@/types/finance";

interface MoneyCoachDrawerProps {
  open: boolean;
  onClose: () => void;
  snapshot: MonthlySnapshot;
  portfolio: PortfolioSummary;
  config: UserConfig;
  streakDays: number;
  periodMode: MasterPeriodMode;
}

export function MoneyCoachDrawer({
  open,
  onClose,
  snapshot,
  portfolio,
  config,
  streakDays,
  periodMode,
}: MoneyCoachDrawerProps) {
  const [question, setQuestion] = useState("");
  const [messages, setMessages] = useState<CoachInsight[]>(() => [
    answerCoachQuery("Daily safe budget left?", snapshot, portfolio, config, streakDays, periodMode),
  ]);

  const ask = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed) return;
    const reply = answerCoachQuery(
      trimmed,
      snapshot,
      portfolio,
      config,
      streakDays,
      periodMode
    );
    setMessages((prev) => [...prev, reply]);
    setQuestion("");
  };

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
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="relative z-10 flex max-h-[85dvh] w-full max-w-lg flex-col rounded-t-3xl border border-[var(--pf-border)] bg-[var(--pf-surface)] shadow-2xl sm:rounded-3xl"
          >
            {/* Drawer Header */}
            <div className="flex items-center justify-between border-b border-[var(--pf-border)] px-5 py-4">
              <div className="flex items-center gap-2">
                <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                  <Sparkles className="h-4 w-4" />
                </span>
                <div>
                  <h2 className="text-sm font-extrabold text-[var(--pf-text)]">
                    AI Money Coach
                  </h2>
                  <p className="text-[11px] text-[var(--pf-muted)]">
                    100% local & private • Zero API cost
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Money Coach"
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Quick Tap Chips */}
            <div className="flex gap-1.5 overflow-x-auto border-b border-[var(--pf-border)] px-4 py-2.5">
              {QUICK_COACH_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  onClick={() => ask(chip)}
                  className="shrink-0 rounded-full border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-1 text-[11px] font-semibold text-[var(--pf-text)] transition hover:border-emerald-500/50 hover:text-emerald-600"
                >
                  {chip}
                </button>
              ))}
            </div>

            {/* Insights Stream */}
            <div className="flex-1 space-y-3 overflow-y-auto p-4">
              {messages.map((msg) => (
                <div key={msg.id} className="space-y-2">
                  <div className="flex justify-end">
                    <span className="rounded-2xl rounded-tr-xs bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white dark:bg-slate-100 dark:text-slate-900">
                      {msg.question}
                    </span>
                  </div>
                  <div className="rounded-2xl rounded-tl-xs border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                    {msg.highlight && (
                      <span
                        className={`mb-1.5 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-bold ${
                          msg.tone === "emerald"
                            ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : msg.tone === "amber"
                            ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300"
                            : msg.tone === "coral"
                            ? "bg-red-500/15 text-red-500"
                            : "bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        {msg.highlight}
                      </span>
                    )}
                    <p className="text-xs leading-relaxed text-[var(--pf-text)]">{msg.answer}</p>
                  </div>
                </div>
              ))}
            </div>

            {/* Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                ask(question);
              }}
              className="flex items-center gap-2 border-t border-[var(--pf-border)] p-3 safe-bottom"
            >
              <input
                type="text"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ask about spending, cards, savings, bills..."
                className="flex-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3.5 py-2.5 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
              />
              <button
                type="submit"
                aria-label="Send question"
                className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white transition hover:bg-emerald-500"
              >
                <Send className="h-4 w-4" />
              </button>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
