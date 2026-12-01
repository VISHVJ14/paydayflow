import {
  BucketStatus,
  MasterPeriodMode,
  MonthlySnapshot,
  PortfolioSummary,
  TransactionRow,
  UserConfig,
} from "@/types/finance";

export interface CoachInsight {
  id: string;
  question: string;
  answer: string;
  highlight?: string;
  tone: "emerald" | "amber" | "coral" | "neutral";
}

export const QUICK_COACH_CHIPS = [
  "Top spending category?",
  "Daily safe budget left?",
  "Credit card utilization check",
  "Savings rate vs 20% target",
  "Unpaid bills this month",
] as const;

export function formatCurrency(amount: number, symbol = "₹"): string {
  const abs = Math.abs(Math.round(amount));
  const formatted = new Intl.NumberFormat("en-IN").format(abs);
  return amount < 0 ? `-${symbol}${formatted}` : `${symbol}${formatted}`;
}

export function getDaysLeftInMonth(now = new Date()): number {
  const year = now.getFullYear();
  const month = now.getMonth();
  const lastDay = new Date(year, month + 1, 0).getDate();
  return Math.max(1, lastDay - now.getDate() + 1);
}

export function computeDailySafeBudget(
  snapshot: MonthlySnapshot,
  config: UserConfig,
  now = new Date()
): number {
  const guiltFreeBucket = snapshot.buckets.find((b) => b.key === "guiltFree");
  const guiltFreeRemaining = guiltFreeBucket
    ? guiltFreeBucket.remaining
    : Math.max(
        0,
        (snapshot.paydaySummary.finalAllocationFund * (config.buckets.guiltFree / 100)) -
          snapshot.summary.variableSpend
      );

  const daysLeft = getDaysLeftInMonth(now);
  return Math.max(0, Math.round(guiltFreeRemaining / daysLeft));
}

export function computeCategoryBreakdown(
  transactions: TransactionRow[]
): { category: string; amount: number; percentage: number }[] {
  const operatingCategories = new Set([
    "Fixed Liabilities",
    "Food & Groceries",
    "Transport & Fuel",
    "Shopping",
    "Entertainment",
    "Health",
    "Variable Expenses",
  ]);

  const totals = new Map<string, number>();
  let grandTotal = 0;

  for (const tx of transactions) {
    if (tx.type !== "Debit") continue;
    if (!operatingCategories.has(tx.category)) continue;
    totals.set(tx.category, (totals.get(tx.category) || 0) + tx.amount);
    grandTotal += tx.amount;
  }

  return Array.from(totals.entries())
    .map(([category, amount]) => ({
      category,
      amount,
      percentage: grandTotal > 0 ? Math.round((amount / grandTotal) * 100) : 0,
    }))
    .sort((a, b) => b.amount - a.amount);
}

