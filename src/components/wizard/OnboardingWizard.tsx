"use client";

import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  CloudCog,
  CreditCard,
  ExternalLink,
  FlaskConical,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Trash2,
  Wifi,
} from "lucide-react";
import {
  AppsScriptApiDisabledError,
  copyAndCustomizeTemplate,
  customizeSpreadsheetWithConfig,
  extractSpreadsheetId,
  linkExistingSpreadsheet,
  provisionAppsScriptWebApp,
  saveMetadataToSheet,
  syncConfigToExistingSheet,
  TemplateCopyRestrictedError,
  testWebhookConnection,
  WebhookTestResult,
} from "@/lib/googleApi";
import { generateAppsScript } from "@/lib/appsScriptGenerator";
import {
  extractSuggestedKeyword,
  parseBankSMSPreview,
  validateKeywordAgainstSms,
} from "@/lib/smsParserPreview";
import {
  ALL_CATEGORIES,
  CreditFacilityConfig,
  DepositVehicleType,
  PAYMENT_MODES,
  ProvisioningState,
  TransactionCategory,
  TransactionType,
  UserConfig,
} from "@/types/finance";

interface OnboardingWizardProps {
  initialConfig: UserConfig;
  initialProvisioning: ProvisioningState | null;
  accessToken: string | null;
  isDemoMode: boolean;
  onComplete: (config: UserConfig, provisioning: ProvisioningState) => void;
  onCancel?: () => void;
}

const SHORTCUT_MANUAL =
  process.env.NEXT_PUBLIC_SHORTCUT_MANUAL_URL ||
  "https://www.icloud.com/shortcuts/f4eaeaf6b54e4b07b282f4c193d44d6f";
const SHORTCUT_SMS =
  process.env.NEXT_PUBLIC_SHORTCUT_SMS_URL ||
  "https://www.icloud.com/shortcuts/f4eaeaf6b54e4b07b282f4c193d44d6f";

const SAMPLE_SMS_LIST = [
  {
    label: "UPI Debit",
    text: "Rs.450.00 debited from HDFC Bank A/c XX4321 on 01-12-26 via UPI/P2M/433120987654/Swiggy. Avl Bal Rs.32,400.00. Not you? Call 18002026161.",
  },
  {
    label: "UPI Credit",
    text: "Rs.1,200.00 credited to Federal Bank A/c XX1122 on 01-12-26 via UPI/P2A/433120987777/Rahul Refund. Avl Bal Rs.45,000.00.",
  },
  {
    label: "Debit Card",
    text: "Rs.850.00 spent using HDFC Bank Debit Card XX5511 at Shell Petrol on 01-12-26. Avl Bal Rs.31,550.00.",
  },
  {
    label: "Credit Card",
    text: "INR 1,280.00 spent on HDFC Credit Card XX8899 at Zepto on 01-12-26. To dispute call 1800123456. Avl Lmt INR 85,720.",
  },
  {
    label: "Salary Credit",
    text: "Federal Bank A/c XX1122 credited with INR 1,15,000.00 on 25-11-26 Info: NEFT SALARY NOV. Avl Bal INR 1,33,450.00.",
  },
];

const DEPOSIT_TYPES: DepositVehicleType[] = [
  "RD",
  "FD",
  "Post Office",
  "SIP",
  "PPF / NPS",
  "Other",
];

type ProvisionStepKey = "copy" | "patch" | "compile" | "deploy" | "done";

