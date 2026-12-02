import {
  BucketStatus,
  CreditFacilityStatus,
  DEFAULT_USER_CONFIG,
  MasterPeriodMode,
  MonthlySnapshot,
  MonthlySummaryMetrics,
  PaydaySummary,
  PortfolioSummary,
  ProvisioningState,
  RecurringBillStatus,
  TransactionCategory,
  TransactionRow,
  UserConfig,
} from "@/types/finance";
import { generateAppsScript, generateAppsScriptManifest } from "./appsScriptGenerator";

export const GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/script.projects",
  "https://www.googleapis.com/auth/script.deployments",
].join(" ");

export const STARTER_TEMPLATE_SHEET_ID =
  process.env.NEXT_PUBLIC_STARTER_TEMPLATE_SHEET_ID ||
  "1nHlvMhPywNiC767yEZy8WD-4e3LhMvNSWiYZccJAewg";

const SESSION_TOKEN_KEY = "paydayflow_oauth_session";
const LAST_EMAIL_KEY = "paydayflow_last_email";
const LOCAL_PREFIX = "paydayflow_user_";

export class AppsScriptApiDisabledError extends Error {
  spreadsheetId: string;
  scriptId?: string;
  codeGs: string;

  constructor(message: string, spreadsheetId: string, codeGs: string, scriptId?: string) {
    super(message);
    this.name = "AppsScriptApiDisabledError";
    this.spreadsheetId = spreadsheetId;
    this.codeGs = codeGs;
    this.scriptId = scriptId;
  }
}

export class TemplateCopyRestrictedError extends Error {
  copyUrl: string;

  constructor(message: string, copyUrl: string) {
    super(message);
    this.name = "TemplateCopyRestrictedError";
    this.copyUrl = copyUrl;
  }
}

export interface OAuthSession {
  accessToken: string;
  expiresAt: number;
  userKey: string;
  displayName?: string;
  email?: string;
}

export interface StoredUserBundle {
  config: UserConfig;
  provisioning: ProvisioningState;
}

declare global {
  interface Window {
    google?: {
      accounts: {
        oauth2: {
          initTokenClient: (config: {
            client_id: string;
            scope: string;
            hint?: string;
            callback: (resp: {
              access_token?: string;
              expires_in?: number;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => {
            requestAccessToken: (opts?: { prompt?: string; hint?: string }) => void;
          };
          initCodeClient?: (config: {
            client_id: string;
            scope: string;
            ux_mode?: "popup" | "redirect";
            hint?: string;
            select_account?: boolean;
            state?: string;
            callback: (resp: {
              code?: string;
              error?: string;
              error_description?: string;
            }) => void;
            error_callback?: (err: { type: string; message?: string }) => void;
          }) => {
            requestCode: () => void;
          };
          revoke?: (token: string, done?: () => void) => void;
        };
      };
    };
  }
}

let memoryToken: OAuthSession | null = null;

export function loadGsiScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.resolve();
  if (window.google?.accounts?.oauth2) return Promise.resolve();

  return new Promise((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      'script[src="https://accounts.google.com/gsi/client"]'
    );
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Failed to load Google Identity Services")));
      return;
    }

    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Identity Services"));
    document.head.appendChild(script);
  });
}

export function getCachedSession(): OAuthSession | null {
  if (memoryToken && memoryToken.expiresAt > Date.now() + 30_000) {
    return memoryToken;
  }
  if (typeof window === "undefined") return null;
  for (const storage of [sessionStorage, localStorage]) {
    try {
      const raw = storage.getItem(SESSION_TOKEN_KEY);
      if (!raw) continue;
      const parsed = JSON.parse(raw) as OAuthSession;
      if (parsed.expiresAt > Date.now() + 30_000) {
        memoryToken = parsed;
        return parsed;
      }
    } catch {
      // ignore corrupted session
    }
  }
  return null;
}

export function loadLastUserEmail(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return localStorage.getItem(LAST_EMAIL_KEY) || undefined;
  } catch {
    return undefined;
  }
}

function saveSession(session: OAuthSession): void {
  memoryToken = session;
  if (typeof window !== "undefined") {
    const serialized = JSON.stringify(session);
    try {
      sessionStorage.setItem(SESSION_TOKEN_KEY, serialized);
    } catch {
      // ignore sessionStorage errors
    }
    try {
      localStorage.setItem(SESSION_TOKEN_KEY, serialized);
      if (session.email) {
        localStorage.setItem(LAST_EMAIL_KEY, session.email);
      }
    } catch {
      // ignore localStorage quota errors
    }
  }
}

async function resolveUserIdentity(accessToken: string): Promise<{
  userKey: string;
  displayName?: string;
  email?: string;
}> {
  try {
    const infoResp = await fetch(
      `https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`
    );
    if (infoResp.ok) {
      const info = (await infoResp.json()) as { sub?: string; email?: string };
      if (info.sub) {
        return { userKey: info.sub, email: info.email };
      }
    }
  } catch {
    // ignore and try Drive about
  }

  try {
    const aboutResp = await fetch(
      "https://www.googleapis.com/drive/v3/about?fields=user(permissionId,displayName,emailAddress)",
      { headers: { Authorization: `Bearer ${accessToken}` } }
    );
    if (aboutResp.ok) {
      const data = (await aboutResp.json()) as {
        user?: { permissionId?: string; displayName?: string; emailAddress?: string };
      };
      if (data.user?.permissionId) {
        return {
          userKey: data.user.permissionId,
          displayName: data.user.displayName,
          email: data.user.emailAddress,
        };
      }
    }
  } catch {
    // ignore
  }

  return { userKey: "default_google_user" };
}

export interface GoogleAuthRequestOptions {
  silent?: boolean;
  forceConsent?: boolean;
  hint?: string;
}

export async function requestGoogleAccessToken(
  clientId: string,
  silentOrOptions: boolean | GoogleAuthRequestOptions = false
): Promise<OAuthSession> {
  if (!clientId) {
    throw new Error("Missing NEXT_PUBLIC_GOOGLE_CLIENT_ID in environment configuration.");
  }
  const opts: GoogleAuthRequestOptions =
    typeof silentOrOptions === "boolean" ? { silent: silentOrOptions } : silentOrOptions;
  const hint = opts.hint ?? loadLastUserEmail();
  await loadGsiScript();

  return new Promise((resolve, reject) => {
    if (!window.google?.accounts?.oauth2) {
      reject(new Error("Google Identity Services did not initialize."));
      return;
    }

    const client = window.google.accounts.oauth2.initTokenClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      ...(hint ? { hint } : {}),
      callback: async (resp) => {
        if (resp.error || !resp.access_token) {
          reject(new Error(resp.error_description || resp.error || "Google sign-in cancelled"));
          return;
        }
        const identity = await resolveUserIdentity(resp.access_token);
        const expiresInSec = Number(resp.expires_in) || 3500;
        const session: OAuthSession = {
          accessToken: resp.access_token,
          expiresAt: Date.now() + expiresInSec * 1000,
          userKey: identity.userKey,
          displayName: identity.displayName || hint,
          email: identity.email || hint,
        };
        saveSession(session);
        resolve(session);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || "Google OAuth popup error"));
      },
    });

    // Use prompt: "" by default so Google never re-asks permissions once approved.
    client.requestAccessToken({
      prompt: opts.forceConsent ? "consent" : "",
      ...(hint ? { hint } : {}),
    });
  });
}

