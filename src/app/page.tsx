"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertCircle,
  Lock,
  ShieldCheck,
  Smartphone,
  Sparkles,
} from "lucide-react";
import { BottomNav, AppTab } from "@/components/BottomNav";
import { HeaderBar } from "@/components/HeaderBar";
import { MoneyCoachDrawer } from "@/components/modals/MoneyCoachDrawer";
import { PaydayModal } from "@/components/modals/PaydayModal";
import { SettingsModal } from "@/components/modals/SettingsModal";
import { GoalsTab } from "@/components/tiles/GoalsTab";
import { MonthlyTab } from "@/components/tiles/MonthlyTab";
import { TodayTab } from "@/components/tiles/TodayTab";
import { WeeklyTab } from "@/components/tiles/WeeklyTab";
import { OnboardingWizard } from "@/components/wizard/OnboardingWizard";
import { useFinanceSync } from "@/hooks/useFinanceSync";
import {
  authenticateWithGoogle,
  clearAllLocalState,
  discoverExistingWorkspace,
  getCachedSession,
  linkExistingSpreadsheet,
  loadLastUserEmail,
  loadLastUserKey,
  loadStoredUserBundle,
  OAuthSession,
  saveMetadataToSheet,
  saveStoredUserBundle,
  signOutSessionOnly,
  tryRefreshBackendSession,
} from "@/lib/googleApi";
import {
  DEFAULT_USER_CONFIG,
  ProvisioningState,
  UserConfig,
} from "@/types/finance";

const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
const THEME_KEY = "paydayflow_theme";

