"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  appendTransactionToSheet,
  deleteTransactionRowInSheet,
  fetchSyncedFinanceData,
  loadSnapshotCache,
  saveSnapshotCache,
  updateTransactionCategoryInSheet,
  updateTransactionRowInSheet,
} from "@/lib/googleApi";
import { buildDemoSnapshot } from "@/lib/demoData";
import { parseManualEntryPreview } from "@/lib/smsParserPreview";
import {
  DailyBudgetCheckEntry,
  MasterPeriodMode,
  MonthlySnapshot,
  PortfolioSummary,
  TransactionCategory,
  TransactionRow,
  TransactionType,
  UserConfig,
} from "@/types/finance";

export interface UseFinanceSyncOptions {
  accessToken: string | null;
  spreadsheetId: string | null;
  userKey?: string | null;
  config: UserConfig;
  isDemoMode: boolean;
  onTokenExpired?: () => void;
}

const CHECK_HISTORY_KEY = "paydayflow_daily_checks";

export function useFinanceSync({
  accessToken,
  spreadsheetId,
  userKey,
  config,
  isDemoMode,
  onTokenExpired,
}: UseFinanceSyncOptions) {
  const initialDemo = buildDemoSnapshot(config);
  const [snapshot, setSnapshot] = useState<MonthlySnapshot>(initialDemo.snapshot);
  const [portfolio, setPortfolio] = useState<PortfolioSummary>(initialDemo.portfolio);

  // Hydrate cached snapshot immediately for instant offline / expired-token PWA startup
  useEffect(() => {
    if (isDemoMode || !userKey) return;
    const cached = loadSnapshotCache(userKey);
    if (cached) {
      setSnapshot(cached.snapshot);
      setPortfolio(cached.portfolio);
    }
  }, [isDemoMode, userKey]);
  const [selectedTab, setSelectedTab] = useState<string | undefined>(undefined);
  const [periodMode, setPeriodMode] = useState<MasterPeriodMode>("Single Month");
  const [isSyncing, setIsSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<Date | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [dailyChecks, setDailyChecks] = useState<Record<string, boolean>>({});
  const inFlightRef = useRef(false);

  // Load daily check-in history from localStorage
  useEffect(() => {
    if (typeof window === "undefined") return;
    try {
      const raw = localStorage.getItem(CHECK_HISTORY_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DailyBudgetCheckEntry[];
        const map: Record<string, boolean> = {};
        for (const item of parsed) {
          map[item.date] = item.stayedOnBudget;
        }
        setDailyChecks(map);
      }
    } catch {
      // ignore
    }
  }, []);

  const syncNow = useCallback(
    async (tabOverride?: string, modeOverride?: MasterPeriodMode) => {
      if (isDemoMode || !accessToken || !spreadsheetId) {
        if (isDemoMode) {
          setLastSyncedAt(new Date());
        }
        return;
      }
      if (inFlightRef.current) return;
      inFlightRef.current = true;
      setIsSyncing(true);
      setSyncError(null);

      try {
        const result = await fetchSyncedFinanceData(
          accessToken,
          spreadsheetId,
          config,
          tabOverride ?? selectedTab,
          modeOverride ?? periodMode
        );
        setSnapshot(result.snapshot);
        setPortfolio(result.portfolio);
        if (userKey) {
          saveSnapshotCache(userKey, {
            snapshot: result.snapshot,
            portfolio: result.portfolio,
          });
        }
        if (!tabOverride && !selectedTab) {
          setSelectedTab(result.activeTab);
        }
        setLastSyncedAt(new Date());
      } catch (err) {
        const status = (err as { status?: number }).status;
        if (status === 401) {
          onTokenExpired?.();
        }
        setSyncError(err instanceof Error ? err.message : "Failed to sync with Google Sheet");
      } finally {
        inFlightRef.current = false;
        setIsSyncing(false);
      }
    },
    [accessToken, config, isDemoMode, onTokenExpired, periodMode, selectedTab, spreadsheetId, userKey]
  );

  // Initial sync + 20-second polling while visible + window focus sync
  useEffect(() => {
    if (isDemoMode || !accessToken || !spreadsheetId) return;

    syncNow();

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") {
        syncNow();
      }
    }, 20_000);

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === "visible") {
        syncNow();
      }
    };

    window.addEventListener("focus", handleVisibilityOrFocus);
    document.addEventListener("visibilitychange", handleVisibilityOrFocus);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", handleVisibilityOrFocus);
      document.removeEventListener("visibilitychange", handleVisibilityOrFocus);
    };
  }, [accessToken, isDemoMode, spreadsheetId, syncNow]);

  const switchMonthTab = useCallback(
    (tabName: string) => {
      setSelectedTab(tabName);
      syncNow(tabName, periodMode);
    },
    [periodMode, syncNow]
  );

  const changePeriodMode = useCallback(
    (mode: MasterPeriodMode) => {
      setPeriodMode(mode);
      syncNow(selectedTab, mode);
    },
    [selectedTab, syncNow]
  );

  /**
   * Optimistically logs an entry in <50ms, writes to Google Sheet, and reconciles on next sync.
   */
  const logQuickEntry = useCallback(
    async (input: {
      note: string;
      amount: number;
      entryKind: TransactionType | "Card";
      categoryOverride?: TransactionCategory;
      bankOverride?: string;
    }) => {
      const parsed = parseManualEntryPreview(
        {
          note: input.note,
          amount: input.amount,
          preferredType: input.entryKind,
          selectedBank: input.bankOverride,
        },
        config
      );

      const finalCategory = input.categoryOverride || parsed.category;
      const maxRowIndex = snapshot.transactions.reduce(
        (max, t) => Math.max(max, t.rowIndex),
        1
      );

      const optimisticTx: TransactionRow = {
        rowIndex: maxRowIndex + 1,
        date: parsed.date,
        bank: parsed.bank,
        type: parsed.type,
        category: finalCategory,
        merchant: parsed.merchant,
        amount: parsed.amount,
        mode: parsed.mode,
        rawSms: "",
      };

      // Optimistic state update (<50ms)
      setSnapshot((prev) => {
        const isCard = optimisticTx.mode === "Credit Card" || optimisticTx.mode === "Credit Line";
        let bankDelta = 0;
        if (optimisticTx.type === "Credit") bankDelta = optimisticTx.amount;
        else if (!isCard) bankDelta = -optimisticTx.amount;

        const isOperating =
          optimisticTx.type === "Debit" &&
          optimisticTx.category !== "RD / SIP / Investments" &&
          optimisticTx.category !== "Internal Transfer";

        const isFixed = optimisticTx.category === "Fixed Liabilities";
        const isInvestment = optimisticTx.category === "RD / SIP / Investments";

        const nextIncome =
          optimisticTx.type === "Credit" &&
          optimisticTx.category !== "Balance Brought Forward" &&
          optimisticTx.category !== "Internal Transfer" &&
          optimisticTx.category !== "RD / SIP / Investments"
            ? prev.summary.totalIncome + optimisticTx.amount
            : prev.summary.totalIncome;

        const nextFixed = isFixed ? prev.summary.fixedLiabilities + optimisticTx.amount : prev.summary.fixedLiabilities;
        const nextVar =
          isOperating && !isFixed ? prev.summary.variableSpend + optimisticTx.amount : prev.summary.variableSpend;
        const nextOp = nextFixed + nextVar;
        const nextInv = isInvestment
          ? prev.summary.netInvestments + (optimisticTx.type === "Debit" ? optimisticTx.amount : -optimisticTx.amount)
          : prev.summary.netInvestments;

        const nextCreditFacilities = prev.creditFacilities.map((cf) => {
          if (!isCard || cf.name.toLowerCase() !== optimisticTx.bank.toLowerCase()) return cf;
          const nextSpent = cf.spent + optimisticTx.amount;
          return {
            ...cf,
            spent: nextSpent,
            available: Math.max(0, cf.limit - nextSpent),
            utilization: cf.limit > 0 ? Math.round((nextSpent / cf.limit) * 1000) / 10 : cf.utilization,
          };
        });

        return {
          ...prev,
          transactions: [optimisticTx, ...prev.transactions],
          creditFacilities: nextCreditFacilities,
          summary: {
            ...prev.summary,
            totalIncome: nextIncome,
            fixedLiabilities: nextFixed,
            variableSpend: nextVar,
            totalOperatingSpend: nextOp,
            netInvestments: nextInv,
            saveInvestRate: nextIncome > 0 ? Math.round((nextInv / nextIncome) * 1000) / 10 : prev.summary.saveInvestRate,
            currentBankBalance: prev.summary.currentBankBalance + bankDelta,
          },
        };
      });

      if (!isDemoMode && accessToken && spreadsheetId) {
        try {
          await appendTransactionToSheet(accessToken, spreadsheetId, snapshot.tabName, {
            date: optimisticTx.date,
            bank: optimisticTx.bank,
            type: optimisticTx.type,
            category: optimisticTx.category,
            merchant: optimisticTx.merchant,
            amount: optimisticTx.amount,
            mode: optimisticTx.mode,
            rawSms: "",
          });
          setTimeout(() => {
            syncNow();
          }, 900);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : "Failed to write transaction to Sheet");
        }
      }
    },
    [accessToken, config, isDemoMode, snapshot.tabName, snapshot.transactions, spreadsheetId, syncNow]
  );

  /**
   * Optimistically edits a transaction category and writes back to Column D in Google Sheets.
   */
  const updateTransactionCategory = useCallback(
    async (rowIndex: number, newCategory: TransactionCategory) => {
      setSnapshot((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) =>
          t.rowIndex === rowIndex ? { ...t, category: newCategory } : t
        ),
      }));

      if (!isDemoMode && accessToken && spreadsheetId) {
        try {
          await updateTransactionCategoryInSheet(
            accessToken,
            spreadsheetId,
            snapshot.tabName,
            rowIndex,
            newCategory
          );
          setTimeout(() => {
            syncNow();
          }, 700);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : "Failed to update category in Sheet");
        }
      }
    },
    [accessToken, isDemoMode, snapshot.tabName, spreadsheetId, syncNow]
  );

  const editTransaction = useCallback(
    async (rowIndex: number, updated: Omit<TransactionRow, "rowIndex">) => {
      setSnapshot((prev) => ({
        ...prev,
        transactions: prev.transactions.map((t) =>
          t.rowIndex === rowIndex ? { ...updated, rowIndex } : t
        ),
      }));

      if (!isDemoMode && accessToken && spreadsheetId) {
        try {
          await updateTransactionRowInSheet(
            accessToken,
            spreadsheetId,
            snapshot.tabName,
            rowIndex,
            updated
          );
          setTimeout(() => {
            syncNow();
          }, 700);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : "Failed to update transaction in Sheet");
        }
      }
    },
    [accessToken, isDemoMode, snapshot.tabName, spreadsheetId, syncNow]
  );

  const deleteTransaction = useCallback(
    async (rowIndex: number) => {
      setSnapshot((prev) => ({
        ...prev,
        transactions: prev.transactions.filter((t) => t.rowIndex !== rowIndex),
      }));

      if (!isDemoMode && accessToken && spreadsheetId) {
        try {
          await deleteTransactionRowInSheet(
            accessToken,
            spreadsheetId,
            snapshot.tabName,
            rowIndex
          );
          setTimeout(() => {
            syncNow();
          }, 700);
        } catch (err) {
          setSyncError(err instanceof Error ? err.message : "Failed to delete transaction in Sheet");
        }
      }
    },
    [accessToken, isDemoMode, snapshot.tabName, spreadsheetId, syncNow]
  );

  const recordDailyBudgetCheck = useCallback((stayedOnBudget: boolean) => {
    const today = new Date().toISOString().slice(0, 10);
    setDailyChecks((prev) => {
      const next = { ...prev, [today]: stayedOnBudget };
      if (typeof window !== "undefined") {
        const arr: DailyBudgetCheckEntry[] = Object.entries(next).map(([date, val]) => ({
          date,
          stayedOnBudget: val,
        }));
        localStorage.setItem(CHECK_HISTORY_KEY, JSON.stringify(arr));
      }
      return next;
    });
  }, []);

  // Compute Logging Streak from transaction dates + daily checks
  const computeStreakDays = (): number => {
    const activeDates = new Set<string>();
    for (const tx of snapshot.transactions) {
      if (tx.category !== "Balance Brought Forward" && tx.date) {
        activeDates.add(tx.date);
      }
    }
    for (const d of Object.keys(dailyChecks)) {
      activeDates.add(d);
    }
    if (activeDates.size === 0) return 0;

    let streak = 0;
    const cursor = new Date();
    // Allow streak to start from today or yesterday
    const todayIso = cursor.toISOString().slice(0, 10);
    if (!activeDates.has(todayIso)) {
      cursor.setDate(cursor.getDate() - 1);
    }

    while (streak < 365) {
      const iso = cursor.toISOString().slice(0, 10);
      if (activeDates.has(iso)) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
      } else {
        break;
      }
    }
    return streak;
  };

  return {
    snapshot,
    portfolio,
    selectedTab: selectedTab || snapshot.tabName,
    periodMode,
    isSyncing,
    lastSyncedAt,
    syncError,
    dailyChecks,
    streakDays: computeStreakDays(),
    syncNow,
    switchMonthTab,
    changePeriodMode,
    logQuickEntry,
    updateTransactionCategory,
    editTransaction,
    deleteTransaction,
    recordDailyBudgetCheck,
  };
}