export async function tryRefreshBackendSession(): Promise<{
  enabled: boolean;
  session: OAuthSession | null;
}> {
  if (typeof window === "undefined") {
    return { enabled: false, session: null };
  }
  try {
    const resp = await fetch("/api/auth/google/refresh", {
      method: "POST",
      credentials: "include",
    });
    if (!resp.ok) {
      return { enabled: false, session: null };
    }
    const data = (await resp.json()) as {
      enabled?: boolean;
      authenticated?: boolean;
      accessToken?: string;
      expiresIn?: number;
      userKey?: string;
      email?: string;
      displayName?: string;
    };
    if (!data.enabled) {
      return { enabled: false, session: null };
    }
    if (!data.authenticated || !data.accessToken) {
      return { enabled: true, session: null };
    }
    const session: OAuthSession = {
      accessToken: data.accessToken,
      expiresAt: Date.now() + (Number(data.expiresIn) || 3500) * 1000,
      userKey: data.userKey || "default_google_user",
      email: data.email,
      displayName: data.displayName,
    };
    saveSession(session);
    return { enabled: true, session };
  } catch {
    return { enabled: false, session: null };
  }
}

export async function signInWithGoogleCodePopup(
  clientId: string,
  options: { hint?: string } = {}
): Promise<{ session: OAuthSession; hasRefreshToken: boolean }> {
  if (!clientId) {
    throw new Error("Missing NEXT_PUBLIC_GOOGLE_CLIENT_ID in environment configuration.");
  }
  await loadGsiScript();
  const hint = options.hint ?? loadLastUserEmail();

  const code = await new Promise<string>((resolve, reject) => {
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2?.initCodeClient) {
      reject(new Error("Google Identity code client unavailable"));
      return;
    }
    const client = oauth2.initCodeClient({
      client_id: clientId,
      scope: GOOGLE_SCOPES,
      ux_mode: "popup",
      select_account: !hint,
      ...(hint ? { hint } : {}),
      callback: (resp) => {
        if (resp.error || !resp.code) {
          reject(new Error(resp.error_description || resp.error || "Google sign-in cancelled"));
          return;
        }
        resolve(resp.code);
      },
      error_callback: (err) => {
        reject(new Error(err.message || err.type || "Google OAuth popup error"));
      },
    });
    client.requestCode();
  });

  const resp = await fetch("/api/auth/google/exchange", {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code }),
  });

  const data = (await resp.json()) as {
    accessToken?: string;
    expiresIn?: number;
    userKey?: string;
    email?: string;
    displayName?: string;
    hasRefreshToken?: boolean;
    error?: string;
  };

  if (!resp.ok || !data.accessToken) {
    throw new Error(data.error || "Failed to exchange Google login code");
  }

  const session: OAuthSession = {
    accessToken: data.accessToken,
    expiresAt: Date.now() + (Number(data.expiresIn) || 3500) * 1000,
    userKey: data.userKey || "default_google_user",
    email: data.email || hint,
    displayName: data.displayName || hint,
  };
  saveSession(session);
  return { session, hasRefreshToken: Boolean(data.hasRefreshToken) };
}

export async function authenticateWithGoogle(
  clientId: string,
  options: GoogleAuthRequestOptions = {}
): Promise<{
  session: OAuthSession;
  backendPermanentEnabled: boolean;
  hasRefreshToken: boolean;
}> {
  const refreshed = await tryRefreshBackendSession();
  if (refreshed.session) {
    return {
      session: refreshed.session,
      backendPermanentEnabled: true,
      hasRefreshToken: true,
    };
  }

  if (!options.silent && refreshed.enabled && window.google?.accounts?.oauth2?.initCodeClient) {
    try {
      const exchanged = await signInWithGoogleCodePopup(clientId, { hint: options.hint });
      return {
        session: exchanged.session,
        backendPermanentEnabled: true,
        hasRefreshToken: exchanged.hasRefreshToken,
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if (msg.includes("cancel") || msg.includes("closed")) {
        throw err;
      }
      // Fallback transparently to standard GIS token client (no repeated consent)
    }
  }

  const session = await requestGoogleAccessToken(clientId, options);
  return {
    session,
    backendPermanentEnabled: refreshed.enabled,
    hasRefreshToken: false,
  };
}

const LAST_USER_KEY = "paydayflow_last_user_key";
const SNAPSHOT_CACHE_PREFIX = "paydayflow_snapshot_cache_";

export function getUserStorageKey(userKey: string): string {
  return `${LOCAL_PREFIX}${userKey}`;
}

export function loadLastUserKey(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}

export function loadStoredUserBundle(userKey: string): StoredUserBundle | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getUserStorageKey(userKey));
    if (!raw) return null;
    return JSON.parse(raw) as StoredUserBundle;
  } catch {
    return null;
  }
}

export function saveStoredUserBundle(userKey: string, bundle: StoredUserBundle): void {
  if (typeof window === "undefined") return;
  localStorage.setItem(getUserStorageKey(userKey), JSON.stringify(bundle));
  localStorage.setItem(LAST_USER_KEY, userKey);
}

export function saveSnapshotCache(
  userKey: string,
  data: { snapshot: MonthlySnapshot; portfolio: PortfolioSummary }
): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(`${SNAPSHOT_CACHE_PREFIX}${userKey}`, JSON.stringify(data));
  } catch {
    // ignore storage quota errors
  }
}

export function loadSnapshotCache(
  userKey: string
): { snapshot: MonthlySnapshot; portfolio: PortfolioSummary } | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`${SNAPSHOT_CACHE_PREFIX}${userKey}`);
    if (!raw) return null;
    return JSON.parse(raw) as { snapshot: MonthlySnapshot; portfolio: PortfolioSummary };
  } catch {
    return null;
  }
}

export function signOutSessionOnly(): void {
  memoryToken = null;
  if (typeof window === "undefined") return;

  // Clear local session tokens WITHOUT calling google.accounts.oauth2.revoke()
  // so the user does not have to re-approve Google Drive/Sheets permissions on next sign-in.
  sessionStorage.clear();
  try {
    localStorage.removeItem(SESSION_TOKEN_KEY);
    localStorage.removeItem(LAST_USER_KEY);
  } catch {
    // ignore storage errors
  }

  fetch("/api/auth/google/logout", {
    method: "POST",
    credentials: "include",
  }).catch(() => {});
}

export function clearAllLocalState(): void {
  signOutSessionOnly();
  if (typeof window === "undefined") return;

  const keysToRemove: string[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith("paydayflow_")) {
      keysToRemove.push(key);
    }
  }
  keysToRemove.forEach((k) => localStorage.removeItem(k));
}

async function googleFetch<T>(url: string, accessToken: string, init?: RequestInit): Promise<T> {
  const resp = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
  });

  if (!resp.ok) {
    let message = `Google API error (${resp.status})`;
    try {
      const errBody = (await resp.json()) as { error?: { message?: string; status?: string } };
      if (errBody?.error?.message) {
        message = errBody.error.message;
      }
    } catch {
      // ignore parse failure
    }
    const err = new Error(message) as Error & { status?: number };
    err.status = resp.status;
    throw err;
  }

  return (await resp.json()) as T;
}

/**
 * Discovers an existing PaydayFlow spreadsheet in the user's Drive and restores
 * its config + provisioning metadata from _MasterData!BZ1:CA2.
 */
export async function discoverExistingWorkspace(
  accessToken: string
): Promise<StoredUserBundle | null> {
  const q = encodeURIComponent(
    "mimeType='application/vnd.google-apps.spreadsheet' and trashed=false and (appProperties has { key='paydayflow' and value='true' } or name contains 'Financial Manager')"
  );
  const driveRes = await googleFetch<{
    files?: { id: string; name: string; webViewLink?: string }[];
  }>(
    `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name,webViewLink)&orderBy=modifiedTime desc&pageSize=5`,
    accessToken
  );

  const file = driveRes.files?.[0];
  if (!file) return null;

  try {
    const metaRes = await googleFetch<{ values?: string[][] }>(
      `https://sheets.googleapis.com/v4/spreadsheets/${file.id}/values/${encodeURIComponent(
        "_MasterData!BZ1:CA2"
      )}`,
      accessToken
    );

    const rawJson = metaRes.values?.[0]?.[1] || metaRes.values?.[0]?.[0];
    if (rawJson) {
      const parsed = JSON.parse(rawJson) as {
        config: UserConfig;
        scriptId?: string;
        webAppUrl?: string;
        provisionedAt?: string;
      };
      if (parsed.config) {
        return {
          config: parsed.config,
          provisioning: {
            spreadsheetId: file.id,
            spreadsheetUrl:
              file.webViewLink || `https://docs.google.com/spreadsheets/d/${file.id}/edit`,
            scriptId: parsed.scriptId,
            webAppUrl: parsed.webAppUrl,
            provisionedAt: parsed.provisionedAt || new Date().toISOString(),
          },
        };
      }
    }
  } catch {
    // Sheet found but hidden metadata not written yet
  }

  return null;
}