export default function PaydayFlowApp() {
  const [session, setSession] = useState<OAuthSession | null>(null);
  const [activeUserKey, setActiveUserKey] = useState<string | null>(null);
  const [needsReconnect, setNeedsReconnect] = useState(false);
  const [isIosSafariBrowser, setIsIosSafariBrowser] = useState(false);
  const [pendingSheetParam, setPendingSheetParam] = useState<string | null>(null);
  const [isDemoMode, setIsDemoMode] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [config, setConfig] = useState<UserConfig>(DEFAULT_USER_CONFIG);
  const [provisioning, setProvisioning] = useState<ProvisioningState | null>(null);
  const [showWizard, setShowWizard] = useState(false);

  const [activeTab, setActiveTab] = useState<AppTab>("today");
  const [paydayOpen, setPaydayOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(false);

  // Pull-to-refresh touch tracking for iOS PWA
  const pullStartY = useRef<number | null>(null);
  const [pullOffset, setPullOffset] = useState(0);

  // Theme initialization
  useEffect(() => {
    if (typeof window === "undefined") return;
    const savedTheme = localStorage.getItem(THEME_KEY);
    const isDark = savedTheme === "dark";
    setDarkMode(isDark);
    document.documentElement.classList.toggle("dark", isDark);
  }, []);

  const toggleDarkMode = () => {
    setDarkMode((prev) => {
      const next = !prev;
      if (typeof window !== "undefined") {
        localStorage.setItem(THEME_KEY, next ? "dark" : "light");
        document.documentElement.classList.toggle("dark", next);
      }
      return next;
    });
  };

  // Detect iOS Safari (not yet added to Home Screen) & ?sheet= transfer URL
  useEffect(() => {
    if (typeof window === "undefined") return;
    const ua = window.navigator.userAgent;
    const isIos = /iPhone|iPad|iPod/i.test(ua);
    const isStandalone =
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true;
    setIsIosSafariBrowser(isIos && !isStandalone);

    const params = new URLSearchParams(window.location.search);
    const sheetParam = params.get("sheet");
    if (sheetParam) {
      setPendingSheetParam(sheetParam);
    }
  }, []);

  // Restore cached session OR persistent saved user setup on load
  useEffect(() => {
    const cached = getCachedSession();
    if (cached) {
      setSession(cached);
      setActiveUserKey(cached.userKey);
      setNeedsReconnect(false);
      const bundle = loadStoredUserBundle(cached.userKey);
      if (bundle) {
        setConfig(bundle.config);
        setProvisioning(bundle.provisioning);
        setShowWizard(false);
      } else {
        setShowWizard(true);
      }
      return;
    }

    // Even if OAuth token expired or PWA was closed, restore their dashboard immediately
    const lastKey = loadLastUserKey();
    if (lastKey) {
      const savedBundle = loadStoredUserBundle(lastKey);
      if (savedBundle) {
        setActiveUserKey(lastKey);
        setConfig(savedBundle.config);
        setProvisioning(savedBundle.provisioning);
        setShowWizard(false);

        (async () => {
          try {
            const backend = await tryRefreshBackendSession();
            if (backend.session) {
              setSession(backend.session);
              setNeedsReconnect(false);
              return;
            }
            if (GOOGLE_CLIENT_ID) {
              const auth = await authenticateWithGoogle(GOOGLE_CLIENT_ID, {
                silent: true,
                hint: loadLastUserEmail(),
              });
              setSession(auth.session);
              setNeedsReconnect(false);
              return;
            }
            setNeedsReconnect(true);
          } catch {
            // Keep cached dashboard open and show 1-Tap Live Sync bar
            setNeedsReconnect(true);
          }
        })();
      }
    }
  }, []);

  // Proactively keep the live Google token fresh while the app stays open or returns to foreground
  useEffect(() => {
    if (!session || isDemoMode || !GOOGLE_CLIENT_ID) return;
    let cancelled = false;

    const silentRenew = async () => {
      try {
        const res = await authenticateWithGoogle(GOOGLE_CLIENT_ID, {
          silent: true,
          hint: session.email || loadLastUserEmail(),
        });
        if (!cancelled) {
          setSession(res.session);
          setNeedsReconnect(false);
        }
      } catch {
        // Will prompt cleanly only if the token actually expires and user triggers sync
      }
    };

    const msUntilRefresh = Math.max(5_000, session.expiresAt - Date.now() - 4 * 60_000);
    const timer = window.setTimeout(silentRenew, msUntilRefresh);

    const onVisible = () => {
      if (
        document.visibilityState === "visible" &&
        session.expiresAt - Date.now() < 5 * 60_000
      ) {
        void silentRenew();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [session, isDemoMode]);

  const handleTokenExpired = useCallback(async () => {
    if (!GOOGLE_CLIENT_ID) return;
    try {
      const refreshed = await authenticateWithGoogle(GOOGLE_CLIENT_ID, {
        silent: true,
        hint: loadLastUserEmail(),
      });
      setSession(refreshed.session);
      setNeedsReconnect(false);
    } catch {
      setNeedsReconnect(true);
    }
  }, []);

  const handleGoogleSignIn = async (silent = false) => {
    setAuthError(null);
    if (!GOOGLE_CLIENT_ID) {
      setAuthError(
        "Paste your Google OAuth Client ID into NEXT_PUBLIC_GOOGLE_CLIENT_ID inside .env.local and restart dev server."
      );
      return;
    }

    setAuthLoading(true);
    try {
      const auth = await authenticateWithGoogle(GOOGLE_CLIENT_ID, {
        silent,
        hint: loadLastUserEmail(),
      });
      const nextSession = auth.session;
      setSession(nextSession);
      setActiveUserKey(nextSession.userKey);
      setNeedsReconnect(false);
      setIsDemoMode(false);

      // 0. If opened via ?sheet=<id> transfer link, auto-link immediately
      if (pendingSheetParam) {
        try {
          const linked = await linkExistingSpreadsheet(
            nextSession.accessToken,
            pendingSheetParam,
            DEFAULT_USER_CONFIG
          );
          saveStoredUserBundle(nextSession.userKey, linked);
          setConfig(linked.config);
          setProvisioning(linked.provisioning);
          setShowWizard(false);
          setPendingSheetParam(null);
          return;
        } catch {
          // fallback to normal discovery
        }
      }

      // 1. Check scoped localStorage
      const localBundle = loadStoredUserBundle(nextSession.userKey);
      if (localBundle) {
        setConfig(localBundle.config);
        setProvisioning(localBundle.provisioning);
        setShowWizard(false);
        return;
      }

      // 2. Cross-device auto-restore from user's Google Drive + _MasterData!BZ1:CA2
      const discovered = await discoverExistingWorkspace(nextSession.accessToken);
      if (discovered) {
        saveStoredUserBundle(nextSession.userKey, discovered);
        setConfig(discovered.config);
        setProvisioning(discovered.provisioning);
        setShowWizard(false);
        return;
      }

      // 3. New user -> launch 5-step onboarding wizard
      setConfig({
        ...DEFAULT_USER_CONFIG,
        firstName: nextSession.displayName?.split(" ")[0] || "",
      });
      setProvisioning(null);
      setShowWizard(true);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Google Sign-In failed");
    } finally {
      setAuthLoading(false);
    }
  };

  const handleEnterDemo = () => {
    setIsDemoMode(true);
    setAuthError(null);
    setConfig({ ...DEFAULT_USER_CONFIG, firstName: "Alex" });
    setProvisioning({
      spreadsheetId: "demo-sheet-id",
      spreadsheetUrl: "https://docs.google.com/spreadsheets/",
      webAppUrl: "https://script.google.com/macros/s/demo-paydayflow/exec",
      provisionedAt: new Date().toISOString(),
    });
    setShowWizard(false);
  };

  const handleWizardComplete = (nextConfig: UserConfig, nextProv: ProvisioningState) => {
    setConfig(nextConfig);
    setProvisioning(nextProv);
    if (session) {
      saveStoredUserBundle(session.userKey, {
        config: nextConfig,
        provisioning: nextProv,
      });
    }
    setShowWizard(false);
  };

  const handleUpdateVehicleGoal = (
    idx: number,
    targetAmount: number,
    targetDate?: string
  ) => {
    setConfig((prev) => {
      const nextVehicles = [...prev.investmentVehicles] as UserConfig["investmentVehicles"];
      if (!nextVehicles[idx]) return prev;
      nextVehicles[idx] = {
        ...nextVehicles[idx],
        targetAmount,
        targetDate,
      };
      const nextConfig: UserConfig = { ...prev, investmentVehicles: nextVehicles };
      if (session && provisioning) {
        saveStoredUserBundle(session.userKey, {
          config: nextConfig,
          provisioning,
        });
        saveMetadataToSheet(session.accessToken, provisioning.spreadsheetId, {
          config: nextConfig,
          scriptId: provisioning.scriptId,
          webAppUrl: provisioning.webAppUrl,
          provisionedAt: provisioning.provisionedAt,
        }).catch(() => {});
      }
      return nextConfig;
    });
  };

  const handleSignOut = () => {
    signOutSessionOnly();
    setSession(null);
    setActiveUserKey(null);
    setNeedsReconnect(false);
    setIsDemoMode(false);
    setProvisioning(null);
    setConfig(DEFAULT_USER_CONFIG);
    setShowWizard(false);
  };

  const handleWipeLocalData = () => {
    clearAllLocalState();
    setSession(null);
    setActiveUserKey(null);
    setNeedsReconnect(false);
    setIsDemoMode(false);
    setProvisioning(null);
    setConfig(DEFAULT_USER_CONFIG);
    setShowWizard(false);
  };

  const sync = useFinanceSync({
    accessToken: session?.accessToken || null,
    spreadsheetId: provisioning?.spreadsheetId || null,
    userKey: activeUserKey,
    config,
    isDemoMode,
    onTokenExpired: handleTokenExpired,
  });

  // Unauthenticated Welcome Gate (only shown when no active session AND no persistent saved setup)
  if (!session && !activeUserKey && !isDemoMode) {
    return (
      <main className="flex min-h-dvh flex-col items-center justify-center px-4 py-10 safe-top safe-bottom">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          className="bento-card w-full max-w-md p-6 sm:p-8"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-emerald-700 shadow-md shadow-emerald-600/20">
              <svg viewBox="0 0 32 32" className="h-7 w-7" aria-hidden="true">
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
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[var(--pf-text)]">
                PaydayFlow
              </h1>
              <p className="text-xs font-medium text-[var(--pf-muted)]">
                Private Wealth & Payday Command Center
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-2.5">
            <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3">
              <Lock className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <p className="text-xs leading-relaxed text-[var(--pf-text)]">
                <strong>Zero shared database.</strong> Your transactions, cards, and balances live 100% inside your own Google Drive & Google Sheet.
              </p>
            </div>
            <div className="flex items-start gap-2.5 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <p className="text-xs leading-relaxed text-[var(--pf-text)]">
                <strong>2-tap iPhone automation.</strong> Auto-deploy your personal Apps Script webhook and connect Apple Shortcuts in seconds.
              </p>
            </div>
          </div>

          {isIosSafariBrowser && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-emerald-500/35 bg-emerald-500/10 p-3 text-xs text-emerald-950 dark:text-emerald-200">
              <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
              <span>
                <strong>iPhone Tip:</strong> Tap <strong>Share (↑) → Add to Home Screen</strong>{" "}
                <em>first</em>, then open <strong>PaydayFlow</strong> from your Home Screen so your setup stays permanently inside the app!
              </span>
            </div>
          )}

          {!GOOGLE_CLIENT_ID && (
            <div className="mt-4 flex items-start gap-2 rounded-2xl border border-amber-400/50 bg-amber-50 p-3 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
              <span>
                <code>NEXT_PUBLIC_GOOGLE_CLIENT_ID</code> is currently blank in{" "}
                <code>.env.local</code>. Paste your Google Client ID to enable live Google Sign-In, or preview the Interactive Demo below.
              </span>
            </div>
          )}

          {authError && (
            <div className="mt-4 rounded-2xl bg-red-500/10 p-3 text-xs font-semibold text-red-600 dark:text-red-400">
              {authError}
            </div>
          )}

          <div className="mt-6 space-y-2.5">
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              disabled={authLoading}
              onClick={() => handleGoogleSignIn(false)}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-sm font-bold text-white shadow-md shadow-emerald-600/20 transition hover:bg-emerald-500 disabled:opacity-60"
            >
              <ShieldCheck className="h-4 w-4" />
              <span>{authLoading ? "Connecting Google..." : "Continue with Google"}</span>
            </motion.button>

            <button
              type="button"
              onClick={handleEnterDemo}
              className="flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-4 py-2.5 text-xs font-bold text-[var(--pf-text)] transition hover:border-emerald-500/40"
            >
              <Sparkles className="h-3.5 w-3.5 text-emerald-500" />
              <span>Explore Interactive UI Demo</span>
            </button>
          </div>
        </motion.div>
      </main>
    );
  }

  // 5-Step Onboarding Wizard
  if (showWizard || !provisioning) {
    return (
      <main className="min-h-dvh pb-10 safe-top safe-bottom">
        <OnboardingWizard
          initialConfig={config}
          initialProvisioning={provisioning}
          accessToken={session?.accessToken || null}
          isDemoMode={isDemoMode}
          onComplete={handleWizardComplete}
          onCancel={provisioning ? () => setShowWizard(false) : undefined}
        />
      </main>
    );
  }

  // Main Bento Tile Dashboard
  return (
    <div
      className="min-h-dvh pb-24"
      onTouchStart={(e) => {
        if (window.scrollY === 0) {
          pullStartY.current = e.touches[0].clientY;
        }
      }}
      onTouchMove={(e) => {
        if (pullStartY.current === null) return;
        const dy = e.touches[0].clientY - pullStartY.current;
        if (dy > 0 && dy < 90) {
          setPullOffset(dy);
        }
      }}
      onTouchEnd={() => {
        if (pullOffset > 55) {
          if (!session && !isDemoMode) {
            void handleGoogleSignIn(false);
          } else {
            sync.syncNow();
          }
        }
        pullStartY.current = null;
        setPullOffset(0);
      }}
    >
      <HeaderBar
        isSyncing={sync.isSyncing}
        lastSyncedAt={sync.lastSyncedAt}
        isDemoMode={isDemoMode}
        syncError={sync.syncError}
        onRefresh={() => {
          if (!session && !isDemoMode) {
            void handleGoogleSignIn(false);
          } else {
            sync.syncNow();
          }
        }}
        onOpenCoach={() => setCoachOpen(true)}
        onOpenPayday={() => setPaydayOpen(true)}
      />

      {pullOffset > 10 && (
        <div
          className="flex items-center justify-center text-[11px] font-semibold text-emerald-600 transition-all"
          style={{ height: Math.min(36, pullOffset * 0.5) }}
        >
          {pullOffset > 55 ? "Release to sync with Google Sheet" : "Pull down to sync..."}
        </div>
      )}

      <main className="mx-auto max-w-4xl px-4 pt-4">
        {needsReconnect && !session && !isDemoMode && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-400/50 bg-amber-50 px-4 py-2.5 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-200">
            <span>
              <strong>Showing saved Sheet data</strong> — tap to fetch live updates (no password or re-setup needed).
            </span>
            <button
              type="button"
              disabled={authLoading}
              onClick={() => handleGoogleSignIn(false)}
              className="rounded-xl bg-amber-500 px-3 py-1.5 text-xs font-bold text-amber-950 hover:bg-amber-400"
            >
              {authLoading ? "Syncing..." : "1-Tap Live Sync"}
            </button>
          </div>
        )}

        {activeTab === "today" && (
          <TodayTab
            snapshot={sync.snapshot}
            config={config}
            streakDays={sync.streakDays}
            dailyChecks={sync.dailyChecks}
            onLogEntry={sync.logQuickEntry}
            onRecordBudgetCheck={sync.recordDailyBudgetCheck}
          />
        )}

        {activeTab === "weekly" && (
          <WeeklyTab
            snapshot={sync.snapshot}
            config={config}
            onUpdateCategory={sync.updateTransactionCategory}
            onEditTransaction={sync.editTransaction}
            onDeleteTransaction={sync.deleteTransaction}
          />
        )}

        {activeTab === "monthly" && (
          <MonthlyTab
            snapshot={sync.snapshot}
            config={config}
            periodMode={sync.periodMode}
            onSwitchMonth={sync.switchMonthTab}
            onChangePeriodMode={sync.changePeriodMode}
          />
        )}

        {activeTab === "goals" && (
          <GoalsTab
            portfolio={sync.portfolio}
            snapshot={sync.snapshot}
            config={config}
            streakDays={sync.streakDays}
            dailyChecks={sync.dailyChecks}
            onLogSavings={sync.logQuickEntry}
            onUpdateVehicleGoal={handleUpdateVehicleGoal}
          />
        )}
      </main>

      <BottomNav
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <PaydayModal
        open={paydayOpen}
        onClose={() => setPaydayOpen(false)}
        snapshot={sync.snapshot}
        config={config}
      />

      <MoneyCoachDrawer
        open={coachOpen}
        onClose={() => setCoachOpen(false)}
        snapshot={sync.snapshot}
        portfolio={sync.portfolio}
        config={config}
        streakDays={sync.streakDays}
        periodMode={sync.periodMode}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        darkMode={darkMode}
        onToggleDarkMode={toggleDarkMode}
        config={config}
        provisioning={provisioning}
        isDemoMode={isDemoMode}
        onRerunWizard={() => setShowWizard(true)}
        onSignOut={handleSignOut}
        onWipeLocalData={handleWipeLocalData}
      />
    </div>
  );
}