export function answerCoachQuery(
  query: string,
  snapshot: MonthlySnapshot,
  portfolio: PortfolioSummary,
  config: UserConfig,
  streakDays: number,
  periodMode: MasterPeriodMode = "Single Month"
): CoachInsight {
  const sym = config.currencySymbol || "₹";
  const lower = query.toLowerCase();
  const breakdown = computeCategoryBreakdown(snapshot.transactions);
  const daysLeft = getDaysLeftInMonth();
  const dailySafe = computeDailySafeBudget(snapshot, config);

  if (lower.includes("top") || lower.includes("category") || lower.includes("spending")) {
    const variableBreakdown = breakdown.filter((b) => b.category !== "Fixed Liabilities");
    const top = variableBreakdown[0] || breakdown[0];
    if (!top) {
      return {
        id: Date.now().toString(),
        question: query,
        answer: "You haven't logged any operating expenses yet this period. Log your first spend on the Today tab to unlock category insights.",
        tone: "neutral",
      };
    }
    const runnerUp = variableBreakdown[1];
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${top.category}: ${formatCurrency(top.amount, sym)} (${top.percentage}%)`,
      answer: `Your highest non-fixed spend category in ${snapshot.tabName} (${periodMode}) is ${top.category} at ${formatCurrency(top.amount, sym)} (${top.percentage}% of operating spend).${
        runnerUp
          ? ` Next up is ${runnerUp.category} at ${formatCurrency(runnerUp.amount, sym)}.`
          : ""
      }`,
      tone: top.percentage > 40 ? "amber" : "emerald",
    };
  }

  if (lower.includes("daily") || lower.includes("safe") || lower.includes("budget left")) {
    const guiltFree: BucketStatus | undefined = snapshot.buckets.find((b) => b.key === "guiltFree");
    const remaining = guiltFree ? guiltFree.remaining : dailySafe * daysLeft;
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${formatCurrency(dailySafe, sym)} / day`,
      answer: `With ${daysLeft} day${daysLeft === 1 ? "" : "s"} remaining this month and ${formatCurrency(remaining, sym)} left in your Guilt-Free / Variable allowance, your Daily Safe Budget is ${formatCurrency(dailySafe, sym)} per day.`,
      tone: dailySafe > 300 ? "emerald" : dailySafe > 0 ? "amber" : "coral",
    };
  }

  if (lower.includes("credit") || lower.includes("card") || lower.includes("utilization")) {
    const activeCards = snapshot.creditFacilities.filter((c) => c.limit > 0);
    if (activeCards.length === 0) {
      return {
        id: Date.now().toString(),
        question: query,
        answer: "No active credit cards or BNPL limits are configured yet. You can add them anytime in Settings.",
        tone: "neutral",
      };
    }
    const highest = [...activeCards].sort((a, b) => b.utilization - a.utilization)[0];
    const totalCardSpend = activeCards.reduce((sum, c) => sum + c.spent, 0);
    const totalLimit = activeCards.reduce((sum, c) => sum + c.limit, 0);
    const overallPct = totalLimit > 0 ? Math.round((totalCardSpend / totalLimit) * 100) : 0;
    const isHealthy = highest.utilization <= 30;

    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${overallPct}% overall utilization`,
      answer: `${
        isHealthy
          ? "Healthy credit profile! All cards are within the 30% utilization benchmark."
          : `Watch out: ${highest.name} is at ${Math.round(highest.utilization)}% utilization (above the 30% healthy mark).`
      } Combined card spend is ${formatCurrency(totalCardSpend, sym)} across ${formatCurrency(totalLimit, sym)} total limit.`,
      tone: isHealthy ? "emerald" : highest.utilization > 60 ? "coral" : "amber",
    };
  }

  if (lower.includes("saving") || lower.includes("rate") || lower.includes("20%") || lower.includes("target")) {
    const rate = Math.round(snapshot.summary.saveInvestRate);
    const diff = rate - 20;
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${rate}% Save & Invest Rate`,
      answer:
        diff >= 0
          ? `Great pace! Your Save & Invest rate is ${rate}%, beating the 20% benchmark by ${diff} percentage points (${formatCurrency(snapshot.summary.netInvestments, sym)} invested net).`
          : `Your Save & Invest rate is ${rate}% (${Math.abs(diff)}% below the 20% target). Moving ${formatCurrency(Math.max(0, snapshot.summary.totalIncome * 0.2 - snapshot.summary.netInvestments), sym)} more toward SIP/RD gets you to 20%.`,
      tone: diff >= 0 ? "emerald" : "amber",
    };
  }

  if (lower.includes("unpaid") || lower.includes("bill") || lower.includes("pending") || lower.includes("due")) {
    const pending = snapshot.bills.filter((b) => b.status === "Pending" && b.amount > 0);
    const pendingTotal = pending.reduce((sum, b) => sum + b.amount, 0);
    if (pending.length === 0) {
      return {
        id: Date.now().toString(),
        question: query,
        highlight: "All active bills Paid!",
        answer: "Every scheduled fixed bill and linked card due with an amount above ₹0 is marked Paid for this cycle.",
        tone: "emerald",
      };
    }
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${pending.length} pending (${formatCurrency(pendingTotal, sym)})`,
      answer: `Remaining pending bills: ${pending.map((p) => `${p.label} (${formatCurrency(p.amount, sym)})`).join(", ")}. Total remaining dues: ${formatCurrency(pendingTotal, sym)}.`,
      tone: "amber",
    };
  }

  if (lower.includes("corpus") || lower.includes("goal") || lower.includes("wealth") || lower.includes("portfolio")) {
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${formatCurrency(portfolio.totalCorpus, sym)} Total Corpus`,
      answer: `Across ${portfolio.vehicles.map((v) => v.name).join(", ")}, your cumulative corpus is ${formatCurrency(portfolio.totalCorpus, sym)} (+${formatCurrency(portfolio.monthlyTotalAdded, sym)} added this month).`,
      tone: "emerald",
    };
  }

  if (lower.includes("streak")) {
    return {
      id: Date.now().toString(),
      question: query,
      highlight: `${streakDays}-Day Logging Streak`,
      answer: `You have a ${streakDays}-day consistency streak. Logging expenses daily keeps your Live Bank Balance (${formatCurrency(snapshot.summary.currentBankBalance, sym)}) accurate in real time.`,
      tone: streakDays >= 3 ? "amber" : "neutral",
    };
  }

  // General fallback summary
  return {
    id: Date.now().toString(),
    question: query,
    highlight: `Bank Balance: ${formatCurrency(snapshot.summary.currentBankBalance, sym)}`,
    answer: `In ${snapshot.tabName}, your income is ${formatCurrency(snapshot.summary.totalIncome, sym)}, operating spend is ${formatCurrency(snapshot.summary.totalOperatingSpend, sym)}, and Safe Daily Budget is ${formatCurrency(dailySafe, sym)}/day. Try tapping one of the quick questions below for a deep dive!`,
    tone: "neutral",
  };
}