export function formatMonthTabName(date: Date, timezone = "Asia/Kolkata"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    month: "short",
    year: "numeric",
  }).formatToParts(date);
  const m = parts.find((p) => p.type === "month")?.value ?? "Jan";
  const y = parts.find((p) => p.type === "year")?.value ?? "2026";
  return `${m} ${y}`;
}

export function getActiveMonthTabCandidate(
  config: UserConfig,
  availableTabs: string[],
  now = new Date()
): string {
  const tz = config.timezone || "Asia/Kolkata";
  const day = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, day: "numeric" }).format(now)
  );
  const currentTab = formatMonthTabName(now, tz);

  if (day >= (config.rolloverDay || 25)) {
    const nextMonthDate = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const nextTab = formatMonthTabName(nextMonthDate, tz);
    if (availableTabs.includes(nextTab)) {
      return nextTab;
    }
  }

  if (availableTabs.includes(currentTab)) {
    return currentTab;
  }

  return availableTabs[0] || currentTab;
}

export function isMonthlyTabTitle(title: string): boolean {
  return /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}$/.test(title.trim());
}

/**
 * Step 5A.1 + 5A.2: Copy Starter Template & Patch User Customizations into Sheet.
 */
export async function copyAndCustomizeTemplate(
  accessToken: string,
  config: UserConfig
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const ownerTitle = `${config.firstName.trim() || "My"} Financial Manager`;
  let spreadsheetId = "";
  let spreadsheetUrl = "";

  try {
    const copied = await googleFetch<{ id: string; webViewLink?: string }>(
      `https://www.googleapis.com/drive/v3/files/${STARTER_TEMPLATE_SHEET_ID}/copy?fields=id,webViewLink`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          name: ownerTitle,
          appProperties: { paydayflow: "true" },
        }),
      }
    );
    spreadsheetId = copied.id;
    spreadsheetUrl =
      copied.webViewLink || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`;
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 404 || status === 403 || (err instanceof Error && /not found/i.test(err.message))) {
      throw new TemplateCopyRestrictedError(
        "Google Drive restricted automatic copying of the starter template under minimal privacy scopes.",
        `https://docs.google.com/spreadsheets/d/${STARTER_TEMPLATE_SHEET_ID}/copy`
      );
    }
    throw err;
  }

  await customizeSpreadsheetWithConfig(accessToken, spreadsheetId, config);
  return { spreadsheetId, spreadsheetUrl };
}

export async function customizeSpreadsheetWithConfig(
  accessToken: string,
  spreadsheetId: string,
  config: UserConfig
): Promise<{ spreadsheetId: string; spreadsheetUrl: string }> {
  const inspectRes = await googleFetch<{
    valueRanges: { range: string; values?: string[][] }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?ranges=${encodeURIComponent(
      "_Template!M16:P38"
    )}&ranges=${encodeURIComponent("_MasterData!BL1:BV6")}&valueRenderOption=FORMULA`,
    accessToken
  );

  const templateAllocGrid = inspectRes.valueRanges?.[0]?.values || [];
  const masterMetaGrid = inspectRes.valueRanges?.[1]?.values || [];
  const dataUpdates: { range: string; values: (string | number)[][] }[] = [];

  // 1. Master Dashboard!A1 title
  const upperName = (config.firstName.trim() || "MY").toUpperCase();
  dataUpdates.push({
    range: "'Master Dashboard'!A1",
    values: [[`${upperName}'S FINANCE HUB — WEALTH COMMAND CENTER`]],
  });

  // 2. _Template Credit Facilities Names (M2:M4) & Limits (O2:O4)
  dataUpdates.push({
    range: "_Template!M2:M4",
    values: config.creditFacilities.map((f) => [f.enabled ? f.name : `${f.name} (Disabled)`]),
  });
  dataUpdates.push({
    range: "_Template!O2:O4",
    values: config.creditFacilities.map((f) => [f.enabled ? Number(f.limit) || 0 : 0]),
  });

  // 3. _Template Fixed Recurring Bills (find first 6 Fixed / Auto-Debit rows dynamically)
  let billStartRow = 17;
  for (let r = 0; r < templateAllocGrid.length; r++) {
    const label = String(templateAllocGrid[r]?.[0] || "");
    const kind = String(templateAllocGrid[r]?.[1] || "");
    if (/fixed/i.test(kind) || /^rent$/i.test(label)) {
      billStartRow = 16 + r;
      break;
    }
  }
  dataUpdates.push({
    range: `_Template!M${billStartRow}:M${billStartRow + 5}`,
    values: config.recurringBills.slice(0, 6).map((b) => [b.label]),
  });
  dataUpdates.push({
    range: `_Template!O${billStartRow}:O${billStartRow + 5}`,
    values: config.recurringBills.slice(0, 6).map((b) => [Number(b.amount) || 0]),
  });

  // 4. Patch 5-Bucket Split percentages safely by finding numeric 0.35 row in M16:P38
  const bucketShares = [
    config.buckets.house / 100,
    config.buckets.investment / 100,
    config.buckets.travel / 100,
    config.buckets.guiltFree / 100,
    config.buckets.savings / 100,
  ];
  let pctColOffset = -1;
  let pctStartRowOffset = -1;
  for (let r = 0; r < templateAllocGrid.length; r++) {
    for (let c = 0; c < (templateAllocGrid[r]?.length || 0); c++) {
      const val = Number(templateAllocGrid[r][c]);
      if (Math.abs(val - 0.35) < 0.01) {
        pctColOffset = c;
        pctStartRowOffset = r;
        break;
      }
    }
    if (pctColOffset !== -1) break;
  }
  if (pctColOffset !== -1 && pctStartRowOffset !== -1) {
    const colLetter = ["M", "N", "O", "P"][pctColOffset];
    const startSheetRow = 16 + pctStartRowOffset;
    if (colLetter) {
      dataUpdates.push({
        range: `_Template!${colLetter}${startSheetRow}:${colLetter}${startSheetRow + 4}`,
        values: bucketShares.map((s) => [s]),
      });
    }
  }

  // 5. _MasterData Credit Facilities (BL:BO) & Investment Vehicles (BS:BU) dynamically
  let masterRowStart = 2;
  for (let r = 0; r < masterMetaGrid.length; r++) {
    const blVal = String(masterMetaGrid[r]?.[0] || "").trim();
    const bsVal = String(masterMetaGrid[r]?.[7] || "").trim();
    if (
      (blVal && !/^facility$/i.test(blVal)) ||
      (bsVal && !/^investment vehicle$/i.test(bsVal))
    ) {
      masterRowStart = r + 1;
      break;
    }
  }

  dataUpdates.push({
    range: `_MasterData!BL${masterRowStart}:BL${masterRowStart + 2}`,
    values: config.creditFacilities.map((f) => [f.name]),
  });
  dataUpdates.push({
    range: `_MasterData!BO${masterRowStart}:BO${masterRowStart + 2}`,
    values: config.creditFacilities.map((f) => [f.enabled ? Number(f.limit) || 0 : 0]),
  });
  dataUpdates.push({
    range: `_MasterData!BS${masterRowStart}:BS${masterRowStart + 2}`,
    values: config.investmentVehicles.map((v) => [v.name]),
  });
  dataUpdates.push({
    range: `_MasterData!BU${masterRowStart}:BU${masterRowStart + 2}`,
    values: config.investmentVehicles.map((v) => [Number(v.openingCorpus) || 0]),
  });

  // 6. Hidden metadata in _MasterData!BZ1:CA1
  dataUpdates.push({
    range: "_MasterData!BZ1:CA1",
    values: [
      [
        "PAYDAYFLOW_META_V1",
        JSON.stringify({
          config,
          provisionedAt: new Date().toISOString(),
        }),
      ],
    ],
  });

  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        valueInputOption: "USER_ENTERED",
        data: dataUpdates,
      }),
    }
  );

  const initialTab = formatMonthTabName(new Date(), config.timezone);
  await ensureMonthTabExists(accessToken, spreadsheetId, initialTab);

  return {
    spreadsheetId,
    spreadsheetUrl: `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
  };
}

export async function saveMetadataToSheet(
  accessToken: string,
  spreadsheetId: string,
  bundle: { config: UserConfig; scriptId?: string; webAppUrl?: string; provisionedAt: string }
): Promise<void> {
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      "_MasterData!BZ1:CA1"
    )}?valueInputOption=RAW`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        range: "_MasterData!BZ1:CA1",
        majorDimension: "ROWS",
        values: [["PAYDAYFLOW_META_V1", JSON.stringify(bundle)]],
      }),
    }
  );
}

