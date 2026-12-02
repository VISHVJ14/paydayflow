"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  Copy,
  ExternalLink,
  LogOut,
  Moon,
  RotateCcw,
  Smartphone,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { ProvisioningState, UserConfig } from "@/types/finance";

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  darkMode: boolean;
  onToggleDarkMode: () => void;
  config: UserConfig;
  provisioning: ProvisioningState | null;
  isDemoMode: boolean;
  onRerunWizard: () => void;
  onSignOut: () => void;
  onWipeLocalData: () => void;
}

const SHORTCUT_MANUAL =
  process.env.NEXT_PUBLIC_SHORTCUT_MANUAL_URL ||
  "https://www.icloud.com/shortcuts/f4eaeaf6b54e4b07b282f4c193d44d6f";
const SHORTCUT_SMS =
  process.env.NEXT_PUBLIC_SHORTCUT_SMS_URL ||
  "https://www.icloud.com/shortcuts/f4eaeaf6b54e4b07b282f4c193d44d6f";

export function SettingsModal({
  open,
  onClose,
  darkMode,
  onToggleDarkMode,
  config,
  provisioning,
  isDemoMode,
  onRerunWizard,
  onSignOut,
  onWipeLocalData,
}: SettingsModalProps) {
  const [copiedWebhook, setCopiedWebhook] = useState(false);
  const [copiedTransferLink, setCopiedTransferLink] = useState(false);

  const copyWebhook = async () => {
    if (!provisioning?.webAppUrl) return;
    await navigator.clipboard.writeText(provisioning.webAppUrl);
    setCopiedWebhook(true);
    setTimeout(() => setCopiedWebhook(false), 1800);
  };

  const copyTransferLink = async () => {
    if (!provisioning?.spreadsheetId || typeof window === "undefined") return;
    const url = `${window.location.origin}/?sheet=${provisioning.spreadsheetId}`;
    await navigator.clipboard.writeText(url);
    setCopiedTransferLink(true);
    setTimeout(() => setCopiedTransferLink(false), 1800);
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
            initial={{ opacity: 0, y: 36 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 36 }}
            transition={{ type: "spring", stiffness: 360, damping: 30 }}
            className="relative z-10 max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-[var(--pf-border)] bg-[var(--pf-surface)] p-5 shadow-2xl sm:rounded-3xl"
          >
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-base font-extrabold text-[var(--pf-text)]">
                  PaydayFlow Setup & Security
                </h2>
                <p className="text-xs text-[var(--pf-muted)]">
                  {isDemoMode
                    ? "Local Demo Mode (No Google Sheet connected)"
                    : `Private Sheet for ${config.firstName || "You"}`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[var(--pf-subtle)] text-[var(--pf-muted)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {/* Theme Toggle */}
              <div className="flex items-center justify-between rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                <div className="flex items-center gap-2.5">
                  {darkMode ? (
                    <Moon className="h-4 w-4 text-amber-400" />
                  ) : (
                    <Sun className="h-4 w-4 text-amber-500" />
                  )}
                  <div>
                    <p className="text-xs font-bold text-[var(--pf-text)]">Appearance</p>
                    <p className="text-[11px] text-[var(--pf-muted)]">
                      {darkMode ? "Dark Mode (#0B1117)" : "Light Mode (#F4F6F8)"}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleDarkMode}
                  className="rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-1.5 text-xs font-bold text-[var(--pf-text)]"
                >
                  Switch
                </button>
              </div>

              {/* Google Sheet & Webhook */}
              {provisioning && (
                <div className="space-y-2.5 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-[var(--pf-text)]">
                      Personal Google Sheet
                    </span>
                    <a
                      href={provisioning.spreadsheetUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs font-bold text-emerald-600 hover:underline"
                    >
                      <span>Open Sheet</span>
                      <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>

                  {provisioning.webAppUrl && (
                    <div className="space-y-1.5">
                      <span className="text-[11px] font-semibold text-[var(--pf-muted)]">
                        Apps Script Webhook (/exec)
                      </span>
                      <div className="flex items-center gap-2">
                        <input
                          readOnly
                          value={provisioning.webAppUrl}
                          className="flex-1 truncate rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-1.5 text-[11px] font-mono text-[var(--pf-text)]"
                        />
                        <button
                          type="button"
                          onClick={copyWebhook}
                          className="inline-flex items-center gap-1 rounded-xl bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white"
                        >
                          {copiedWebhook ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                          <span>{copiedWebhook ? "Copied" : "Copy"}</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {provisioning.spreadsheetId && provisioning.spreadsheetId !== "demo-sheet-id" && (
                    <button
                      type="button"
                      onClick={copyTransferLink}
                      className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-3 py-1.5 text-[11px] font-bold text-[var(--pf-text)] hover:border-emerald-500/40"
                    >
                      {copiedTransferLink ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5 text-[var(--pf-muted)]" />
                      )}
                      <span>
                        {copiedTransferLink
                          ? "Transfer Link Copied!"
                          : "Copy Setup Link (Safari → Home Screen / New Device)"}
                      </span>
                    </button>
                  )}
                </div>
              )}

              {/* Apple Shortcuts */}
              <div className="space-y-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] p-3.5">
                <div className="flex items-center gap-2 text-xs font-bold text-[var(--pf-text)]">
                  <Smartphone className="h-4 w-4 text-emerald-600" />
                  <span>iOS Apple Shortcuts</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <a
                    href={SHORTCUT_MANUAL}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-2 text-[11px] font-bold text-[var(--pf-text)] hover:border-emerald-500/40"
                  >
                    <span>Manual Logger</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                  <a
                    href={SHORTCUT_SMS}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-xl border border-[var(--pf-border)] bg-[var(--pf-surface)] px-2.5 py-2 text-[11px] font-bold text-[var(--pf-text)] hover:border-emerald-500/40"
                  >
                    <span>Auto-SMS</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              {/* Actions */}
              <div className="flex flex-col gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onRerunWizard();
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] py-2.5 text-xs font-bold text-[var(--pf-text)] transition hover:border-emerald-500/40"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Add Card / Bank / FD / SMS Pattern & Update Script</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onSignOut();
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl border border-[var(--pf-border)] bg-[var(--pf-subtle)] py-2.5 text-xs font-bold text-[var(--pf-text)] transition hover:border-amber-500/40"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  <span>Sign Out (Keep Linked Sheet)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onWipeLocalData();
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-2xl bg-red-500/10 py-2.5 text-xs font-bold text-red-600 transition hover:bg-red-500/15 dark:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Reset & Wipe Local Data</span>
                </button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