export function OnboardingWizard({
  initialConfig,
  initialProvisioning,
  accessToken,
  isDemoMode,
  onComplete,
  onCancel,
}: OnboardingWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4 | 5>(1);
  const [config, setConfig] = useState<UserConfig>(initialConfig);
  const [provisioning, setProvisioning] = useState<ProvisioningState | null>(initialProvisioning);

  // Step 3 Live SMS Tester state
  const [sampleSms, setSampleSms] = useState(SAMPLE_SMS_LIST[0].text);
  const parsedPreview = parseBankSMSPreview(sampleSms, config);

  // Step 5 Provisioning & Shortcuts state
  const [provisionStatus, setProvisionStatus] = useState<ProvisionStepKey | "idle">("idle");
  const [provisionError, setProvisionError] = useState<string | null>(null);
  const [api403Modal, setApi403Modal] = useState<{
    spreadsheetId: string;
    scriptId?: string;
    codeGs: string;
  } | null>(null);
  const [manualMode, setManualMode] = useState(false);
  const [manualExecUrl, setManualExecUrl] = useState(initialProvisioning?.webAppUrl || "");
  const [copiedCodeGs, setCopiedCodeGs] = useState(false);
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedKeyword, setCopiedKeyword] = useState<string | null>(null);
  const [pingStatus, setPingStatus] = useState<"idle" | "testing" | "ok" | "error">("idle");
  const [pingDetails, setPingDetails] = useState<WebhookTestResult | null>(null);
  const [trainSmsText, setTrainSmsText] = useState("");
  const [ruleKeywordDraft, setRuleKeywordDraft] = useState("");
  const [ruleBankDraft, setRuleBankDraft] = useState("");
  const [ruleTypeDraft, setRuleTypeDraft] = useState<TransactionType>("Debit");
  const [ruleModeDraft, setRuleModeDraft] = useState("UPI");
  const [ruleCategoryDraft, setRuleCategoryDraft] = useState<TransactionCategory>("Variable Expenses");
  const [ruleValidationError, setRuleValidationError] = useState<string | null>(null);
  const [newTagName, setNewTagName] = useState("");
  const [newTagCategory, setNewTagCategory] = useState<TransactionCategory>("Variable Expenses");
  const [newTagKeywords, setNewTagKeywords] = useState("");
  const [templateCopyFallback, setTemplateCopyFallback] = useState<string | null>(null);
  const [pastedCopiedSheet, setPastedCopiedSheet] = useState("");

  // Link Existing Setup state (Step 1)
  const [showLinkExisting, setShowLinkExisting] = useState(false);
  const [existingSheetInput, setExistingSheetInput] = useState(
    initialProvisioning?.spreadsheetId || ""
  );
  const [existingExecInput, setExistingExecInput] = useState(
    initialProvisioning?.webAppUrl || ""
  );
  const [linkingExisting, setLinkingExisting] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);

  const handleLinkExisting = async () => {
    setLinkError(null);
    if (isDemoMode || !accessToken) {
      setLinkError("Please sign in with Google first to link your personal Sheet.");
      return;
    }
    setLinkingExisting(true);
    try {
      const linked = await linkExistingSpreadsheet(
        accessToken,
        existingSheetInput,
        config,
        existingExecInput
      );
      onComplete(linked.config, linked.provisioning);
    } catch (err) {
      setLinkError(
        err instanceof Error ? err.message : "Could not read that Google Sheet. Check permissions."
      );
    } finally {
      setLinkingExisting(false);
    }
  };

  const bucketTotal =
    config.buckets.house +
    config.buckets.investment +
    config.buckets.travel +
    config.buckets.guiltFree +
    config.buckets.savings;

  const bnplEnabled = config.creditFacilities.some((f) => f.enabled && f.isBnpl);
  const automationKeywords = bnplEnabled
    ? ["debited", "credited", "spent", "availing"]
    : ["debited", "credited", "spent"];

  const handleCopyKeyword = async (kw: string) => {
    await navigator.clipboard.writeText(kw);
    setCopiedKeyword(kw);
    setTimeout(() => setCopiedKeyword(null), 1400);
  };

  const handleCopyWebhook = async (url?: string) => {
    const target = url || provisioning?.webAppUrl;
    if (!target) return;
    try {
      await navigator.clipboard.writeText(target);
      setCopiedWebhook(true);
      setTimeout(() => setCopiedWebhook(false), 2000);
    } catch {
      // clipboard permission may require explicit tap
    }
  };

  const runAutomatedProvisioning = async (reuseSpreadsheetId?: string, reuseScriptId?: string) => {
    if (isDemoMode || !accessToken) {
      const demoProv: ProvisioningState = {
        spreadsheetId: "demo-sheet-id",
        spreadsheetUrl: "https://docs.google.com/spreadsheets/",
        webAppUrl: "https://script.google.com/macros/s/demo-paydayflow/exec",
        provisionedAt: new Date().toISOString(),
      };
      setProvisioning(demoProv);
      setProvisionStatus("done");
      await handleCopyWebhook(demoProv.webAppUrl);
      return;
    }

    setProvisionError(null);
    setApi403Modal(null);
    setTemplateCopyFallback(null);

    try {
      let spreadsheetId = reuseSpreadsheetId || provisioning?.spreadsheetId;
      let spreadsheetUrl =
        provisioning?.spreadsheetUrl ||
        (spreadsheetId ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit` : "");

      if (!spreadsheetId) {
        setProvisionStatus("copy");
        const copied = await copyAndCustomizeTemplate(accessToken, config);
        spreadsheetId = copied.spreadsheetId;
        spreadsheetUrl = copied.spreadsheetUrl;
        setProvisionStatus("patch");
      }

      setProvisionStatus("compile");
      const deployed = await provisionAppsScriptWebApp(
        accessToken,
        spreadsheetId,
        config,
        reuseScriptId || provisioning?.scriptId
      );

      setProvisionStatus("deploy");
      const nextProv: ProvisioningState = {
        spreadsheetId,
        spreadsheetUrl,
        scriptId: deployed.scriptId,
        webAppUrl: deployed.webAppUrl,
        provisionedAt: new Date().toISOString(),
      };

      await saveMetadataToSheet(accessToken, spreadsheetId, {
        config,
        scriptId: deployed.scriptId,
        webAppUrl: deployed.webAppUrl,
        provisionedAt: nextProv.provisionedAt,
      });

      setProvisioning(nextProv);
      setProvisionStatus("done");
      await handleCopyWebhook(deployed.webAppUrl);

      // Immediately verify & run ?setup=1 so current month tab + trigger activate right away
      setPingStatus("testing");
      const verifyRes = await testWebhookConnection(deployed.webAppUrl);
      setPingDetails(verifyRes);
      setPingStatus(verifyRes.ok ? "ok" : "error");
    } catch (err) {
      setProvisionStatus("idle");
      if (err instanceof TemplateCopyRestrictedError) {
        setTemplateCopyFallback(err.copyUrl);
      } else if (err instanceof AppsScriptApiDisabledError) {
        const partialProv: ProvisioningState = {
          spreadsheetId: err.spreadsheetId,
          spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${err.spreadsheetId}/edit`,
          scriptId: err.scriptId,
          provisionedAt: new Date().toISOString(),
        };
        setProvisioning(partialProv);
        setApi403Modal({
          spreadsheetId: err.spreadsheetId,
          scriptId: err.scriptId,
          codeGs: err.codeGs,
        });
      } else {
        setProvisionError(err instanceof Error ? err.message : "Provisioning failed");
      }
    }
  };

  const handleSaveManualFallback = async () => {
    const trimmed = manualExecUrl.trim();
    if (!trimmed.startsWith("https://script.google.com/")) {
      setProvisionError("Please paste a valid https://script.google.com/.../exec URL");
      return;
    }

    const baseProv: ProvisioningState = {
      spreadsheetId: provisioning?.spreadsheetId || api403Modal?.spreadsheetId || "",
      spreadsheetUrl:
        provisioning?.spreadsheetUrl ||
        `https://docs.google.com/spreadsheets/d/${api403Modal?.spreadsheetId}/edit`,
      scriptId: provisioning?.scriptId || api403Modal?.scriptId,
      webAppUrl: trimmed,
      manualFallback: true,
      provisionedAt: new Date().toISOString(),
    };

    if (accessToken && baseProv.spreadsheetId) {
      await saveMetadataToSheet(accessToken, baseProv.spreadsheetId, {
        config,
        scriptId: baseProv.scriptId,
        webAppUrl: trimmed,
        provisionedAt: baseProv.provisionedAt,
      }).catch(() => {});
    }

    setProvisioning(baseProv);
    setApi403Modal(null);
    setManualMode(false);
    setProvisionStatus("done");
    await handleCopyWebhook(trimmed);
  };

  const handleTestConnection = async () => {
    const url = provisioning?.webAppUrl;
    if (!url) return;
    if (isDemoMode) {
      setPingStatus("ok");
      setPingDetails({ ok: true, sheetName: "Demo Financial Manager", activeTab: "Dec 2026" });
      return;
    }
    setPingStatus("testing");
    setPingDetails(null);
    const result = await testWebhookConnection(url);
    setPingDetails(result);
    setPingStatus(result.ok ? "ok" : "error");
  };

  const updateFacility = (idx: number, patch: Partial<UserConfig["creditFacilities"][0]>) => {
    setConfig((prev) => {
      const next = [...prev.creditFacilities] as UserConfig["creditFacilities"];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, creditFacilities: next };
    });
  };

  const updateBill = (idx: number, patch: Partial<UserConfig["recurringBills"][0]>) => {
    setConfig((prev) => {
      const next = [...prev.recurringBills];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, recurringBills: next };
    });
  };

  const updateVehicle = (idx: number, patch: Partial<UserConfig["investmentVehicles"][0]>) => {
    setConfig((prev) => {
      const next = [...prev.investmentVehicles] as UserConfig["investmentVehicles"];
      next[idx] = { ...next[idx], ...patch };
      return { ...prev, investmentVehicles: next };
    });
  };

  return (
    <div className="mx-auto max-w-2xl px-4 py-6 sm:py-10">
      {/* Header & Progress */}
      <div className="mb-5 flex items-center justify-between">
        <div>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/12 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
            <Sparkles className="h-3.5 w-3.5" />
            Step {step} of 5
          </span>
          <h1 className="mt-2 text-xl font-extrabold tracking-tight text-[var(--pf-text)] sm:text-2xl">
            {step === 1 && "Profile & Primary Banks"}
            {step === 2 && "Credit Cards & BNPL"}
            {step === 3 && "Payday Rollover & Live SMS Tester"}
            {step === 4 && "Bills, 5-Bucket Split & Opening Corpus"}
            {step === 5 && "1-Click Cloud Setup & Apple Shortcuts"}
          </h1>
        </div>

        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[var(--pf-border)] px-3 py-1.5 text-xs font-semibold text-[var(--pf-muted)] hover:text-[var(--pf-text)]"
          >
            Back to App
          </button>
        )}
      </div>

      {/* Stepper Bar */}
      <div className="mb-6 grid grid-cols-5 gap-1.5">
        {[1, 2, 3, 4, 5].map((s) => (
          <div
            key={s}
            className={`h-1.5 rounded-full transition-all ${
              s <= step ? "bg-emerald-500" : "bg-slate-200 dark:bg-slate-800"
            }`}
          />
        ))}
      </div>

      <AnimatePresence mode="wait">
        <motion.div
          key={step}
          initial={{ opacity: 0, x: 14 }}
          animate={{ opacity: 1, x: 0 }}
          exit={{ opacity: 0, x: -14 }}
          transition={{ duration: 0.18 }}
          className="bento-card p-5 sm:p-6"
        >
          {/* STEP 1: Profile & Banks */}
          {step === 1 && (
            <div className="space-y-4">
              {/* Quick Link Existing Google Sheet & Apps Script Banner */}
              <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/8 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Link2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-xs font-bold text-[var(--pf-text)]">
                      Already set up your Google Sheet, Apps Script & Shortcuts?
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowLinkExisting((v) => !v)}
                    className="rounded-xl bg-emerald-600 px-3 py-1.5 text-[11px] font-bold text-white transition hover:bg-emerald-500"
                  >
                    {showLinkExisting ? "Hide" : "Link Existing Sheet"}
                  </button>
                </div>

                {showLinkExisting && (
                  <div className="mt-3 space-y-2.5 border-t border-emerald-500/20 pt-3">
                    <div>
                      <label className="text-[11px] font-bold text-[var(--pf-text)]">
                        Existing Google Sheet URL or Spreadsheet ID
                      </label>
                      <input
                        type="text"
                        value={existingSheetInput}
                        onChange={(e) => setExistingSheetInput(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/.../edit or Sheet ID"
                        className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-[var(--pf-text)]">
                        Existing Apps Script Webhook URL (optional)
                      </label>
                      <input
                        type="url"
                        value={existingExecInput}
                        onChange={(e) => setExistingExecInput(e.target.value)}
                        placeholder="https://script.google.com/macros/s/.../exec"
                        className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                      />
                    </div>
                    {linkError && (
                      <p className="text-xs font-semibold text-red-600 dark:text-red-400">
                        {linkError}
                      </p>
                    )}
                    <button
                      type="button"
                      disabled={linkingExisting || !existingSheetInput.trim()}
                      onClick={handleLinkExisting}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 py-2.5 text-xs font-bold text-white transition hover:bg-emerald-500 disabled:opacity-50"
                    >
                      {linkingExisting ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Reading & Linking Sheet...</span>
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Verify & Link Existing Setup</span>
                        </>
                      )}
                    </button>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="text-xs font-bold text-[var(--pf-text)]">First Name</label>
                  <input
                    type="text"
                    value={config.firstName}
                    onChange={(e) => setConfig({ ...config, firstName: e.target.value })}
                    placeholder="e.g. Vishnu"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">Timezone</label>
                  <input
                    type="text"
                    value={config.timezone}
                    onChange={(e) => setConfig({ ...config, timezone: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">Currency</label>
                  <input
                    type="text"
                    value={config.currencySymbol}
                    onChange={(e) => setConfig({ ...config, currencySymbol: e.target.value })}
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Salary / Savings Bank Name
                  </label>
                  <input
                    type="text"
                    value={config.salaryBankName}
                    onChange={(e) => setConfig({ ...config, salaryBankName: e.target.value })}
                    placeholder="e.g. Federal Bank"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-sm text-[var(--pf-text)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Salary Account Last 4 Digits
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={config.salaryBankLast4}
                    onChange={(e) => setConfig({ ...config, salaryBankLast4: e.target.value })}
                    placeholder="e.g. 1122"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-sm tabular-nums text-[var(--pf-text)]"
                  />
                </div>
                <div>
                  <label className="text-[11px] font-semibold text-[var(--pf-muted)]">
                    Salary Bank Debit Card Last 4 (Optional)
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={config.salaryBankDebitLast4 || ""}
                    onChange={(e) =>
                      setConfig({ ...config, salaryBankDebitLast4: e.target.value })
                    }
                    placeholder="e.g. 7788"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs tabular-nums text-[var(--pf-text)]"
                  />
                </div>

                <div className="sm:col-span-2 border-t border-[var(--pf-border)] pt-2" />

                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Spending Bank Name
                  </label>
                  <input
                    type="text"
                    value={config.spendingBankName}
                    onChange={(e) => setConfig({ ...config, spendingBankName: e.target.value })}
                    placeholder="e.g. HDFC Bank"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-sm text-[var(--pf-text)]"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Spending Account Last 4 Digits
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={config.spendingBankLast4}
                    onChange={(e) => setConfig({ ...config, spendingBankLast4: e.target.value })}
                    placeholder="e.g. 4321"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-sm tabular-nums text-[var(--pf-text)]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="text-[11px] font-semibold text-[var(--pf-muted)]">
                    Spending Bank Debit Card Last 4 (Tracks Debit Card spends separately)
                  </label>
                  <input
                    type="text"
                    maxLength={4}
                    value={config.spendingBankDebitLast4 || ""}
                    onChange={(e) =>
                      setConfig({ ...config, spendingBankDebitLast4: e.target.value })
                    }
                    placeholder="e.g. 5511 (optional)"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs tabular-nums text-[var(--pf-text)]"
                  />
                </div>
              </div>

              {/* Extra Banks (Multi-Bank Support) */}
              <div className="space-y-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--pf-text)]">
                    Additional Bank Accounts & Debit Cards ({(config.extraBanks || []).length})
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        extraBanks: [
                          ...(config.extraBanks || []),
                          {
                            id: `bank-${Date.now()}`,
                            name: "",
                            last4: "",
                            debitCardLast4: "",
                            smsKeyword: "",
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1 text-[11px] font-bold text-emerald-600"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add Bank</span>
                  </button>
                </div>

                {(config.extraBanks || []).map((eb, idx) => (
                  <div
                    key={eb.id}
                    className="grid grid-cols-2 gap-2 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-2.5 sm:grid-cols-5"
                  >
                    <input
                      type="text"
                      value={eb.name}
                      onChange={(e) => {
                        const next = [...(config.extraBanks || [])];
                        next[idx] = { ...next[idx], name: e.target.value };
                        setConfig({ ...config, extraBanks: next });
                      }}
                      placeholder="Bank Name"
                      className="col-span-2 rounded-lg border border-[var(--pf-border)] px-2 py-1 text-xs sm:col-span-1"
                    />
                    <input
                      type="text"
                      maxLength={4}
                      value={eb.last4}
                      onChange={(e) => {
                        const next = [...(config.extraBanks || [])];
                        next[idx] = { ...next[idx], last4: e.target.value };
                        setConfig({ ...config, extraBanks: next });
                      }}
                      placeholder="A/c Last 4"
                      className="rounded-lg border border-[var(--pf-border)] px-2 py-1 text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      maxLength={4}
                      value={eb.debitCardLast4 || ""}
                      onChange={(e) => {
                        const next = [...(config.extraBanks || [])];
                        next[idx] = { ...next[idx], debitCardLast4: e.target.value };
                        setConfig({ ...config, extraBanks: next });
                      }}
                      placeholder="Debit Card 4"
                      className="rounded-lg border border-[var(--pf-border)] px-2 py-1 text-xs tabular-nums"
                    />
                    <input
                      type="text"
                      value={eb.smsKeyword || ""}
                      onChange={(e) => {
                        const next = [...(config.extraBanks || [])];
                        next[idx] = { ...next[idx], smsKeyword: e.target.value };
                        setConfig({ ...config, extraBanks: next });
                      }}
                      placeholder="SMS aliases"
                      className="rounded-lg border border-[var(--pf-border)] px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setConfig({
                          ...config,
                          extraBanks: (config.extraBanks || []).filter((_, i) => i !== idx),
                        })
                      }
                      className="inline-flex items-center justify-center rounded-lg bg-red-500/10 text-red-500"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="text-xs font-bold text-[var(--pf-text)]">
                  Optional: Own Mobile Last 5 Digits (Auto-skip self-transfer credit SMS)
                </label>
                <input
                  type="text"
                  maxLength={5}
                  value={config.selfMobileLast5}
                  onChange={(e) => setConfig({ ...config, selfMobileLast5: e.target.value })}
                  placeholder="e.g. 98765 (optional)"
                  className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm tabular-nums text-[var(--pf-text)]"
                />
              </div>
            </div>
          )}

          {/* STEP 2: Credit Cards & BNPL (Toggleable + Unlimited Extra Cards) */}
          {step === 2 && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-[var(--pf-muted)]">
                  Use the switch on each card to turn it ON or OFF. Need more than 3 cards? Add extra cards below.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    setConfig({
                      ...config,
                      extraCreditFacilities: [
                        ...(config.extraCreditFacilities || []),
                        {
                          id: `cc-extra-${Date.now()}`,
                          enabled: true,
                          name: "",
                          last4: "",
                          smsKeyword: "",
                          limit: 50000,
                          isBnpl: false,
                        },
                      ],
                    })
                  }
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-500/15 dark:text-emerald-300"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add Card / BNPL</span>
                </button>
              </div>

              {[
                ...config.creditFacilities.map((fac, idx) => ({ fac, isExtra: false, idx })),
                ...(config.extraCreditFacilities || []).map((fac, idx) => ({
                  fac,
                  isExtra: true,
                  idx,
                })),
              ].map(({ fac, isExtra, idx }) => {
                const patchCard = (patch: Partial<CreditFacilityConfig>) => {
                  if (!isExtra) {
                    updateFacility(idx, patch);
                  } else {
                    const next = [...(config.extraCreditFacilities || [])];
                    next[idx] = { ...next[idx], ...patch };
                    setConfig({ ...config, extraCreditFacilities: next });
                  }
                };

                return (
                  <div
                    key={fac.id}
                    className={`rounded-2xl border p-4 transition ${
                      fac.enabled
                        ? "border-[var(--pf-border)] bg-[var(--pf-subtle)]"
                        : "border-dashed border-[var(--pf-border)] opacity-65"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <CreditCard className="h-4 w-4 text-emerald-600" />
                        <span className="text-xs font-extrabold text-[var(--pf-text)]">
                          {isExtra ? `Extra Card ${idx + 1}` : `Card Slot ${idx + 1}`}
                        </span>
                      </div>

                      <div className="flex items-center gap-3">
                        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-[var(--pf-muted)]">
                          <input
                            type="checkbox"
                            checked={fac.isBnpl}
                            onChange={(e) => patchCard({ isBnpl: e.target.checked })}
                            className="rounded accent-amber-500"
                          />
                          BNPL / Credit Line
                        </label>

                        {/* Real iOS-style Sliding Toggle Switch */}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={fac.enabled}
                          onClick={() => patchCard({ enabled: !fac.enabled })}
                          className="inline-flex items-center gap-2"
                        >
                          <span
                            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                              fac.enabled
                                ? "bg-emerald-600"
                                : "bg-slate-300 dark:bg-slate-700"
                            }`}
                          >
                            <span
                              className={`inline-block h-4 w-4 transform rounded-full bg-white shadow-xs transition-transform ${
                                fac.enabled ? "translate-x-6" : "translate-x-1"
                              }`}
                            />
                          </span>
                          <span
                            className={`text-[11px] font-bold ${
                              fac.enabled
                                ? "text-emerald-700 dark:text-emerald-400"
                                : "text-[var(--pf-muted)]"
                            }`}
                          >
                            {fac.enabled ? "Active" : "Off"}
                          </span>
                        </button>

                        {isExtra && (
                          <button
                            type="button"
                            aria-label="Remove extra card"
                            onClick={() =>
                              setConfig({
                                ...config,
                                extraCreditFacilities: (config.extraCreditFacilities || []).filter(
                                  (_, i) => i !== idx
                                ),
                              })
                            }
                            className="text-red-500 hover:text-red-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {fac.enabled && (
                      <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                        <div className="col-span-2 sm:col-span-1">
                          <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                            Card Name
                          </label>
                          <input
                            type="text"
                            value={fac.name}
                            onChange={(e) => patchCard({ name: e.target.value })}
                            placeholder="e.g. SBI Cashback"
                            className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs text-[var(--pf-text)]"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                            Last 4 Digits
                          </label>
                          <input
                            type="text"
                            maxLength={4}
                            value={fac.last4}
                            onChange={(e) => patchCard({ last4: e.target.value })}
                            placeholder="8899"
                            className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs tabular-nums text-[var(--pf-text)]"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                            SMS Keyword
                          </label>
                          <input
                            type="text"
                            value={fac.smsKeyword}
                            onChange={(e) => patchCard({ smsKeyword: e.target.value })}
                            placeholder="e.g. SBI Card"
                            className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs text-[var(--pf-text)]"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                            Limit ({config.currencySymbol})
                          </label>
                          <input
                            type="number"
                            value={fac.limit}
                            onChange={(e) =>
                              patchCard({ limit: Number(e.target.value) || 0 })
                            }
                            className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs tabular-nums text-[var(--pf-text)]"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* STEP 3: Payday Rollover, Preview Simulator & Teach PaydayFlow Your SMS Patterns */}
          {step === 3 && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Salary Rollover Trigger Day (1–31)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={31}
                    value={config.rolloverDay}
                    onChange={(e) =>
                      setConfig({
                        ...config,
                        rolloverDay: Math.min(31, Math.max(1, Number(e.target.value) || 25)),
                      })
                    }
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm font-bold tabular-nums text-[var(--pf-text)]"
                  />
                  <p className="mt-1 text-[11px] text-[var(--pf-muted)]">
                    Salary received on/after day {config.rolloverDay} opens next month&apos;s tab automatically.
                  </p>
                </div>

                <div>
                  <label className="text-xs font-bold text-[var(--pf-text)]">
                    Salary SMS Keywords (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={config.salarySmsKeyword}
                    onChange={(e) => setConfig({ ...config, salarySmsKeyword: e.target.value })}
                    placeholder="e.g. SALARY, PAYROLL, ACME CORP"
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-sm text-[var(--pf-text)]"
                  />
                </div>
              </div>

              {/* Box 1: Preview Simulator (Test Only) */}
              <div className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-extrabold text-[var(--pf-text)]">
                      <FlaskConical className="h-4 w-4 text-emerald-600" />
                      <span>Preview How PaydayFlow Reads an SMS</span>
                      <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Test Only
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-[var(--pf-muted)]">
                      This box is only to preview how PaydayFlow currently reads an SMS and chooses its category. Nothing typed here is saved.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {SAMPLE_SMS_LIST.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => setSampleSms(s.text)}
                        className="rounded-full border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--pf-text)] hover:border-emerald-500"
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>

                <textarea
                  rows={2}
                  value={sampleSms}
                  onChange={(e) => setSampleSms(e.target.value)}
                  placeholder="Paste any SMS here just to preview what PaydayFlow extracts..."
                  className="mt-2.5 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                />

                {parsedPreview.skipped ? (
                  <div className="mt-2 rounded-xl bg-amber-100 px-3 py-2 text-xs font-semibold text-amber-900 dark:bg-amber-500/20 dark:text-amber-300">
                    Skipped: {parsedPreview.skipReason}
                  </div>
                ) : (
                  <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">
                    <div className="rounded-xl bg-[var(--pf-surface)] p-2">
                      <span className="text-[10px] text-[var(--pf-muted)]">Bank</span>
                      <p className="truncate font-bold">{parsedPreview.bank}</p>
                    </div>
                    <div className="rounded-xl bg-[var(--pf-surface)] p-2">
                      <span className="text-[10px] text-[var(--pf-muted)]">Type & Mode</span>
                      <p className="truncate font-bold">
                        {parsedPreview.type} • {parsedPreview.mode}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[var(--pf-surface)] p-2">
                      <span className="text-[10px] text-[var(--pf-muted)]">Amount</span>
                      <p className="font-extrabold tabular-nums text-emerald-600">
                        {config.currencySymbol}
                        {parsedPreview.amount.toLocaleString("en-IN")}
                      </p>
                    </div>
                    <div className="rounded-xl bg-[var(--pf-surface)] p-2">
                      <span className="text-[10px] text-[var(--pf-muted)]">Merchant</span>
                      <p className="truncate font-bold">{parsedPreview.merchant}</p>
                    </div>
                    <div className="col-span-2 rounded-xl bg-[var(--pf-surface)] p-2">
                      <span className="text-[10px] text-[var(--pf-muted)]">Category</span>
                      <p className="truncate font-bold text-emerald-600 dark:text-emerald-400">
                        {parsedPreview.category}
                      </p>
                    </div>
                  </div>
                )}
              </div>

              {/* Box 2: Teach PaydayFlow Your Real Bank, Card, EMI & Loan SMS Patterns */}
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/5 p-4 space-y-3">
                <div>
                  <h3 className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300">
                    Teach PaydayFlow Your Real SMS Formats
                  </h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-[var(--pf-muted)]">
                    To make auto-logging 100% accurate for your accounts, paste 1 example message each for:
                    <strong className="text-[var(--pf-text)]">
                      {" "}UPI Debit &amp; UPI Credit (per bank), Bank Transfer Debit &amp; Credit (IMPS/NEFT), Credit Card spends &amp; bill payments (per card/BNPL), Loan / EMI payments, and RD / FD / SIP alerts.
                    </strong>
                  </p>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-[var(--pf-text)]">
                    1. Paste 1 Real Bank / Card / UPI / EMI SMS Message
                  </label>
                  <textarea
                    rows={3}
                    value={trainSmsText}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTrainSmsText(val);
                      setRuleValidationError(null);
                      if (val.trim()) {
                        const detected = parseBankSMSPreview(val, config);
                        const suggestedKw = extractSuggestedKeyword(val, config);
                        setRuleKeywordDraft(suggestedKw);
                        if (!detected.skipped) {
                          setRuleBankDraft(detected.bank);
                          setRuleTypeDraft(detected.type);
                          setRuleModeDraft(detected.mode);
                          setRuleCategoryDraft(detected.category);
                        }
                      }
                    }}
                    placeholder="Paste a real SMS message here — PaydayFlow will automatically find its unique keyword and pre-fill the fields below..."
                    className="mt-1 w-full rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3 text-xs text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                  />
                </div>

                {trainSmsText.trim() && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3">
                    <div>
                      <label className="text-[11px] font-bold text-[var(--pf-text)]">
                        2. Unique Keyword Found in This SMS (Editable)
                      </label>
                      <input
                        type="text"
                        value={ruleKeywordDraft}
                        onChange={(e) => {
                          setRuleKeywordDraft(e.target.value);
                          setRuleValidationError(null);
                        }}
                        placeholder="e.g. Swiggy, XX510, BIL*INFT*..."
                        className="mt-1 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-3 py-2 text-xs font-semibold text-[var(--pf-text)] focus:border-emerald-500 focus:outline-none"
                      />
                      <p className="mt-1 text-[10px] text-[var(--pf-muted)]">
                        PaydayFlow uses this exact word/phrase to recognize future SMS messages like this one.
                      </p>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                      <div>
                        <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                          Bank / Card
                        </label>
                        <input
                          type="text"
                          value={ruleBankDraft}
                          onChange={(e) => setRuleBankDraft(e.target.value)}
                          placeholder="e.g. Axis"
                          className="mt-1 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2.5 py-1.5 text-xs"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-[var(--pf-muted)]">Type</label>
                        <select
                          value={ruleTypeDraft}
                          onChange={(e) => setRuleTypeDraft(e.target.value as TransactionType)}
                          className="mt-1 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2 py-1.5 text-xs"
                        >
                          <option value="Debit">Debit</option>
                          <option value="Credit">Credit</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-[var(--pf-muted)]">Mode</label>
                        <select
                          value={ruleModeDraft}
                          onChange={(e) => setRuleModeDraft(e.target.value)}
                          className="mt-1 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2 py-1.5 text-xs"
                        >
                          {PAYMENT_MODES.map((m) => (
                            <option key={m} value={m}>
                              {m}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-[var(--pf-muted)]">
                          Category
                        </label>
                        <select
                          value={ruleCategoryDraft}
                          onChange={(e) =>
                            setRuleCategoryDraft(e.target.value as TransactionCategory)
                          }
                          className="mt-1 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2 py-1.5 text-xs"
                        >
                          {ALL_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {ruleValidationError && (
                      <div className="flex items-start gap-2 rounded-xl bg-red-500/10 p-2.5 text-xs font-semibold text-red-600 dark:text-red-400">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{ruleValidationError}</span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        const kw = ruleKeywordDraft.trim();
                        if (!kw) {
                          setRuleValidationError(
                            "Please enter a unique keyword that appears inside the SMS message above."
                          );
                          return;
                        }
                        const check = validateKeywordAgainstSms(kw, trainSmsText);
                        if (!check.valid) {
                          setRuleValidationError(
                            `Keyword "${check.missingKeywords.join(", ")}" does not appear in the SMS message you pasted above. Please edit it to match text inside that SMS.`
                          );
                          return;
                        }
                        const nextRule = {
                          id: `rule-${Date.now()}`,
                          sampleSms: trainSmsText.trim(),
                          keyword: kw,
                          bank: (ruleBankDraft || config.spendingBankName || "Bank").trim(),
                          type: ruleTypeDraft,
                          category: ruleCategoryDraft,
                          mode: ruleModeDraft,
                        };
                        setConfig({
                          ...config,
                          customSmsRules: [...(config.customSmsRules || []), nextRule],
                        });
                        setTrainSmsText("");
                        setRuleKeywordDraft("");
                        setRuleBankDraft("");
                        setRuleValidationError(null);
                      }}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      <span>Save This SMS Pattern to PaydayFlow</span>
                    </button>
                  </div>
                )}

                {(config.customSmsRules || []).length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] font-bold text-[var(--pf-text)]">
                      Saved Custom SMS Patterns ({(config.customSmsRules || []).length})
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {(config.customSmsRules || []).map((r) => (
                        <span
                          key={r.id}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1 text-[11px]"
                        >
                          <span className="font-bold">{r.keyword}</span>
                          <span className="text-[var(--pf-muted)]">
                            → {r.bank} • {r.type} • {r.mode} • {r.category}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig({
                                ...config,
                                customSmsRules: (config.customSmsRules || []).filter(
                                  (item) => item.id !== r.id
                                ),
                              })
                            }
                            className="text-red-500"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* STEP 4: Recurring Bills, 5-Bucket Split & Opening Corpus */}
          {step === 4 && (
            <div className="space-y-5">
              {/* 6 Recurring Bills */}
              <div>
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--pf-muted)]">
                  6 Recurring Bills (M18:O23)
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {config.recurringBills.map((bill, idx) => (
                    <div
                      key={bill.id}
                      className="rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-2.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <input
                          type="text"
                          value={bill.label}
                          onChange={(e) => updateBill(idx, { label: e.target.value })}
                          className="w-1/2 bg-transparent text-xs font-bold text-[var(--pf-text)] focus:outline-none"
                        />
                        <input
                          type="number"
                          min={0}
                          value={bill.amount}
                          onChange={(e) =>
                            updateBill(idx, { amount: Number(e.target.value) || 0 })
                          }
                          placeholder="0"
                          className="w-24 rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-right text-xs font-bold tabular-nums text-[var(--pf-text)]"
                        />
                      </div>
                      <input
                        type="text"
                        value={bill.smsKeyword}
                        onChange={(e) => updateBill(idx, { smsKeyword: e.target.value })}
                        placeholder="SMS keyword (optional)"
                        className="mt-1.5 w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-[11px] text-[var(--pf-muted)]"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Investment Vehicles (RDs, FDs, Post Office, SIPs, PPF) */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--pf-muted)]">
                    Deposits & Investments (RD, FD, Post Office, SIP, PPF)
                  </h3>
                  <button
                    type="button"
                    onClick={() =>
                      setConfig({
                        ...config,
                        extraVehicles: [
                          ...(config.extraVehicles || []),
                          {
                            id: `inv-extra-${Date.now()}`,
                            name: "Post Office / FD",
                            vehicleType: "FD",
                            openingCorpus: 0,
                            smsKeyword: "FD,Fixed Deposit,Post Office",
                            targetAmount: 0,
                          },
                        ],
                      })
                    }
                    className="inline-flex items-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2.5 py-1 text-[11px] font-bold text-emerald-600"
                  >
                    <Plus className="h-3 w-3" />
                    <span>Add FD / Post Office / SIP</span>
                  </button>
                </div>

                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {config.investmentVehicles.map((v, idx) => (
                    <div
                      key={v.id}
                      className="space-y-1.5 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3"
                    >
                      <div className="flex items-center gap-1.5">
                        <select
                          value={v.vehicleType || "RD"}
                          onChange={(e) =>
                            updateVehicle(idx, {
                              vehicleType: e.target.value as DepositVehicleType,
                            })
                          }
                          className="rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-1.5 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400"
                        >
                          {DEPOSIT_TYPES.map((dt) => (
                            <option key={dt} value={dt}>
                              {dt}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          value={v.name}
                          onChange={(e) => updateVehicle(idx, { name: e.target.value })}
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-xs font-bold text-[var(--pf-text)]"
                        />
                      </div>
                      <input
                        type="number"
                        min={0}
                        value={v.openingCorpus}
                        onChange={(e) =>
                          updateVehicle(idx, { openingCorpus: Number(e.target.value) || 0 })
                        }
                        placeholder="Opening Seed"
                        className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-xs font-semibold tabular-nums text-[var(--pf-text)]"
                      />
                      <input
                        type="text"
                        value={v.smsKeyword}
                        onChange={(e) => updateVehicle(idx, { smsKeyword: e.target.value })}
                        placeholder="SMS keyword"
                        className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-[11px] text-[var(--pf-muted)]"
                      />
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="number"
                          min={0}
                          value={v.targetAmount}
                          onChange={(e) =>
                            updateVehicle(idx, { targetAmount: Number(e.target.value) || 0 })
                          }
                          placeholder="Goal (0=ongoing)"
                          title="Goal Amount (0 = ongoing)"
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-[11px] tabular-nums text-[var(--pf-text)]"
                        />
                        <input
                          type="date"
                          value={v.targetDate || ""}
                          onChange={(e) =>
                            updateVehicle(idx, { targetDate: e.target.value || undefined })
                          }
                          title="Optional Target End Date"
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-1.5 py-1 text-[10px] text-[var(--pf-muted)]"
                        />
                      </div>
                    </div>
                  ))}
                </div>

                {/* Extra FD / Post Office / PPF Deposits */}
                {(config.extraVehicles || []).length > 0 && (
                  <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {(config.extraVehicles || []).map((ev, eIdx) => (
                      <div
                        key={ev.id}
                        className="space-y-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3"
                      >
                        <div className="flex items-center justify-between gap-1">
                          <select
                            value={ev.vehicleType || "FD"}
                            onChange={(e) => {
                              const next = [...(config.extraVehicles || [])];
                              next[eIdx] = {
                                ...next[eIdx],
                                vehicleType: e.target.value as DepositVehicleType,
                              };
                              setConfig({ ...config, extraVehicles: next });
                            }}
                            className="rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-1.5 py-1 text-[10px] font-bold text-emerald-700"
                          >
                            {DEPOSIT_TYPES.map((dt) => (
                              <option key={dt} value={dt}>
                                {dt}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={() =>
                              setConfig({
                                ...config,
                                extraVehicles: (config.extraVehicles || []).filter(
                                  (_, i) => i !== eIdx
                                ),
                              })
                            }
                            className="text-red-500"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          type="text"
                          value={ev.name}
                          onChange={(e) => {
                            const next = [...(config.extraVehicles || [])];
                            next[eIdx] = { ...next[eIdx], name: e.target.value };
                            setConfig({ ...config, extraVehicles: next });
                          }}
                          placeholder="Deposit Name"
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-xs font-bold"
                        />
                        <input
                          type="number"
                          min={0}
                          value={ev.openingCorpus}
                          onChange={(e) => {
                            const next = [...(config.extraVehicles || [])];
                            next[eIdx] = {
                              ...next[eIdx],
                              openingCorpus: Number(e.target.value) || 0,
                            };
                            setConfig({ ...config, extraVehicles: next });
                          }}
                          placeholder="Current Balance"
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-xs tabular-nums"
                        />
                        <input
                          type="text"
                          value={ev.smsKeyword}
                          onChange={(e) => {
                            const next = [...(config.extraVehicles || [])];
                            next[eIdx] = { ...next[eIdx], smsKeyword: e.target.value };
                            setConfig({ ...config, extraVehicles: next });
                          }}
                          placeholder="SMS keywords (comma-sep)"
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-[11px]"
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Custom Category Tags (Sheet-safe mapping) */}
              <div className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--pf-muted)]">
                  Custom Categories &amp; Keywords (Auto-Synced to Your Automation)
                </h3>
                <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
                  <input
                    type="text"
                    value={newTagName}
                    onChange={(e) => setNewTagName(e.target.value)}
                    placeholder="Tag (e.g. Pets, Gym)"
                    className="rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <select
                    value={newTagCategory}
                    onChange={(e) => setNewTagCategory(e.target.value as TransactionCategory)}
                    className="rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1.5 text-xs"
                  >
                    {ALL_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        Sheet: {c}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={newTagKeywords}
                    onChange={(e) => setNewTagKeywords(e.target.value)}
                    placeholder="Keywords (e.g. petshop,vet)"
                    className="rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newTagName.trim()) return;
                      setConfig({
                        ...config,
                        customCategories: [
                          ...(config.customCategories || []),
                          {
                            id: `cat-${Date.now()}`,
                            tagName: newTagName.trim(),
                            sheetCategory: newTagCategory,
                            smsKeywords: newTagKeywords.trim() || newTagName.trim(),
                          },
                        ],
                      });
                      setNewTagName("");
                      setNewTagKeywords("");
                    }}
                    className="inline-flex items-center justify-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Add</span>
                  </button>
                </div>

                {(config.customCategories || []).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {(config.customCategories || []).map((t) => (
                      <span
                        key={t.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1 text-[11px]"
                      >
                        <strong>{t.tagName}</strong> → {t.sheetCategory} ({t.smsKeywords})
                        <button
                          type="button"
                          onClick={() =>
                            setConfig({
                              ...config,
                              customCategories: (config.customCategories || []).filter(
                                (item) => item.id !== t.id
                              ),
                            })
                          }
                          className="text-red-500"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              {/* 5-Bucket Split */}
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-extrabold uppercase tracking-wider text-[var(--pf-muted)]">
                    5-Bucket Payday Split (%)
                  </h3>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-xs font-extrabold tabular-nums ${
                      bucketTotal === 100
                        ? "bg-emerald-500/15 text-emerald-600"
                        : "bg-red-500/15 text-red-500"
                    }`}
                  >
                    Total: {bucketTotal}% {bucketTotal === 100 ? "✓" : "(Must = 100%)"}
                  </span>
                </div>

                <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {(
                    [
                      ["house", "House"],
                      ["investment", "Invest"],
                      ["travel", "Travel"],
                      ["guiltFree", "Guilt-Free"],
                      ["savings", "Emergency"],
                    ] as const
                  ).map(([key, label]) => (
                    <div
                      key={key}
                      className="rounded-xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-2.5"
                    >
                      <label className="text-[10px] font-bold text-[var(--pf-muted)]">{label}</label>
                      <div className="mt-1 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          max={100}
                          value={config.buckets[key]}
                          onChange={(e) =>
                            setConfig({
                              ...config,
                              buckets: { ...config.buckets, [key]: Number(e.target.value) || 0 },
                            })
                          }
                          className="w-full rounded-lg border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2 py-1 text-sm font-extrabold tabular-nums text-[var(--pf-text)]"
                        />
                        <span className="text-xs font-bold text-[var(--pf-muted)]">%</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* STEP 5: Automated 1-Click Cloud Setup & Apple Shortcuts Install */}
          {step === 5 && (
            <div className="space-y-5">
              {/* 5A: Automated Google Provisioning */}
              <div className="rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <CloudCog className="h-5 w-5 text-emerald-600" />
                    <div>
                      <h3 className="text-sm font-extrabold text-[var(--pf-text)]">
                        Step 5A: Private Google Cloud Setup
                      </h3>
                      <p className="text-[11px] text-[var(--pf-muted)]">
                        Copies Starter Template, patches your Sheet, and deploys your personal webhook
                      </p>
                    </div>
                  </div>

                  {provisionStatus !== "done" && (
                    <div className="flex flex-wrap gap-2">
                      {initialProvisioning && initialProvisioning.spreadsheetId !== "demo-sheet-id" && (
                        <button
                          type="button"
                          disabled={provisionStatus !== "idle"}
                          onClick={async () => {
                            if (!accessToken || isDemoMode) return;
                            setProvisionError(null);
                            setProvisionStatus("patch");
                            try {
                              await syncConfigToExistingSheet(
                                accessToken,
                                initialProvisioning.spreadsheetId,
                                config,
                                initialProvisioning
                              );
                              await runAutomatedProvisioning(
                                initialProvisioning.spreadsheetId,
                                initialProvisioning.scriptId
                              );
                            } catch (e) {
                              setProvisionStatus("idle");
                              setProvisionError(
                                e instanceof Error ? e.message : "Failed to update & redeploy"
                              );
                            }
                          }}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-amber-950 shadow-sm hover:bg-amber-400 disabled:opacity-60"
                        >
                          <RefreshCw className="h-3.5 w-3.5" />
                          <span>Update Sheet & Redeploy Script</span>
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={provisionStatus !== "idle"}
                        onClick={() => runAutomatedProvisioning()}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                      >
                        {provisionStatus !== "idle" ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            <span>Provisioning...</span>
                          </>
                        ) : (
                          <>
                            <Rocket className="h-3.5 w-3.5" />
                            <span>1-Click Cloud Setup</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {/* Live Progress Stepper */}
                <div className="mt-3 grid grid-cols-2 gap-2 text-[11px] sm:grid-cols-4">
                  {[
                    { key: "copy", label: "1. Copy Sheet" },
                    { key: "patch", label: "2. Customize Cells" },
                    { key: "compile", label: "3. Build Automation" },
                    { key: "deploy", label: "4. Deploy & Start" },
                  ].map((s, idx) => {
                    const order = ["idle", "copy", "patch", "compile", "deploy", "done"];
                    const curIdx = order.indexOf(provisionStatus);
                    const done = curIdx > idx + 1 || provisionStatus === "done";
                    const active = curIdx === idx + 1;
                    return (
                      <div
                        key={s.key}
                        className={`flex items-center gap-1.5 rounded-xl border px-2.5 py-2 font-semibold ${
                          done
                            ? "border-emerald-500/40 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300"
                            : active
                            ? "border-amber-400 bg-amber-50 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200"
                            : "border-[var(--pf-border)] bg-[var(--pf-surface)] text-[var(--pf-muted)]"
                        }`}
                      >
                        {done ? (
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                        ) : active ? (
                          <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" />
                        ) : (
                          <span className="h-2 w-2 shrink-0 rounded-full bg-slate-300 dark:bg-slate-700" />
                        )}
                        <span className="truncate">{s.label}</span>
                      </div>
                    );
                  })}
                </div>

                {provisionError && (
                  <div className="mt-3 flex items-start gap-2 rounded-xl bg-red-500/10 p-3 text-xs text-red-600 dark:text-red-400">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                    <span>{provisionError}</span>
                  </div>
                )}

                {/* 1-Tap Copy Fallback when Google drive.file scope restricts cross-account template copy */}
                {templateCopyFallback && (
                  <div className="mt-3 space-y-3 rounded-2xl border border-amber-400/60 bg-amber-50 p-4 dark:bg-amber-950/30">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <h4 className="text-xs font-extrabold text-amber-950 dark:text-amber-200">
                          Quick 2-Step Template Copy (Google Privacy Scope)
                        </h4>
                        <p className="mt-0.5 text-[11px] text-amber-900/80 dark:text-amber-300/80">
                          Google&apos;s minimal Drive permission prevents auto-copying another account&apos;s template directly. Tap Step 1 below to make your own copy in Google Sheets, then paste its link in Step 2!
                        </p>
                      </div>
                    </div>

                    <a
                      href={templateCopyFallback}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3.5 py-2 text-xs font-bold text-amber-950 hover:bg-amber-400"
                    >
                      <span>1. Make a Copy in Google Sheets</span>
                      <ExternalLink className="h-3.5 w-3.5" />
                    </a>

                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={pastedCopiedSheet}
                        onChange={(e) => setPastedCopiedSheet(e.target.value)}
                        placeholder="2. Paste your copied Google Sheet URL here..."
                        className="flex-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs text-[var(--pf-text)]"
                      />
                      <button
                        type="button"
                        disabled={!pastedCopiedSheet.trim() || !accessToken}
                        onClick={async () => {
                          if (!accessToken) return;
                          const id = extractSpreadsheetId(pastedCopiedSheet);
                          if (!id) {
                            setProvisionError("Please paste a valid copied Google Sheet URL or ID.");
                            return;
                          }
                          setProvisionError(null);
                          setProvisionStatus("patch");
                          try {
                            await customizeSpreadsheetWithConfig(accessToken, id, config);
                            await runAutomatedProvisioning(id);
                          } catch (e) {
                            setProvisionStatus("idle");
                            setProvisionError(
                              e instanceof Error ? e.message : "Failed to customize copied Sheet"
                            );
                          }
                        }}
                        className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        Customize & Deploy
                      </button>
                    </div>
                  </div>
                )}

                {/* Webhook URL Display + Auto-Copied Banner */}
                {provisioning?.webAppUrl && (
                  <div className="mt-3 space-y-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 p-3">
                    <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <span>Webhook URL Copied! Tap a Shortcut button below & press Paste when asked</span>
                      <CheckCircle2 className="h-4 w-4 shrink-0" />
                    </div>
                    <div className="flex items-center gap-2">
                      <input
                        readOnly
                        value={provisioning.webAppUrl}
                        className="flex-1 truncate rounded-lg border border-emerald-500/30 bg-[var(--pf-surface)] px-2.5 py-1.5 font-mono text-[11px] text-[var(--pf-text)]"
                      />
                      <button
                        type="button"
                        onClick={() => handleCopyWebhook()}
                        className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <ClipboardCopy className="h-3.5 w-3.5" />}
                        <span>{copiedWebhook ? "Copied!" : "Copy Webhook URL"}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Graceful 403 Modal / Fallback */}
                {api403Modal && (
                  <div className="mt-3 space-y-3 rounded-2xl border border-amber-400/60 bg-amber-50 p-4 dark:bg-amber-950/30">
                    <div className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                      <div>
                        <h4 className="text-xs font-extrabold text-amber-950 dark:text-amber-200">
                          Turn ON Google Apps Script API (1-Tap Mobile Safari Toggle)
                        </h4>
                        <p className="mt-0.5 text-[11px] text-amber-900/80 dark:text-amber-300/80">
                          Your personal Google Sheet is ready! No desktop needed: tap Step 1 to open Google&apos;s settings toggle in Safari, switch <strong>Google Apps Script API</strong> ON, then return and tap Step 2.
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <a
                        href="https://script.google.com/home/usersettings"
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-amber-950 hover:bg-amber-400"
                      >
                        <span>1. Open Apps Script Settings</span>
                        <ExternalLink className="h-3.5 w-3.5" />
                      </a>
                      <button
                        type="button"
                        onClick={() =>
                          runAutomatedProvisioning(api403Modal.spreadsheetId, api403Modal.scriptId)
                        }
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500"
                      >
                        <span>2. Retry Automated Deploy</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setManualMode((v) => !v)}
                        className="rounded-xl border border-amber-500/50 px-3 py-2 text-xs font-bold text-amber-900 dark:text-amber-200"
                      >
                        Desktop / Paste /exec Fallback
                      </button>
                    </div>

                    {manualMode && (
                      <div className="space-y-2 border-t border-amber-400/30 pt-3 text-xs">
                        <p className="text-[11px] text-amber-950 dark:text-amber-200">
                          1) Copy compiled Code.gs → 2) Open your Sheet → Extensions → Apps Script → Paste → Deploy → New deployment → Web App (Anyone) → 3) Paste `/exec` URL below:
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              await navigator.clipboard.writeText(
                                api403Modal.codeGs || generateAppsScript(config)
                              );
                              setCopiedCodeGs(true);
                              setTimeout(() => setCopiedCodeGs(false), 1800);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                          >
                            <ClipboardCopy className="h-3.5 w-3.5" />
                            <span>{copiedCodeGs ? "Code.gs Copied!" : "Copy Code.gs"}</span>
                          </button>
                          <a
                            href={`https://docs.google.com/spreadsheets/d/${api403Modal.spreadsheetId}/edit`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-1.5 text-xs font-bold text-[var(--pf-text)]"
                          >
                            <span>Open Sheet Editor</span>
                            <ExternalLink className="h-3 w-3" />
                          </a>
                        </div>
                        <div className="flex gap-2">
                          <input
                            type="url"
                            value={manualExecUrl}
                            onChange={(e) => setManualExecUrl(e.target.value)}
                            placeholder="https://script.google.com/macros/s/.../exec"
                            className="flex-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-2 text-xs"
                          />
                          <button
                            type="button"
                            onClick={handleSaveManualFallback}
                            className="rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
                          >
                            Save URL
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* 5B: 2-Tap Apple Shortcuts Setup */}
              <div className="space-y-3 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-4">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-5 w-5 text-emerald-600" />
                  <div>
                    <h3 className="text-sm font-extrabold text-[var(--pf-text)]">
                      Step 5B: 2-Tap Apple Shortcuts Setup (iPhone)
                    </h3>
                    <p className="text-[11px] text-[var(--pf-muted)]">
                      Install both pre-configured iCloud Shortcuts and paste your copied Webhook URL when prompted.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  <a
                    href={SHORTCUT_MANUAL}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col justify-between rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3.5 transition hover:border-emerald-500/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[var(--pf-text)]">
                        Install Manual Logger Shortcut
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-emerald-600" />
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--pf-muted)]">
                      Tip: Bind to Settings → Accessibility → Touch → Back Tap
                    </p>
                  </a>

                  <a
                    href={SHORTCUT_SMS}
                    target="_blank"
                    rel="noreferrer"
                    className="flex flex-col justify-between rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3.5 transition hover:border-emerald-500/50"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-extrabold text-[var(--pf-text)]">
                        Install Finance Manager (Auto-SMS)
                      </span>
                      <ExternalLink className="h-3.5 w-3.5 text-emerald-600" />
                    </div>
                    <p className="mt-1 text-[11px] text-[var(--pf-muted)]">
                      Runs silently whenever bank/card SMS arrives on iPhone
                    </p>
                  </a>
                </div>

                {/* Guided iOS Message Automation Checklist */}
                <div className="rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-3.5">
                  <h4 className="text-xs font-extrabold text-[var(--pf-text)]">
                    iOS Personal Message Automation Checklist
                  </h4>
                  <ol className="mt-2 space-y-1.5 text-[11px] text-[var(--pf-muted)]">
                    <li>1. Open Apple Shortcuts → Automation tab → tap + → Message.</li>
                    <li>
                      2. Create one automation per exact lowercase keyword below (
                      <strong className="text-amber-700 dark:text-amber-300">
                        No trailing space after each keyword
                      </strong>
                      ):
                    </li>
                  </ol>

                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {automationKeywords.map((kw) => (
                      <button
                        key={kw}
                        type="button"
                        onClick={() => handleCopyKeyword(kw)}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--pf-border)] bg-[var(--pf-subtle)] px-2.5 py-1 font-mono text-[11px] font-bold text-[var(--pf-text)] hover:border-emerald-500"
                      >
                        <span>{kw}</span>
                        {copiedKeyword === kw ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <ClipboardCopy className="h-3 w-3 text-[var(--pf-muted)]" />
                        )}
                      </button>
                    ))}
                  </div>

                  <p className="mt-2 text-[11px] text-[var(--pf-muted)]">
                    3. Set <strong>Run Immediately = ON</strong> and link each trigger to the{" "}
                    <strong>Finance Manager</strong> shortcut.
                  </p>
                </div>

                {/* Test Connection & Auto-Create Month Sheet Button */}
                {provisioning?.webAppUrl && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={handleTestConnection}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3.5 py-2 text-xs font-bold text-[var(--pf-text)] hover:border-emerald-500"
                      >
                        <Wifi className="h-3.5 w-3.5 text-emerald-600" />
                        <span>
                          {pingStatus === "testing"
                            ? "Verifying..."
                            : "Verify Webhook & Create Month Tab"}
                        </span>
                      </button>

                      {pingStatus === "ok" && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          <ShieldCheck className="h-3.5 w-3.5" />
                          Authorized & Active!{" "}
                          {pingDetails?.activeTab ? `(${pingDetails.activeTab} Ready)` : ""}
                        </span>
                      )}
                    </div>

                    {pingStatus === "error" && (
                      <div className="rounded-xl border border-amber-400/60 bg-amber-50 p-3 text-[11px] text-amber-950 dark:bg-amber-950/30 dark:text-amber-200">
                        <p className="font-bold">
                          {pingDetails?.invalidUrlReason ||
                            pingDetails?.error ||
                            "Webhook is not yet authorized to access your Sheet."}
                        </p>
                        {pingDetails?.needsAuthorization && (
                          <div className="mt-2 space-y-1.5">
                            <p>
                              Google requires a 1-time permission approval on a newly deployed Apps Script before Apple Shortcuts can write to your Sheet. Tap below to open the Web App URL in Safari & approve access, then re-test:
                            </p>
                            <div className="flex flex-wrap gap-2">
                              <a
                                href={provisioning.webAppUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-lg bg-amber-500 px-2.5 py-1 font-bold text-amber-950"
                              >
                                <span>Open /exec in Safari</span>
                                <ExternalLink className="h-3 w-3" />
                              </a>
                              {provisioning.scriptId && (
                                <a
                                  href={`https://script.google.com/d/${provisioning.scriptId}/edit`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 px-2.5 py-1 font-bold"
                                >
                                  <span>Authorize Script Project</span>
                                  <ExternalLink className="h-3 w-3" />
                                </a>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Footer Navigation */}
          <div className="mt-6 flex items-center justify-between border-t border-[var(--pf-border)] pt-4">
            <button
              type="button"
              disabled={step === 1}
              onClick={() => setStep((s) => Math.max(1, s - 1) as 1 | 2 | 3 | 4 | 5)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--pf-border)] px-4 py-2 text-xs font-bold text-[var(--pf-text)] disabled:opacity-40"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back</span>
            </button>

            <div className="flex items-center gap-2">
              {initialProvisioning && step < 5 && (
                <button
                  type="button"
                  disabled={step === 4 && bucketTotal !== 100}
                  onClick={async () => {
                    if (isDemoMode || !accessToken || !initialProvisioning.spreadsheetId) {
                      onComplete(config, initialProvisioning);
                      return;
                    }
                    setStep(5);
                    setProvisionError(null);
                    setProvisionStatus("patch");
                    try {
                      await syncConfigToExistingSheet(
                        accessToken,
                        initialProvisioning.spreadsheetId,
                        config,
                        initialProvisioning
                      );
                      await runAutomatedProvisioning(
                        initialProvisioning.spreadsheetId,
                        initialProvisioning.scriptId
                      );
                    } catch (e) {
                      setProvisionStatus("idle");
                      setProvisionError(
                        e instanceof Error ? e.message : "Failed to update Sheet & redeploy automation"
                      );
                    }
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-500/15 disabled:opacity-40 dark:text-emerald-300"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Save, Sync & Redeploy</span>
                </button>
              )}

              {step < 5 ? (
                <button
                  type="button"
                  disabled={step === 4 && bucketTotal !== 100}
                  onClick={() => setStep((s) => Math.min(5, s + 1) as 1 | 2 | 3 | 4 | 5)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-40"
                >
                  <span>Continue</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!provisioning && !isDemoMode}
                  onClick={() => {
                    const finalProv = provisioning || {
                      spreadsheetId: "demo-sheet-id",
                      spreadsheetUrl: "https://docs.google.com/spreadsheets/",
                      webAppUrl: "https://script.google.com/macros/s/demo-paydayflow/exec",
                      provisionedAt: new Date().toISOString(),
                    };
                    onComplete(config, finalProv);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-500 disabled:opacity-40"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Launch PaydayFlow</span>
                </button>
              )}
            </div>
          </div>
        </motion.div>
      </AnimatePresence>
    </div>
  );
}