/**
 * Ensures a monthly tab cloned from _Template exists and sits at Tab 2.
 */
export async function ensureMonthTabExists(
  accessToken: string,
  spreadsheetId: string,
  tabName: string
): Promise<void> {
  const meta = await googleFetch<{
    sheets: { properties: { sheetId: number; title: string; index: number } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(sheetId,title,index)`,
    accessToken
  );

  const exists = meta.sheets.some((s) => s.properties.title === tabName);
  if (exists) return;

  const templateSheet = meta.sheets.find((s) => s.properties.title === "_Template");
  if (!templateSheet) return;

  const dupRes = await googleFetch<{
    replies: { duplicateSheet?: { properties: { sheetId: number } } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        requests: [
          {
            duplicateSheet: {
              sourceSheetId: templateSheet.properties.sheetId,
              insertSheetIndex: 1,
              newSheetName: tabName,
            },
          },
        ],
      }),
    }
  );

  const createdId = dupRes.replies?.[0]?.duplicateSheet?.properties?.sheetId;
  if (createdId !== undefined) {
    await googleFetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          requests: [
            {
              updateSheetProperties: {
                properties: { sheetId: createdId, hidden: false, index: 1 },
                fields: "hidden,index",
              },
            },
          ],
        }),
      }
    );
  }
}

/**
 * Step 5A.3 + 5A.4: Compile Code.gs, create bound Apps Script project, push content,
 * create immutable version, and deploy Web App (/exec).
 */
export async function provisionAppsScriptWebApp(
  accessToken: string,
  spreadsheetId: string,
  config: UserConfig,
  existingScriptId?: string
): Promise<{ scriptId: string; webAppUrl: string }> {
  const codeGs = generateAppsScript(config);
  const manifestJson = generateAppsScriptManifest(config.timezone);

  let scriptId = existingScriptId;

  try {
    if (!scriptId) {
      const project = await googleFetch<{ scriptId: string }>(
        "https://script.googleapis.com/v1/projects",
        accessToken,
        {
          method: "POST",
          body: JSON.stringify({
            title: `${config.firstName.trim() || "PaydayFlow"} Engine`,
            parentId: spreadsheetId,
          }),
        }
      );
      scriptId = project.scriptId;
    }

    await googleFetch(
      `https://script.googleapis.com/v1/projects/${scriptId}/content`,
      accessToken,
      {
        method: "PUT",
        body: JSON.stringify({
          files: [
            { name: "Code", type: "SERVER_JS", source: codeGs },
            { name: "appsscript", type: "JSON", source: manifestJson },
          ],
        }),
      }
    );

    const version = await googleFetch<{ versionNumber: number }>(
      `https://script.googleapis.com/v1/projects/${scriptId}/versions`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({ description: `PaydayFlow Web App (${new Date().toISOString()})` }),
      }
    );

    // Check for an existing Web App deployment to update in-place (preserves the /exec URL!)
    let existingDeploymentId: string | undefined;
    let existingWebAppUrl: string | undefined;
    try {
      const listRes = await googleFetch<{
        deployments?: {
          deploymentId: string;
          entryPoints?: { entryPointType: string; webApp?: { url: string } }[];
        }[];
      }>(`https://script.googleapis.com/v1/projects/${scriptId}/deployments`, accessToken);

      const webDep = listRes.deployments?.find((d) =>
        d.entryPoints?.some((ep) => ep.webApp?.url)
      );
      if (webDep) {
        existingDeploymentId = webDep.deploymentId;
        existingWebAppUrl = webDep.entryPoints?.find((ep) => ep.webApp?.url)?.webApp?.url;
      }
    } catch {
      // ignore and create a fresh deployment
    }

    if (existingDeploymentId) {
      const updated = await googleFetch<{
        deploymentId: string;
        entryPoints?: { entryPointType: string; webApp?: { url: string } }[];
      }>(
        `https://script.googleapis.com/v1/projects/${scriptId}/deployments/${existingDeploymentId}`,
        accessToken,
        {
          method: "PUT",
          body: JSON.stringify({
            deploymentConfig: {
              versionNumber: version.versionNumber,
              manifestFileName: "appsscript",
              description: "PaydayFlow Live Webhook",
            },
          }),
        }
      );

      const webAppUrl =
        updated.entryPoints?.find((ep) => ep.webApp?.url)?.webApp?.url ||
        existingWebAppUrl ||
        `https://script.google.com/macros/s/${updated.deploymentId}/exec`;
      return { scriptId, webAppUrl };
    }

    const deployment = await googleFetch<{
      deploymentId: string;
      entryPoints?: { entryPointType: string; webApp?: { url: string } }[];
    }>(
      `https://script.googleapis.com/v1/projects/${scriptId}/deployments`,
      accessToken,
      {
        method: "POST",
        body: JSON.stringify({
          versionNumber: version.versionNumber,
          manifestFileName: "appsscript",
          description: "PaydayFlow Live Webhook",
        }),
      }
    );

    const webAppUrl =
      deployment.entryPoints?.find((ep) => ep.webApp?.url)?.webApp?.url ||
      `https://script.google.com/macros/s/${deployment.deploymentId}/exec`;

    return { scriptId, webAppUrl };
  } catch (err) {
    const status = (err as { status?: number }).status;
    if (status === 403 || (err instanceof Error && /Apps Script API/i.test(err.message))) {
      throw new AppsScriptApiDisabledError(
        "Google Apps Script API is not enabled for your Google account.",
        spreadsheetId,
        codeGs,
        scriptId
      );
    }
    throw err;
  }
}

function parseSheetNum(val: unknown): number {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  const cleaned = String(val ?? "0").replace(/[^0-9.-]/g, "");
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
}

function parseSheetPct(val: unknown): number {
  const s = String(val ?? "0").trim();
  const hasPct = s.includes("%");
  const n = parseSheetNum(s);
  if (!hasPct && n > 0 && n <= 1) {
    return Math.round(n * 1000) / 10;
  }
  return Math.round(n * 10) / 10;
}

function normalizeStatus(val: unknown): "Paid" | "Pending" | "N/A" {
  const s = String(val ?? "").trim().toLowerCase();
  if (s === "paid" || s === "done" || s === "✓") return "Paid";
  if (s === "n/a" || s === "na" || s === "-") return "N/A";
  return "Pending";
}

export async function fetchSyncedFinanceData(
  accessToken: string,
  spreadsheetId: string,
  config: UserConfig,
  requestedTab?: string,
  periodMode: MasterPeriodMode = "Single Month"
): Promise<{
  snapshot: MonthlySnapshot;
  portfolio: PortfolioSummary;
  activeTab: string;
}> {
  const meta = await googleFetch<{
    sheets: { properties: { title: string; hidden?: boolean } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties(title,hidden)`,
    accessToken
  );

  const monthlyTabs = meta.sheets
    .map((s) => s.properties.title)
    .filter(isMonthlyTabTitle);

  const activeTab =
    requestedTab && monthlyTabs.includes(requestedTab)
      ? requestedTab
      : getActiveMonthTabCandidate(config, monthlyTabs);

  const qTab = `'${activeTab.replace(/'/g, "''")}'`;
  const ranges = [
    `${qTab}!A2:H500`,
    `${qTab}!J1:K11`,
    `${qTab}!M1:P4`,
    `${qTab}!M8:P44`,
    "_MasterData!BS1:BV6",
    "_MasterData!A4:AD245",
  ];

  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
  const batch = await googleFetch<{
    valueRanges: { values?: string[][] }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const txGrid = batch.valueRanges?.[0]?.values || [];
  const kpiGrid = batch.valueRanges?.[1]?.values || [];
  const ccGrid = batch.valueRanges?.[2]?.values || [];
  const allocGrid = batch.valueRanges?.[3]?.values || [];
  const vehiclesGrid = batch.valueRanges?.[4]?.values || [];
  const masterRows = batch.valueRanges?.[5]?.values || [];

  const transactions: TransactionRow[] = [];
  txGrid.forEach((row, idx) => {
    const dateVal = String(row[0] || "").trim();
    const amount = parseSheetNum(row[5]);
    if (!dateVal && amount === 0 && !row[4]) return;

    const rawDate =
      typeof row[0] === "number"
        ? new Date((Math.floor(Number(row[0])) - 25569) * 86400 * 1000)
            .toISOString()
            .slice(0, 10)
        : dateVal.slice(0, 10);

    transactions.push({
      rowIndex: idx + 2,
      date: rawDate,
      bank: String(row[1] || ""),
      type: String(row[2] || "").toLowerCase() === "credit" ? "Credit" : "Debit",
      category: (String(row[3] || "Variable Expenses") as TransactionCategory),
      merchant: String(row[4] || ""),
      amount,
      mode: String(row[6] || "Manual"),
      rawSms: String(row[7] || ""),
    });
  });

  // Read J1:K11
  const kCol = (rowIdx1Based: number) => parseSheetNum(kpiGrid[rowIdx1Based - 1]?.[1]);
  const summary: MonthlySummaryMetrics = {
    balanceBroughtForward: kCol(2),
    totalIncome: kCol(3),
    totalAvailable: kCol(4),
    fixedLiabilities: kCol(5),
    variableSpend: kCol(6),
    totalOperatingSpend: kCol(7),
    netInvestments: kCol(8),
    netCashSurplus: kCol(9),
    saveInvestRate: parseSheetPct(kpiGrid[9]?.[1]),
    currentBankBalance: kCol(11),
  };

  // If Single Month is empty (e.g. brand new sheet before transactions), compute live fallback from tx
  if (summary.currentBankBalance === 0 && transactions.length > 0) {
    const allCredits = transactions
      .filter((t) => t.type === "Credit")
      .reduce((s, t) => s + t.amount, 0);
    const nonCardDebits = transactions
      .filter((t) => t.type === "Debit" && t.mode !== "Credit Card" && t.mode !== "Credit Line")
      .reduce((s, t) => s + t.amount, 0);
    summary.currentBankBalance = Math.max(0, allCredits - nonCardDebits);
  }

  // Overall / Single Year aggregation from _MasterData if user switches mode
  if (periodMode !== "Single Month" && masterRows.length > 0) {
    const activeYear = activeTab.split(" ")[1] || String(new Date().getFullYear());
    const matchingRows = masterRows.filter((r) => {
      const label = String(r[0] || "").trim();
      if (!label) return false;
      if (periodMode === "Single Year") return label.includes(activeYear);
      return true;
    });

    if (matchingRows.length > 0) {
      const sumCol = (colIdx: number) =>
        matchingRows.reduce((acc, r) => acc + parseSheetNum(r[colIdx]), 0);
      const aggIncome = sumCol(2);
      const aggOpSpend = sumCol(6);
      const aggInv = sumCol(7);
      if (aggIncome > 0 || aggOpSpend > 0 || aggInv > 0) {
        summary.totalIncome = aggIncome;
        summary.totalOperatingSpend = aggOpSpend;
        summary.netInvestments = aggInv;
        summary.saveInvestRate =
          aggIncome > 0 ? Math.round((aggInv / aggIncome) * 1000) / 10 : 0;
      }
    }
  }

  // Credit Facilities M1:P4 (rows 2..4 -> indices 1..3) + any extra cards (4+)
  const primaryCreditFacilities: CreditFacilityStatus[] = [1, 2, 3].map((rIdx, i) => {
    const row = ccGrid[rIdx] || [];
    const name = String(row[0] || config.creditFacilities[i]?.name || `Card ${i + 1}`);
    const spent = parseSheetNum(row[1]);
    const limit = parseSheetNum(row[2]) || config.creditFacilities[i]?.limit || 0;
    const utilization = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : parseSheetPct(row[3]);
    return {
      name,
      spent,
      limit,
      utilization,
      available: Math.max(0, limit - spent),
      isBnpl: Boolean(config.creditFacilities[i]?.isBnpl),
    };
  });

  const extraCreditFacilities: CreditFacilityStatus[] = (config.extraCreditFacilities || [])
    .filter((f) => f.enabled && f.name.trim())
    .map((fac) => {
      const spent = transactions
        .filter(
          (t) =>
            t.type === "Debit" &&
            t.category !== "Internal Transfer" &&
            t.bank.toLowerCase() === fac.name.toLowerCase()
        )
        .reduce((s, t) => s + t.amount, 0);
      const limit = Number(fac.limit) || 0;
      const utilization = limit > 0 ? Math.round((spent / limit) * 1000) / 10 : 0;
      return {
        name: fac.name,
        spent,
        limit,
        utilization,
        available: Math.max(0, limit - spent),
        isBnpl: Boolean(fac.isBnpl),
      };
    });

  const creditFacilities = [...primaryCreditFacilities, ...extraCreditFacilities];

  // Helper to read relative row from M8:P44 (row 8 is index 0)
  const allocRow = (sheetRow: number) => allocGrid[sheetRow - 8] || [];
  const pickAmountInRow = (row: unknown[]): number => {
    for (const idx of [2, 3, 1]) {
      const val = row[idx];
      if (val !== undefined && val !== null && String(val).trim() !== "" && !isNaN(parseSheetNum(val))) {
        const n = parseSheetNum(val);
        if (idx === 1 && n > 0 && n <= 1 && row[2] !== undefined) continue; // skip % share col
        return n;
      }
    }
    return 0;
  };
  const findAllocRowByLabel = (pattern: RegExp, fallbackRow: number): unknown[] => {
    for (let r = 0; r < allocGrid.length; r++) {
      const label = String(allocGrid[r]?.[0] || "").trim();
      if (pattern.test(label)) return allocGrid[r];
    }
    return allocRow(fallbackRow);
  };

  const openingBalance =
    pickAmountInRow(findAllocRowByLabel(/opening\s*bal/i, 9)) || summary.balanceBroughtForward;
  const salary = pickAmountInRow(findAllocRowByLabel(/\bsalary\b/i, 10));
  const totalAvailable =
    pickAmountInRow(findAllocRowByLabel(/total\s*available/i, 11)) || openingBalance + salary;
  const totalRecurringAndDebts = pickAmountInRow(
    findAllocRowByLabel(/recurring|total.*debt|liabilit/i, 12)
  );
  const finalAllocationFund =
    pickAmountInRow(findAllocRowByLabel(/final|distributable|allocation\s*fund/i, 13)) ||
    Math.max(0, totalAvailable - totalRecurringAndDebts);

  // Bills M16:P27 (label-driven so rows 16..26 across template versions match reliably)
  const bills: RecurringBillStatus[] = [];
  for (let r = 16; r <= 27; r++) {
    const row = allocRow(r);
    const label = String(row[0] || "").trim();
    const rowType = String(row[1] || "").trim();
    if (
      !label ||
      /^(recurring|item|bills|fixed|credit dues|status|total)/i.test(label)
    ) {
      continue;
    }
    const isBillRow =
      /fixed|variable liability/i.test(rowType) || (r >= 17 && r <= 26);
    if (!isBillRow) continue;

    const amount = pickAmountInRow(row);
    const status = amount <= 0 ? "N/A" : normalizeStatus(row[3] ?? row[2]);
    bills.push({
      label,
      amount,
      status,
      isCreditDue: /variable liability/i.test(rowType) || r >= 23,
    });
  }

  // 5-Bucket Split M28:P38 (matched by label in Col M, with Destination Account read directly from Col P)
  const bucketDefs: {
    key: BucketStatus["key"];
    label: string;
    matcher: RegExp;
    pct: number;
    defaultBank: string;
    isSavingsSide: boolean;
  }[] = [
    {
      key: "house",
      label: "House Expenses",
      matcher: /^house\s*expenses?/i,
      pct: config.buckets.house,
      defaultBank: config.spendingBankName || "Spending Bank",
      isSavingsSide: false,
    },
    {
      key: "investment",
      label: "Investment",
      matcher: /^investment/i,
      pct: config.buckets.investment,
      defaultBank: config.salaryBankName || "Savings / RD Bank",
      isSavingsSide: true,
    },
    {
      key: "travel",
      label: "Travel",
      matcher: /^travel/i,
      pct: config.buckets.travel,
      defaultBank: config.spendingBankName || "Spending Bank",
      isSavingsSide: false,
    },
    {
      key: "guiltFree",
      label: "Guilt-Free",
      matcher: /^guilt/i,
      pct: config.buckets.guiltFree,
      defaultBank: config.spendingBankName || "Spending Bank",
      isSavingsSide: false,
    },
    {
      key: "savings",
      label: "Savings & Emergency",
      matcher: /^savings\s*&?\s*emergency/i,
      pct: config.buckets.savings,
      defaultBank: config.salaryBankName || "Savings / RD Bank",
      isSavingsSide: true,
    },
  ];

  const buckets: BucketStatus[] = bucketDefs.map((def) => {
    const row =
      allocGrid.find((r) => def.matcher.test(String(r?.[0] || "").trim())) || [];
    let pct = def.pct;
    for (const pIdx of [1, 2]) {
      const raw = row[pIdx];
      if (raw !== undefined && raw !== null && String(raw).trim() !== "") {
        const parsed = parseSheetPct(raw);
        if (parsed > 0 && parsed <= 100) {
          pct = Math.round(parsed);
          break;
        }
      }
    }
    const allocatedFromSheet = parseSheetNum(row[2]);
    const allocated =
      allocatedFromSheet > 0 ? allocatedFromSheet : Math.round((finalAllocationFund * pct) / 100);
    const destFromSheet = String(row[3] || "").trim();
    const targetBank = destFromSheet || def.defaultBank;
    const isSavingsSide =
      def.isSavingsSide || /rd|sav|icici/i.test(targetBank);

    let spent = 0;
    if (def.key === "house") {
      // Only non-recurring / household expenses if tracked, or 0 if recurring bills were deducted pre-bucket
      spent = 0;
    } else if (def.key === "investment") {
      spent = summary.netInvestments;
    } else if (def.key === "travel") {
      spent = transactions
        .filter((t) => t.type === "Debit" && t.category === "Transport & Fuel")
        .reduce((s, t) => s + t.amount, 0);
    } else if (def.key === "guiltFree") {
      spent = transactions
        .filter(
          (t) =>
            t.type === "Debit" &&
            ["Food & Groceries", "Shopping", "Entertainment", "Variable Expenses"].includes(
              t.category
            )
        )
        .reduce((s, t) => s + t.amount, 0);
    }

    return {
      key: def.key,
      label: String(row[0] || def.label),
      percentage: pct,
      targetBank,
      isSavingsSide,
      allocated,
      spent,
      remaining: Math.max(0, allocated - spent),
    };
  });

  // Read Transfer Total rows directly from allocGrid
  const transferRows = allocGrid.filter((r) =>
    /^transfer\s*total/i.test(String(r?.[0] || "").trim())
  );
  const spendingTransferRow =
    transferRows.find((r) => !/rd|sav/i.test(String(r?.[0] || ""))) || transferRows[0];
  const savingsTransferRow =
    transferRows.find((r) => /rd|sav/i.test(String(r?.[0] || ""))) || transferRows[1];

  const spendingPct = buckets
    .filter((b) => !b.isSavingsSide)
    .reduce((s, b) => s + b.percentage, 0);
  const savingsPct = buckets
    .filter((b) => b.isSavingsSide)
    .reduce((s, b) => s + b.percentage, 0);

  const sheetSpendingTotal = spendingTransferRow ? pickAmountInRow(spendingTransferRow) : 0;
  const sheetSavingsTotal = savingsTransferRow ? pickAmountInRow(savingsTransferRow) : 0;

  const paydaySummary: PaydaySummary = {
    openingBalance,
    salary,
    totalAvailable,
    totalRecurringAndDebts,
    finalAllocationFund,
    spendingBankTotal:
      sheetSpendingTotal > 0
        ? sheetSpendingTotal
        : Math.round((finalAllocationFund * spendingPct) / 100),
    savingsBankTotal:
      sheetSavingsTotal > 0
        ? sheetSavingsTotal
        : Math.round((finalAllocationFund * savingsPct) / 100),
    spendingBankLabel: String(spendingTransferRow?.[3] || config.spendingBankName || "Spending Bank"),
    savingsBankLabel: String(savingsTransferRow?.[3] || config.salaryBankName || "Savings / RD Bank"),
  };

  // Portfolio Vehicles (_MasterData!BS1:BV6, skipping header & Total Investments rows)
  const vehicleRows = vehiclesGrid
    .filter((r) => {
      const label = String(r?.[0] || "").trim();
      return label && !/^investment vehicle$/i.test(label) && !/^total investments$/i.test(label);
    })
    .slice(0, 3);

  const primaryVehicles = [0, 1, 2].map((i) => {
    const row = vehicleRows[i] || [];
    const name = String(row[0] || config.investmentVehicles[i]?.name || `Vehicle ${i + 1}`);
    const addedFromSheet = parseSheetNum(row[1]);
    const openingCorpus = parseSheetNum(row[2]) || config.investmentVehicles[i]?.openingCorpus || 0;
    const totalFromSheet = parseSheetNum(row[3]);
    const cumulativeCols = masterRows.reduce((acc, mr) => acc + parseSheetNum(mr[21 + i]), 0);
    const totalCorpus = totalFromSheet > 0 ? totalFromSheet : openingCorpus + cumulativeCols;

    const kw = (config.investmentVehicles[i]?.smsKeyword || name).toLowerCase();
    const txAdded = transactions
      .filter(
        (t) =>
          t.type === "Debit" &&
          t.category === "RD / SIP / Investments" &&
          `${t.merchant} ${t.rawSms}`.toLowerCase().includes(kw)
      )
      .reduce((s, t) => s + t.amount, 0);

    const monthlyAdded = addedFromSheet > 0 ? addedFromSheet : txAdded;

    return {
      name,
      vehicleType: config.investmentVehicles[i]?.vehicleType || "RD",
      openingCorpus,
      monthlyAdded,
      totalCorpus,
      targetAmount: config.investmentVehicles[i]?.targetAmount ?? 0,
      targetDate: config.investmentVehicles[i]?.targetDate,
    };
  });

  // Extra FD / Post Office / PPF / Bond vehicles configured by the user
  const extraVehicles = (config.extraVehicles || []).map((ev) => {
    const kwParts = (ev.smsKeyword || ev.name)
      .toLowerCase()
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const monthlyAdded = transactions
      .filter((t) => {
        if (t.type !== "Debit" || t.category !== "RD / SIP / Investments") return false;
        const hay = `${t.merchant} ${t.rawSms}`.toLowerCase();
        return kwParts.some((k) => hay.includes(k));
      })
      .reduce((s, t) => s + t.amount, 0);
    return {
      name: ev.name,
      vehicleType: ev.vehicleType || "FD",
      openingCorpus: ev.openingCorpus || 0,
      monthlyAdded,
      totalCorpus: (ev.openingCorpus || 0) + monthlyAdded,
      targetAmount: ev.targetAmount ?? 0,
      targetDate: ev.targetDate,
    };
  });

  const vehicles = [...primaryVehicles, ...extraVehicles];

  const verificationStatus = String(allocRow(42)[1] || allocRow(41)[1] || "Verified");

  return {
    activeTab,
    snapshot: {
      tabName: activeTab,
      summary,
      creditFacilities,
      paydaySummary,
      bills,
      buckets,
      verificationStatus,
      transactions: [...transactions].reverse(),
      availableTabs: monthlyTabs,
    },
    portfolio: {
      vehicles,
      totalCorpus: vehicles.reduce((s, v) => s + v.totalCorpus, 0),
      monthlyTotalAdded: vehicles.reduce((s, v) => s + v.monthlyAdded, 0),
    },
  };
}

export async function appendTransactionToSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  tx: Omit<TransactionRow, "rowIndex">
): Promise<void> {
  await ensureMonthTabExists(accessToken, spreadsheetId, tabName);
  const qTab = `'${tabName.replace(/'/g, "''")}'`;
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      `${qTab}!A2:H500`
    )}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({
        values: [[tx.date, tx.bank, tx.type, tx.category, tx.merchant, tx.amount, tx.mode, tx.rawSms]],
      }),
    }
  );
}

export async function updateTransactionCategoryInSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rowIndex: number,
  newCategory: TransactionCategory
): Promise<void> {
  const qTab = `'${tabName.replace(/'/g, "''")}'`;
  const range = `${qTab}!D${rowIndex}`;
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      range
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        range,
        majorDimension: "ROWS",
        values: [[newCategory]],
      }),
    }
  );
}

export async function updateTransactionRowInSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rowIndex: number,
  tx: Omit<TransactionRow, "rowIndex">
): Promise<void> {
  const qTab = `'${tabName.replace(/'/g, "''")}'`;
  const range = `${qTab}!A${rowIndex}:G${rowIndex}`;
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      range
    )}?valueInputOption=USER_ENTERED`,
    accessToken,
    {
      method: "PUT",
      body: JSON.stringify({
        range,
        majorDimension: "ROWS",
        values: [[tx.date, tx.bank, tx.type, tx.category, tx.merchant, tx.amount, tx.mode]],
      }),
    }
  );
}

export async function deleteTransactionRowInSheet(
  accessToken: string,
  spreadsheetId: string,
  tabName: string,
  rowIndex: number
): Promise<void> {
  const qTab = `'${tabName.replace(/'/g, "''")}'`;
  const range = `${qTab}!A${rowIndex}:H${rowIndex}`;
  await googleFetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/${encodeURIComponent(
      range
    )}:clear`,
    accessToken,
    {
      method: "POST",
      body: JSON.stringify({}),
    }
  );
}

export async function syncConfigToExistingSheet(
  accessToken: string,
  spreadsheetId: string,
  config: UserConfig,
  provisioning: ProvisioningState
): Promise<void> {
  await customizeSpreadsheetWithConfig(accessToken, spreadsheetId, config);
  await saveMetadataToSheet(accessToken, spreadsheetId, {
    config,
    scriptId: provisioning.scriptId,
    webAppUrl: provisioning.webAppUrl,
    provisionedAt: provisioning.provisionedAt,
  });
}

/**
 * Extracts a Google Spreadsheet ID from either a full Google Sheets URL or a raw ID.
 */
export interface WebhookTestResult {
  ok: boolean;
  needsAuthorization?: boolean;
  invalidUrlReason?: string;
  sheetName?: string;
  activeTab?: string;
  error?: string;
}

export async function testWebhookConnection(webAppUrl: string): Promise<WebhookTestResult> {
  const trimmed = webAppUrl.trim();
  if (!trimmed) {
    return { ok: false, invalidUrlReason: "No Webhook URL configured." };
  }
  if (/\/macros\/library\//i.test(trimmed)) {
    return {
      ok: false,
      invalidUrlReason:
        "This is a script library URL (/macros/library/...). Paste your Web App URL ending in /exec instead.",
    };
  }
  if (!/^https:\/\/script\.google\.com\/macros\/s\/[^/]+\/exec/i.test(trimmed)) {
    return {
      ok: false,
      invalidUrlReason: "Webhook URL must start with https://script.google.com/macros/s/.../exec",
    };
  }

  try {
    const sep = trimmed.includes("?") ? "&" : "?";
    const resp = await fetch(`${trimmed}${sep}setup=1`, { method: "GET", mode: "cors" });
    if (!resp.ok) {
      return {
        ok: false,
        needsAuthorization: resp.status === 401 || resp.status === 403,
        error: `HTTP ${resp.status}`,
      };
    }
    const text = await resp.text();
    try {
      const json = JSON.parse(text) as {
        status?: string;
        spreadsheetAuthorized?: boolean;
        sheetName?: string;
        activeTab?: string;
        error?: string;
      };
      if (json.status === "active" && json.spreadsheetAuthorized !== false) {
        return {
          ok: true,
          sheetName: json.sheetName,
          activeTab: json.activeTab,
        };
      }
      return {
        ok: false,
        needsAuthorization: json.status === "needs_auth" || json.spreadsheetAuthorized === false,
        error: json.error || "Apps Script needs 1-time Google authorization.",
      };
    } catch {
      // HTML returned instead of JSON -> Google returned an Authorization Required page!
      return {
        ok: false,
        needsAuthorization: true,
        error: "Google returned an authorization screen instead of JSON.",
      };
    }
  } catch {
    // CORS failure on Apps Script /exec happens when Google redirects to accounts.google.com for authorization
    return {
      ok: false,
      needsAuthorization: true,
      error:
        "Apps Script needs 1-time authorization (or deploy access set to Anyone) before Shortcuts can write to your Sheet.",
    };
  }
}

export function extractSpreadsheetId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const urlMatch = trimmed.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(trimmed)) return trimmed;
  return null;
}

/**
 * Links an already-configured PaydayFlow Google Sheet & optional Apps Script /exec URL
 * strictly read-only (never edits or overwrites the user's existing Sheet cells).
 */
export async function linkExistingSpreadsheet(
  accessToken: string,
  sheetUrlOrId: string,
  baseConfig: UserConfig = DEFAULT_USER_CONFIG,
  optionalWebAppUrl?: string
): Promise<StoredUserBundle> {
  const spreadsheetId = extractSpreadsheetId(sheetUrlOrId);
  if (!spreadsheetId) {
    throw new Error("Please paste a valid Google Sheet URL or Spreadsheet ID.");
  }

  const meta = await googleFetch<{
    spreadsheetUrl?: string;
    sheets: { properties: { title: string } }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetUrl,sheets.properties.title`,
    accessToken
  );

  const titles = meta.sheets.map((s) => s.properties.title);
  const monthlyTabs = titles.filter(isMonthlyTabTitle);
  if (!titles.includes("_Template") && monthlyTabs.length === 0) {
    throw new Error(
      "This spreadsheet does not look like a PaydayFlow Financial Manager Sheet (missing _Template or monthly tabs)."
    );
  }

  const activeTab = monthlyTabs[0] || "_Template";
  const qActive = `'${activeTab.replace(/'/g, "''")}'`;

  const ranges = [
    "_MasterData!BZ1:CA2",
    "'Master Dashboard'!A1",
    `${qActive}!M2:O4`,
    `${qActive}!M16:P38`,
    "_MasterData!BS1:BV6",
    `${qActive}!A2:H80`,
  ];
  const query = ranges.map((r) => `ranges=${encodeURIComponent(r)}`).join("&");
  const batch = await googleFetch<{
    valueRanges: { values?: string[][] }[];
  }>(
    `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values:batchGet?${query}&valueRenderOption=UNFORMATTED_VALUE`,
    accessToken
  );

  const metaRaw = batch.valueRanges?.[0]?.values?.[0]?.[1] || batch.valueRanges?.[0]?.values?.[0]?.[0];
  let resolvedConfig: UserConfig = { ...baseConfig };
  let existingScriptId: string | undefined;
  let existingWebAppUrl = optionalWebAppUrl?.trim() || undefined;

  if (metaRaw) {
    try {
      const parsed = JSON.parse(String(metaRaw)) as {
        config?: UserConfig;
        scriptId?: string;
        webAppUrl?: string;
      };
      if (parsed.config) resolvedConfig = parsed.config;
      if (parsed.scriptId) existingScriptId = parsed.scriptId;
      if (!existingWebAppUrl && parsed.webAppUrl) existingWebAppUrl = parsed.webAppUrl;
    } catch {
      // fallback to reading sheet cells
    }
  }

  if (!metaRaw) {
    const titleCell = String(batch.valueRanges?.[1]?.values?.[0]?.[0] || "");
    const nameMatch = titleCell.match(/^([A-Za-z]+)'S FINANCE HUB/i);
    if (nameMatch?.[1]) {
      resolvedConfig.firstName =
        nameMatch[1].charAt(0).toUpperCase() + nameMatch[1].slice(1).toLowerCase();
    }

    const ccRows = batch.valueRanges?.[2]?.values || [];
    resolvedConfig.creditFacilities = resolvedConfig.creditFacilities.map((fac, idx) => {
      const row = ccRows[idx] || [];
      const name = String(row[0] || "").trim();
      const limit = parseSheetNum(row[2]);
      const disabled = !name || /\(disabled\)/i.test(name);
      return {
        ...fac,
        enabled: !disabled && limit > 0,
        name: name ? name.replace(/\s*\(disabled\)/i, "").trim() : fac.name,
        smsKeyword: name ? name.replace(/\s*\(disabled\)/i, "").trim() : fac.smsKeyword,
        limit: limit > 0 ? limit : fac.limit,
        isBnpl: /pay\s*later|bnpl|slice|simpl|lazypay|credit\s*line/i.test(name),
      };
    }) as UserConfig["creditFacilities"];

    const allocSection = batch.valueRanges?.[3]?.values || [];

    // Fixed Bills matched dynamically
    const fixedBillRows = allocSection
      .filter((r) => {
        const label = String(r?.[0] || "").trim();
        const kind = String(r?.[1] || "").trim();
        return /fixed/i.test(kind) && label && !/^total/i.test(label);
      })
      .slice(0, 6);

    resolvedConfig.recurringBills = resolvedConfig.recurringBills.map((bill, idx) => {
      const row = fixedBillRows[idx] || [];
      const label = String(row[0] || "").trim();
      const amount = parseSheetNum(row[2]);
      return {
        ...bill,
        label: label || bill.label,
        amount: amount || 0,
      };
    });

    // 5-Bucket percentages matched by label
    const bucketMatchers: [keyof UserConfig["buckets"], RegExp][] = [
      ["house", /^house\s*expenses?/i],
      ["investment", /^investment/i],
      ["travel", /^travel/i],
      ["guiltFree", /^guilt/i],
      ["savings", /^savings\s*&?\s*emergency/i],
    ];
    const detectedBuckets = { ...resolvedConfig.buckets };
    for (const [key, re] of bucketMatchers) {
      const row = allocSection.find((r) => re.test(String(r?.[0] || "").trim()));
      if (!row) continue;
      for (const cell of [row[1], row[2]]) {
        if (cell !== undefined && cell !== null && String(cell).trim() !== "") {
          const pct = Math.round(parseSheetPct(cell));
          if (pct > 0 && pct <= 100) {
            detectedBuckets[key] = pct;
            break;
          }
        }
      }
    }
    const sum =
      detectedBuckets.house +
      detectedBuckets.investment +
      detectedBuckets.travel +
      detectedBuckets.guiltFree +
      detectedBuckets.savings;
    if (sum === 100) {
      resolvedConfig.buckets = detectedBuckets;
    }

    // Transfer Total bank labels (e.g. Axis / ICICI RD)
    const transferRows = allocSection.filter((r) =>
      /^transfer\s*total/i.test(String(r?.[0] || "").trim())
    );
    const spendTransfer = transferRows.find((r) => !/rd|sav/i.test(String(r?.[0] || "")));
    const savTransfer = transferRows.find((r) => /rd|sav/i.test(String(r?.[0] || "")));
    if (spendTransfer?.[3]) resolvedConfig.spendingBankName = String(spendTransfer[3]).trim();
    if (savTransfer?.[3]) resolvedConfig.salaryBankName = String(savTransfer[3]).trim();

    // Investment Vehicles from _MasterData!BS1:BV6 (skipping header & total row)
    const invRows = (batch.valueRanges?.[4]?.values || [])
      .filter((r) => {
        const label = String(r?.[0] || "").trim();
        return label && !/^investment vehicle$/i.test(label) && !/^total investments$/i.test(label);
      })
      .slice(0, 3);

    resolvedConfig.investmentVehicles = resolvedConfig.investmentVehicles.map((v, idx) => {
      const row = invRows[idx] || [];
      const name = String(row[0] || "").trim();
      const seed = parseSheetNum(row[2]);
      return {
        ...v,
        name: name || v.name,
        smsKeyword: name || v.smsKeyword,
        openingCorpus: seed || 0,
        targetAmount: 0, // ongoing by default unless user sets a specific target
      };
    }) as UserConfig["investmentVehicles"];

    // Fallback bank inference from transaction rows if Transfer Total didn't name them
    const txRows = batch.valueRanges?.[5]?.values || [];
    const cardNames = new Set(
      resolvedConfig.creditFacilities.map((c) => c.name.toLowerCase())
    );
    const debitBankCounts = new Map<string, number>();

    for (const r of txRows) {
      const bank = String(r[1] || "").trim();
      const type = String(r[2] || "").trim().toLowerCase();
      const cat = String(r[3] || "").trim().toLowerCase();
      const mode = String(r[6] || "").trim().toLowerCase();
      if (!bank) continue;

      if (type === "credit" && (cat === "salary" || cat === "balance brought forward")) {
        if (!savTransfer?.[3]) resolvedConfig.salaryBankName = bank;
      } else if (
        type === "debit" &&
        mode !== "credit card" &&
        mode !== "credit line" &&
        !cardNames.has(bank.toLowerCase())
      ) {
        debitBankCounts.set(bank, (debitBankCounts.get(bank) || 0) + 1);
      }
    }

    if (!spendTransfer?.[3]) {
      let topSpendBank = "";
      let topCount = 0;
      for (const [b, count] of debitBankCounts.entries()) {
        if (count > topCount) {
          topSpendBank = b;
          topCount = count;
        }
      }
      if (topSpendBank) {
        resolvedConfig.spendingBankName = topSpendBank;
      }
    }
  }

  return {
    config: resolvedConfig,
    provisioning: {
      spreadsheetId,
      spreadsheetUrl:
        meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`,
      scriptId: existingScriptId,
      webAppUrl: existingWebAppUrl,
      provisionedAt: new Date().toISOString(),
    },
  };
}
