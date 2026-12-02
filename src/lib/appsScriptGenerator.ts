import { UserConfig } from "@/types/finance";

export function generateAppsScriptManifest(timezone: string): string {
  return JSON.stringify(
    {
      timeZone: timezone || "Asia/Kolkata",
      dependencies: {},
      exceptionLogging: "STACKDRIVER",
      runtimeVersion: "V8",
      oauthScopes: [
        "https://www.googleapis.com/auth/spreadsheets",
        "https://www.googleapis.com/auth/script.scriptapp",
      ],
      webapp: {
        executeAs: "USER_DEPLOYING",
        access: "ANYONE_ANONYMOUS",
      },
    },
    null,
    2
  );
}

export function generateAppsScript(config: UserConfig): string {
  const safeJson = (val: unknown) => JSON.stringify(val);

  const enabledFacilities = [
    ...config.creditFacilities,
    ...(config.extraCreditFacilities || []),
  ]
    .filter((f) => f.enabled && f.name.trim())
    .map((f) => ({
      name: f.name.trim(),
      last4: f.last4.trim(),
      smsKeyword: f.smsKeyword.trim(),
      limit: Number(f.limit) || 0,
      isBnpl: Boolean(f.isBnpl),
    }));

  const recurringBills = config.recurringBills.map((b) => ({
    label: b.label.trim(),
    amount: Number(b.amount) || 0,
    smsKeyword: b.smsKeyword.trim(),
  }));

  const investmentVehicles = [
    ...config.investmentVehicles,
    ...(config.extraVehicles || []),
  ].map((v) => ({
    name: v.name.trim(),
    smsKeyword: v.smsKeyword.trim(),
  }));

  const extraBanks = (config.extraBanks || []).map((b) => ({
    name: b.name.trim(),
    last4: b.last4.trim(),
    debitLast4: (b.debitCardLast4 || "").trim(),
    smsKeyword: (b.smsKeyword || "").trim(),
  }));

  const customSmsRules = (config.customSmsRules || []).map((r) => ({
    keyword: r.keyword.trim(),
    bank: r.bank.trim(),
    type: r.type,
    category: r.category,
    mode: r.mode,
  }));

  const customCategories = (config.customCategories || []).map((c) => ({
    tagName: c.tagName.trim(),
    sheetCategory: c.sheetCategory,
    smsKeywords: c.smsKeywords.trim(),
  }));

  const appConfigBlock = {
    OWNER_NAME: config.firstName.trim() || "User",
    TIMEZONE: config.timezone || "Asia/Kolkata",
    CURRENCY_SYMBOL: config.currencySymbol || "₹",
    SALARY_BANK_NAME: config.salaryBankName.trim() || "Salary Bank",
    SALARY_BANK_LAST4: config.salaryBankLast4.trim(),
    SALARY_BANK_DEBIT_LAST4: (config.salaryBankDebitLast4 || "").trim(),
    SPENDING_BANK_NAME: config.spendingBankName.trim() || "Spending Bank",
    SPENDING_BANK_LAST4: config.spendingBankLast4.trim(),
    SPENDING_BANK_DEBIT_LAST4: (config.spendingBankDebitLast4 || "").trim(),
    SELF_MOBILE_LAST5: config.selfMobileLast5.trim(),
    EXTRA_BANKS: extraBanks,
    SALARY_ROLLOVER_DAY: Math.min(31, Math.max(1, Number(config.rolloverDay) || 25)),
    SALARY_SMS_KEYWORD: config.salarySmsKeyword.trim() || "SALARY",
    PASS_THROUGH_WINDOW_DAYS: 2,
    CREDIT_FACILITIES: enabledFacilities,
    RECURRING_BILLS: recurringBills,
    INVESTMENT_VEHICLES: investmentVehicles,
    CUSTOM_SMS_RULES: customSmsRules,
    CUSTOM_CATEGORIES: customCategories,
  };

  return `/**
 * PaydayFlow — Automated Financial Engine (Compiled for ${appConfigBlock.OWNER_NAME})
 * Runs privately inside the user's own Google Sheet via Google Apps Script V8.
 */

var CONFIG = ${safeJson(appConfigBlock)};

var PROTECTED_CATEGORIES = [
  "Salary",
  "Balance Brought Forward",
  "Fixed Liabilities",
  "RD / SIP / Investments",
  "Internal Transfer"
];

var PROTECTED_MODES = [
  "Credit Card",
  "Credit Line",
  "Carry Forward"
];

var FOOTER_SPLIT_REGEX = /to dispute|call 1800|to convert this txn|avl lmt|avl bal|available balance|reward points|not you\\?|sms block/i;

function doGet(e) {
  var sheetName = "";
  var activeTab = "";
  var spreadsheetAuthorized = false;
  var authError = "";

  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    sheetName = ss.getName();
    spreadsheetAuthorized = true;

    if (e && e.parameter && e.parameter.setup === "1") {
      var monthSheet = createMonthlySheet();
      activeTab = monthSheet ? monthSheet.getName() : "";
      installMonthlyTrigger();
    }
  } catch (err) {
    authError = err && err.message ? err.message : String(err);
  }

  return ContentService.createTextOutput(
    JSON.stringify({
      status: spreadsheetAuthorized ? "active" : "needs_auth",
      app: "PaydayFlow",
      owner: CONFIG.OWNER_NAME,
      timezone: CONFIG.TIMEZONE,
      spreadsheetAuthorized: spreadsheetAuthorized,
      sheetName: sheetName,
      activeTab: activeTab,
      error: authError || undefined,
      timestamp: new Date().toISOString()
    })
  ).setMimeType(ContentService.MimeType.JSON);
}

function installMonthlyTrigger() {
  try {
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === "createMonthlySheet") {
        return;
      }
    }
    ScriptApp.newTrigger("createMonthlySheet")
      .timeBased()
      .onMonthDay(1)
      .atHour(1)
      .create();
  } catch (err) {
    // Non-fatal if trigger scope not granted yet
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(15000);

  try {
    var payload = parseRequestPayload_(e);
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var now = new Date();

    if (payload.action === "ping") {
      return jsonResponse_({ status: "active", sheet: ss.getName() });
    }

    if (payload.action === "create_month") {
      var ensured = createMonthlySheet();
      return jsonResponse_({ status: "ok", sheet: ensured ? ensured.getName() : "" });
    }

    var rawSmsCandidate = String(
      payload.sms || payload.message || payload.body || payload.text || payload.rawSms || payload.msg || ""
    ).trim();

    if (
      payload.action === "manual_entry" ||
      (!rawSmsCandidate && (payload.note || payload.merchant || payload.item || payload.description || payload.amount))
    ) {
      if (!payload.note && (payload.item || payload.description)) {
        payload.note = payload.item || payload.description;
      }
      var manual = parseManualEntry_(payload, now);
      if (!manual.amount || manual.amount <= 0) {
        return jsonResponse_({ status: "error", message: "Invalid amount for manual_entry" });
      }

      var targetSheet = getOrCreateTargetMonthSheet(ss, now, manual.category === "Salary");
      var rowValues = [
        manual.date,
        manual.bank,
        manual.type,
        manual.category,
        manual.merchant,
        manual.amount,
        manual.mode,
        manual.rawNote || ""
      ];

      var newRowIndex = appendTransactionRow_(targetSheet, rowValues);
      var passThroughMatched = tryAutoMatchPassThrough(targetSheet, newRowIndex);

      return jsonResponse_({
        status: "success",
        type: "manual_entry",
        action: "manual_entry",
        sheet: targetSheet.getName(),
        row: newRowIndex,
        passThroughMatched: passThroughMatched,
        transaction: {
          date: manual.date,
          bank: manual.bank,
          type: manual.type,
          category: manual.category,
          merchant: manual.merchant,
          amount: manual.amount,
          mode: manual.mode
        }
      });
    }

    var smsText = rawSmsCandidate;
    if (!smsText) {
      return jsonResponse_({ status: "error", message: "Missing sms or manual_entry payload" });
    }

    var parsed = parseBankSMS(smsText, now);
    if (parsed.skipped) {
      return jsonResponse_({
        status: "ignored",
        reason: parsed.skipReason
      });
    }

    var isSalary = parsed.type === "Credit" && parsed.category === "Salary";
    var smsSheet = getOrCreateTargetMonthSheet(ss, now, isSalary);

    if (isDuplicateTransaction(smsSheet, parsed)) {
      return jsonResponse_({
        status: "duplicate_skipped",
        sheet: smsSheet.getName(),
        message: "Duplicate SMS or 12-digit reference detected in last 60 rows"
      });
    }

    var smsRowValues = [
      parsed.date,
      parsed.bank,
      parsed.type,
      parsed.category,
      parsed.merchant,
      parsed.amount,
      parsed.mode,
      parsed.rawSms
    ];

    var insertedRow = appendTransactionRow_(smsSheet, smsRowValues);
    var matched = tryAutoMatchPassThrough(smsSheet, insertedRow);

    return jsonResponse_({
      status: "success",
      type: "sms",
      action: "sms",
      sheet: smsSheet.getName(),
      row: insertedRow,
      passThroughMatched: matched,
      parsed: parsed,
      transaction: parsed
    });
  } catch (err) {
    return jsonResponse_({
      status: "error",
      message: err && err.message ? err.message : String(err)
    });
  } finally {
    lock.releaseLock();
  }
}

/**
 * Time-driven monthly fallback trigger (never duplicates an existing tab).
 */
function createMonthlySheet() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var now = new Date();
  var currentTabName = formatMonthTabName_(now);
  if (ss.getSheetByName(currentTabName)) {
    return ss.getSheetByName(currentTabName);
  }
  var prevDate = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  var prevTabName = formatMonthTabName_(prevDate);
  return createMonthTabWithCarryForward(ss, currentTabName, prevTabName);
}

/**
 * Salary-Triggered Month Rollover:
 * On or after SALARY_ROLLOVER_DAY: returns next month's tab if it already exists;
 * otherwise creates it ONLY when isSalaryCredit === true.
 */
function getOrCreateTargetMonthSheet(ss, txDate, isSalaryCredit) {
  var tz = CONFIG.TIMEZONE || "Asia/Kolkata";
  var dayOfMonth = Number(Utilities.formatDate(txDate, tz, "d"));
  var year = Number(Utilities.formatDate(txDate, tz, "yyyy"));
  var monthIndex = Number(Utilities.formatDate(txDate, tz, "M")) - 1;

  var currentTabName = formatMonthTabName_(new Date(year, monthIndex, 1));
  var prevTabName = formatMonthTabName_(new Date(year, monthIndex - 1, 1));

  if (dayOfMonth >= CONFIG.SALARY_ROLLOVER_DAY) {
    var nextDate = new Date(year, monthIndex + 1, 1);
    var nextTabName = formatMonthTabName_(nextDate);
    var existingNext = ss.getSheetByName(nextTabName);
    if (existingNext) {
      return existingNext;
    }
    if (isSalaryCredit === true) {
      return createMonthTabWithCarryForward(ss, nextTabName, currentTabName);
    }
  }

  var existingCurrent = ss.getSheetByName(currentTabName);
  if (existingCurrent) {
    return existingCurrent;
  }
  return createMonthTabWithCarryForward(ss, currentTabName, prevTabName);
}

/**
 * Clones _Template into targetTabName at Tab 2 (keeping Master Dashboard at Tab 1),
 * inserts live carry-forward formula at Row 2, and auto-links previous month CC/BNPL dues into O24:O26.
 */
function createMonthTabWithCarryForward(ss, targetTabName, prevTabName) {
  var existing = ss.getSheetByName(targetTabName);
  if (existing) {
    return existing;
  }

  var template = ss.getSheetByName("_Template");
  if (!template) {
    throw new Error("_Template tab not found in spreadsheet.");
  }

  var newSheet = template.copyTo(ss);
  newSheet.setName(targetTabName);
  newSheet.showSheet();

  // Position newly cloned monthly tab at Tab 2 so Master Dashboard stays Tab 1
  ss.setActiveSheet(newSheet);
  ss.moveActiveSheet(2);

  var prevSheet = prevTabName ? ss.getSheetByName(prevTabName) : null;
  if (prevSheet) {
    var firstDayIso = Utilities.formatDate(parseTabDate_(targetTabName), CONFIG.TIMEZONE, "yyyy-MM-dd");
    var quotedPrev = "'" + prevTabName.replace(/'/g, "''") + "'";
    var carryFormula =
      "=MAX(0, SUMIFS(" +
      quotedPrev + "!F2:F500, " +
      quotedPrev + "!C2:C500, \\"Credit\\") - SUMIFS(" +
      quotedPrev + "!F2:F500, " +
      quotedPrev + "!C2:C500, \\"Debit\\", " +
      quotedPrev + "!G2:G500, \\"<>Credit Card\\", " +
      quotedPrev + "!G2:G500, \\"<>Credit Line\\", " +
      quotedPrev + "!E2:E500, \\"<>Amazon pay later\\"))";

    newSheet.getRange("A2:H2").setValues([[
      firstDayIso,
      CONFIG.SALARY_BANK_NAME,
      "Credit",
      "Balance Brought Forward",
      "Balance B/F from " + prevTabName,
      carryFormula,
      "Carry Forward",
      ""
    ]]);

    // Auto-link previous month's Credit Card & Credit Line spends (N2:N4) into O24:O26
    newSheet.getRange("O24:O26").setFormulas([
      ["=" + quotedPrev + "!N2"],
      ["=" + quotedPrev + "!N3"],
      ["=" + quotedPrev + "!N4"]
    ]);
  }

  return newSheet;
}

/**
 * Checks exact Raw SMS match OR 12-digit UPI/IMPS reference across the last 60 rows.
 */
function isDuplicateTransaction(sheet, parsed) {
  var lastRow = getLastDataRowInLog_(sheet);
  if (lastRow < 2) return false;

  var startRow = Math.max(2, lastRow - 59);
  var numRows = lastRow - startRow + 1;
  var values = sheet.getRange(startRow, 1, numRows, 8).getValues();

  var incomingRaw = String(parsed.rawSms || "").trim();
  var incomingRefMatch = incomingRaw.match(/\\b(\\d{12})\\b/);
  var incomingRef = incomingRefMatch ? incomingRefMatch[1] : null;

  for (var i = 0; i < values.length; i++) {
    var existingRaw = String(values[i][7] || "").trim();
    if (!existingRaw) continue;

    if (incomingRaw && existingRaw === incomingRaw) {
      return true;
    }

    if (incomingRef) {
      var existingRefMatch = existingRaw.match(/\\b(\\d{12})\\b/);
      if (existingRefMatch && existingRefMatch[1] === incomingRef) {
        return true;
      }
    }
  }

  return false;
}

/**
 * 48-Hour Pass-Through Auto-Matcher (3-tuple score: diffDays, bankPenalty, distance).
 */
function isBetterScore_(a, b) {
  for (var k = 0; k < a.length; k++) {
    if (a[k] < b[k]) return true;
    if (a[k] > b[k]) return false;
  }
  return false;
}

function isEligibleForPassThrough_(row) {
  var type = String(row[2] || "").trim();
  var category = String(row[3] || "").trim();
  var merchant = String(row[4] || "").trim().toLowerCase();
  var amount = Number(row[5]) || 0;
  var mode = String(row[6] || "").trim();

  if (type !== "Credit" && type !== "Debit") return false;
  if (amount <= 0) return false;
  if (PROTECTED_CATEGORIES.indexOf(category) !== -1) return false;
  if (PROTECTED_MODES.indexOf(mode) !== -1) return false;
  if (merchant === "amazon pay later") return false;
  return true;
}

function tryAutoMatchPassThrough(sheet, newRowIndex) {
  if (!newRowIndex || newRowIndex < 2) return false;

  var rowVals = sheet.getRange(newRowIndex, 1, 1, 8).getValues()[0];
  if (!isEligibleForPassThrough_(rowVals)) return false;

  var newDate = toDateOnly_(rowVals[0]);
  var newBank = String(rowVals[1] || "").trim().toLowerCase();
  var newType = String(rowVals[2] || "").trim();
  var newMerchant = String(rowVals[4] || "").trim();
  var newAmount = Number(rowVals[5]) || 0;

  var lastRow = getLastDataRowInLog_(sheet);
  var startRow = Math.max(2, lastRow - 59);
  var numRows = lastRow - startRow + 1;
  if (numRows < 2) return false;

  var rows = sheet.getRange(startRow, 1, numRows, 8).getValues();
  var bestCandidateRow = -1;
  var bestScore = [999, 999, 999];

  for (var i = rows.length - 1; i >= 0; i--) {
    var candidateRowNum = startRow + i;
    if (candidateRowNum === newRowIndex) continue;
    if (!isEligibleForPassThrough_(rows[i])) continue;

    var candDate = toDateOnly_(rows[i][0]);
    var candBank = String(rows[i][1] || "").trim().toLowerCase();
    var candType = String(rows[i][2] || "").trim();
    var candAmount = Number(rows[i][5]) || 0;

    if (candType === newType) continue;
    if (Math.abs(candAmount - newAmount) > 0.01) continue;

    var dayDiff = Math.abs((newDate.getTime() - candDate.getTime()) / (1000 * 60 * 60 * 24));
    if (dayDiff > CONFIG.PASS_THROUGH_WINDOW_DAYS) continue;

    var bankPenalty = (candBank && newBank && candBank === newBank) ? 0 : 1;
    var distance = Math.abs(candidateRowNum - newRowIndex);
    var score = [dayDiff, bankPenalty, distance];

    if (isBetterScore_(score, bestScore)) {
      bestScore = score;
      bestCandidateRow = candidateRowNum;
    }
  }

  if (bestCandidateRow === -1) return false;

  var candMerchant = String(sheet.getRange(bestCandidateRow, 5).getValue() || "").trim();
  sheet.getRange(newRowIndex, 4).setValue("Internal Transfer");
  sheet.getRange(bestCandidateRow, 4).setValue("Internal Transfer");

  if (newMerchant.indexOf("[Pass-Through]") === -1) {
    sheet.getRange(newRowIndex, 5).setValue((newMerchant + " [Pass-Through]").trim());
  }
  if (candMerchant.indexOf("[Pass-Through]") === -1) {
    sheet.getRange(bestCandidateRow, 5).setValue((candMerchant + " [Pass-Through]").trim());
  }

  return true;
}

/**
 * Full-sheet sweep for 48-hour Pass-Through matching.
 */
function reconcilePassThroughsInSheet(sheet) {
  var targetSheet = sheet || SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var lastRow = getLastDataRowInLog_(targetSheet);
  var matches = 0;
  for (var r = 2; r <= lastRow; r++) {
    if (tryAutoMatchPassThrough(targetSheet, r)) {
      matches++;
    }
  }
  return matches;
}

/**
 * Footer-Stripped Bank & Card SMS Parser
 */
function parseBankSMS(rawSms, txDate) {
  var sms = String(rawSms || "").trim();
  var dateStr = Utilities.formatDate(txDate || new Date(), CONFIG.TIMEZONE || "Asia/Kolkata", "yyyy-MM-dd");

  var skipResult = function(reason) {
    return {
      skipped: true,
      skipReason: reason,
      date: dateStr,
      bank: "",
      type: "Debit",
      category: "Variable Expenses",
      merchant: "",
      amount: 0,
      mode: "Manual",
      rawSms: sms
    };
  };

  if (!sms) return skipResult("Empty SMS");

  if (/\\botp\\b|one[- ]time password|verification code|\\bpin\\b\\s+is/i.test(sms)) {
    return skipResult("OTP message skipped");
  }

  if (/\\b(declined|failed|unsuccessful|rejected|insufficient funds|timed out)\\b/i.test(sms)) {
    return skipResult("Declined or failed transaction skipped");
  }

  if (
    /\\b(statement|bill due|minimum amount due|total due|payment due|due date|outstanding balance)\\b/i.test(sms) &&
    !/\\b(debited|spent|paid)\\b/i.test(sms)
  ) {
    return skipResult("Statement due reminder skipped");
  }

  if (/\\b(payment of .* received|payment of .* has been received|received payment against your|payment received on your|thank you for paying|thank you for .* payment|repayment.*received|bill.*paid successfully|received towards your .* card|payment received for .* card)\\b/i.test(sms)) {
    return skipResult("Credit card payment confirmation skipped");
  }

  // Strip footer BEFORE extracting amount or merchant name
  var cleanSms = sms.split(FOOTER_SPLIT_REGEX)[0].trim();

  // Check BNPL / Pay Later spend (e.g. "availing pay later credit")
  var lowerClean = cleanSms.toLowerCase();
  var amtPreMatch = cleanSms.match(/(?:INR|Rs\\.?|₹)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)/i);
  var amtPre = amtPreMatch ? parseFloat(amtPreMatch[1].replace(/,/g, "")) : 0;
  if (
    amtPre > 0 &&
    (lowerClean.indexOf("availing pay later credit") !== -1 ||
      (lowerClean.indexOf("pay later") !== -1 && lowerClean.indexOf("axio") !== -1 && !/\\b(repayment|bill paid|paid towards)\\b/i.test(lowerClean)))
  ) {
    var bnplBank = "Amazon Pay Later";
    for (var bi = 0; bi < CONFIG.CREDIT_FACILITIES.length; bi++) {
      if (CONFIG.CREDIT_FACILITIES[bi].isBnpl) {
        bnplBank = CONFIG.CREDIT_FACILITIES[bi].name;
        break;
      }
    }
    return {
      skipped: false,
      date: dateStr,
      bank: bnplBank,
      type: "Debit",
      category: "Shopping",
      merchant: "Amazon pay later",
      amount: amtPre,
      mode: "Credit Line",
      rawSms: sms
    };
  }

  // Check Debit keywords BEFORE Credit keywords (with RD/acct closure override)
  var type = "Debit";
  if (/\\b(acct closure|account closure|rd closure|rd maturity|maturity proceeds)\\b/i.test(cleanSms)) {
    type = "Credit";
  } else if (/\\b(debited|spent|withdrawn|paid|sent|charged|purchase)\\b/i.test(cleanSms)) {
    type = "Debit";
  } else if (/\\b(credited|received|deposited|refund|reversal|cashback)\\b/i.test(cleanSms)) {
    type = "Credit";
  }

  // Skip incoming self-transfer credits matching SELF_MOBILE_LAST5
  if (
    type === "Credit" &&
    CONFIG.SELF_MOBILE_LAST5 &&
    cleanSms.indexOf(CONFIG.SELF_MOBILE_LAST5) !== -1 &&
    /\\b(credited|received|upi|imps)\\b/i.test(cleanSms)
  ) {
    return skipResult("Self-transfer credit alert skipped");
  }

  var amountMatch = cleanSms.match(/(?:INR|Rs\\.?|₹)\\s*([0-9,]+(?:\\.[0-9]{1,2})?)/i);
  if (!amountMatch) {
    amountMatch = cleanSms.match(/\\b([0-9,]+(?:\\.[0-9]{1,2}))\\b/);
  }
  var amount = amountMatch ? parseFloat(amountMatch[1].replace(/,/g, "")) : 0;
  if (!amount || amount <= 0) {
    return skipResult("No valid transaction amount found");
  }

  var bankMode = detectBankAndMode_(cleanSms);
  var merchant = extractMerchant_(cleanSms);
  var category = categorizeTransaction(merchant, cleanSms, type, bankMode.bank, bankMode.mode);

  return {
    skipped: false,
    date: dateStr,
    bank: bankMode.bank,
    type: type,
    category: category,
    merchant: merchant,
    amount: amount,
    mode: bankMode.mode,
    rawSms: sms
  };
}

function categorizeTransaction(merchant, cleanSms, type, bank, mode) {
  var haystack = (merchant + " " + cleanSms).toLowerCase();

  if (type === "Credit" && /\\b(acct closure|account closure|rd closure|rd maturity|fd closure|fd maturity|term deposit maturity|post office maturity|maturity proceeds)\\b/i.test(haystack)) {
    return "RD / SIP / Investments";
  }

  // User-trained custom SMS rules
  if (CONFIG.CUSTOM_SMS_RULES) {
    for (var cr = 0; cr < CONFIG.CUSTOM_SMS_RULES.length; cr++) {
      var rule = CONFIG.CUSTOM_SMS_RULES[cr];
      if (!rule.keyword) continue;
      var rParts = rule.keyword.split(",");
      for (var rp = 0; rp < rParts.length; rp++) {
        var rKw = rParts[rp].trim();
        if (rKw && new RegExp("\\\\b" + escapeRegex_(rKw) + "\\\\b", "i").test(haystack)) {
          return rule.category;
        }
      }
    }
  }

  // User-defined custom category tags mapped to Sheet-safe categories
  if (CONFIG.CUSTOM_CATEGORIES) {
    for (var cc = 0; cc < CONFIG.CUSTOM_CATEGORIES.length; cc++) {
      var tag = CONFIG.CUSTOM_CATEGORIES[cc];
      var tKw = tag.smsKeywords || tag.tagName || "";
      if (!tKw) continue;
      var tParts = tKw.split(",");
      for (var tp = 0; tp < tParts.length; tp++) {
        var tItem = tParts[tp].trim();
        if (tItem && new RegExp("\\\\b" + escapeRegex_(tItem) + "\\\\b", "i").test(haystack)) {
          return tag.sheetCategory;
        }
      }
    }
  }

  var isCardSpendMode = mode === "Credit Card" || mode === "Credit Line";
  if (
    !isCardSpendMode &&
    /\\b(credit card bill|cc bill|card payment|credit card payment|pay later bill|bnpl bill|billdesk.*card|cred club|cred\\s*pay|cred\\.club|cheq|bharat bill|bbps|fpl technologies|bobcard)\\b/i.test(haystack)
  ) {
    return "Internal Transfer";
  }

  if (type === "Credit") {
    var salaryParts = ["salary", "payroll"];
    if (CONFIG.SALARY_SMS_KEYWORD) {
      var rawSal = CONFIG.SALARY_SMS_KEYWORD.split(",");
      for (var sk = 0; sk < rawSal.length; sk++) {
        var kw = rawSal[sk].trim();
        if (kw) salaryParts.push(escapeRegex_(kw));
      }
    }
    var salaryRe = new RegExp("\\\\b(" + salaryParts.join("|") + ")\\\\b", "i");
    if (salaryRe.test(haystack)) return "Salary";
    if (/\\b(refund|cashback|reversal|reversed|reward credit)\\b/i.test(haystack)) return "Refund / Cashback";
    if (/\\b(dividend|rd|fd|fixed deposit|post office|ippb|nsc|kvp|ppf|nps|sgb|sip|mutual fund|redemption)\\b/i.test(haystack)) return "RD / SIP / Investments";
    return "Other Income";
  }

  // User deposit funding rule restricted to RD/Salary bank
  if (
    CONFIG.SALARY_BANK_NAME &&
    bank.toLowerCase() === CONFIG.SALARY_BANK_NAME.toLowerCase() &&
    /\\bdr tran for f\\b/i.test(haystack)
  ) {
    return "RD / SIP / Investments";
  }

  // User-configured Investment Vehicles with strict \\b word boundaries
  for (var v = 0; v < CONFIG.INVESTMENT_VEHICLES.length; v++) {
    var vKw = CONFIG.INVESTMENT_VEHICLES[v].smsKeyword || CONFIG.INVESTMENT_VEHICLES[v].name || "";
    if (!vKw) continue;
    var vParts = vKw.split(",");
    for (var vp = 0; vp < vParts.length; vp++) {
      var part = vParts[vp].trim();
      if (part && new RegExp("\\\\b" + escapeRegex_(part) + "\\\\b", "i").test(haystack)) {
        return "RD / SIP / Investments";
      }
    }
  }

  // Strict \\b word boundaries so "OneCard" or "card" never false-match "rd"
  if (/\\b(rd|recurring deposit|fd|fixed deposit|term deposit|post office|ippb|mis|nsc|kvp|sukanya|ssy|sip|mutual fund|zerodha|groww|kuvera|coin|ppf|nps|epf|etf|sgb|sovereign gold|sinking fund)\\b/i.test(haystack)) {
    return "RD / SIP / Investments";
  }

  for (var b = 0; b < CONFIG.RECURRING_BILLS.length; b++) {
    var bill = CONFIG.RECURRING_BILLS[b];
    if (!bill.smsKeyword) continue;
    var bParts = bill.smsKeyword.split(",");
    for (var bp = 0; bp < bParts.length; bp++) {
      var bKw = bParts[bp].trim();
      if (bKw && new RegExp("\\\\b" + escapeRegex_(bKw) + "\\\\b", "i").test(haystack)) {
        if (/\\b(sip|rd)\\b/i.test(bill.label)) {
          return "RD / SIP / Investments";
        }
        return "Fixed Liabilities";
      }
    }
  }

  if (/housingfin|pnbhousing|lichfl|finserv|\\b(rent|emi|loan|mortgage|housing\\s*finance|home\\s*loan|hfl|electricity|bescom|tneb|mseb|water bill|gas bill|broadband|wifi|fiber|airtel|jio|act fibernet|insurance|lic|premium|tuition)\\b/i.test(haystack)) {
    return "Fixed Liabilities";
  }
  if (/\\b(swiggy|zomato|zepto|blinkit|instamart|bigbasket|dmart|grocery|groceries|restaurant|cafe|coffee|starbucks|chai|bakery|food|dining|kfc|mcdonald|dominos|pizza|biryani|supermarket)\\b/i.test(haystack)) {
    return "Food & Groceries";
  }
  if (/\\b(uber|ola|rapido|namma yatri|metro|irctc|rail|flight|indigo|air india|vistara|petrol|diesel|fuel|hpcl|bpcl|iocl|shell|fastag|toll|parking|cab|auto)\\b/i.test(haystack)) {
    return "Transport & Fuel";
  }
  if (/\\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance digital|apple|ikea|decathlon|zara|h&m|uniqlo|mall|shopping|apparel|electronics)\\b/i.test(haystack)) {
    return "Shopping";
  }
  if (/\\b(netflix|spotify|prime video|hotstar|youtube|bookmyshow|pvr|inox|cinema|movie|gaming|steam|playstation|concert|club|bar|pub)\\b/i.test(haystack)) {
    return "Entertainment";
  }
  if (/\\b(pharmacy|apollo|1mg|pharmeasy|medplus|hospital|clinic|doctor|dental|lab|diagnostics|cult\\.fit|gym|health|medical)\\b/i.test(haystack)) {
    return "Health";
  }

  return "Variable Expenses";
}

function detectBankAndMode_(cleanSms) {
  var lower = cleanSms.toLowerCase();

  var allBanks = [
    { name: CONFIG.SALARY_BANK_NAME, last4: CONFIG.SALARY_BANK_LAST4, debitLast4: CONFIG.SALARY_BANK_DEBIT_LAST4, smsKeyword: "" },
    { name: CONFIG.SPENDING_BANK_NAME, last4: CONFIG.SPENDING_BANK_LAST4, debitLast4: CONFIG.SPENDING_BANK_DEBIT_LAST4, smsKeyword: "" }
  ];
  if (CONFIG.EXTRA_BANKS) {
    for (var eb = 0; eb < CONFIG.EXTRA_BANKS.length; eb++) {
      allBanks.push(CONFIG.EXTRA_BANKS[eb]);
    }
  }

  var isExplicitDebitCard = /\\b(debit\\s*card|atm\\s*wdl|atm\\s*cash|pos\\s*txn)\\b/i.test(cleanSms);
  for (var db = 0; db < allBanks.length; db++) {
    var dLast4 = allBanks[db].debitLast4;
    if (dLast4 && new RegExp("(?:xx|x|\\\\*|card\\\\s*)?\\\\b" + escapeRegex_(dLast4) + "\\\\b", "i").test(cleanSms)) {
      return { bank: allBanks[db].name, mode: "Debit Card" };
    }
  }

  var looksLikeBankAccountSms =
    /\\b(a\\/?c|acct|account\\s+no|nach|umrn|neft|imps|rtgs)\\b/i.test(cleanSms) &&
    !/\\b(credit\\s*card|card\\s*ending|bnpl|pay\\s*later)\\b/i.test(cleanSms);

  if (!isExplicitDebitCard) {
    for (var i = 0; i < CONFIG.CREDIT_FACILITIES.length; i++) {
      var fac = CONFIG.CREDIT_FACILITIES[i];
      var last4Matched = fac.last4 && new RegExp("(?:xx|x|\\\\*|ending|card\\\\s*)?\\\\b" + escapeRegex_(fac.last4) + "\\\\b", "i").test(cleanSms);
      if (looksLikeBankAccountSms && !last4Matched) {
        continue;
      }
      var kwMatched = false;
      if (fac.smsKeyword) {
        var kws = fac.smsKeyword.split(",");
        for (var k = 0; k < kws.length; k++) {
          var kw = kws[k].trim().toLowerCase();
          if (kw && lower.indexOf(kw) !== -1) {
            kwMatched = true;
            break;
          }
        }
      }
      var nameMatched = fac.name && lower.indexOf(fac.name.toLowerCase()) !== -1;

      if (kwMatched || last4Matched || nameMatched) {
        return {
          bank: fac.name,
          mode: fac.isBnpl ? "Credit Line" : "Credit Card"
        };
      }
    }
  }

  if (CONFIG.CUSTOM_SMS_RULES) {
    for (var cr = 0; cr < CONFIG.CUSTOM_SMS_RULES.length; cr++) {
      var rule = CONFIG.CUSTOM_SMS_RULES[cr];
      if (!rule.keyword) continue;
      var rParts = rule.keyword.split(",");
      for (var rp = 0; rp < rParts.length; rp++) {
        var rKw = rParts[rp].trim();
        if (rKw && new RegExp("\\\\b" + escapeRegex_(rKw) + "\\\\b", "i").test(cleanSms)) {
          return { bank: rule.bank, mode: isExplicitDebitCard ? "Debit Card" : (rule.mode || "UPI") };
        }
      }
    }
  }

  var bank = CONFIG.SPENDING_BANK_NAME || CONFIG.SALARY_BANK_NAME || "Primary Bank";
  var matchedConfiguredBank = false;
  for (var bi = 0; bi < allBanks.length; bi++) {
    var bItem = allBanks[bi];
    if (bItem.name && matchesBank_(cleanSms, bItem.name, bItem.last4, bItem.smsKeyword)) {
      bank = bItem.name;
      matchedConfiguredBank = true;
      break;
    }
  }

  if (!matchedConfiguredBank) {
    var knownBanks = [
      [/\\baxis\\s*bank\\b|-\\s*axis\\b/i, "Axis Bank"],
      [/\\bhdfc\\s*bank\\b|-\\s*hdfc\\b/i, "HDFC Bank"],
      [/\\bicici\\s*bank\\b|-\\s*icici\\b/i, "ICICI Bank"],
      [/\\bfederal\\s*bank\\b|-\\s*federal\\b/i, "Federal Bank"],
      [/\\b(?:sbi|state\\s*bank(?:\\s+of\\s+india)?)\\b/i, "SBI"],
      [/\\bkotak(?:\\s+mahindra)?\\s*bank\\b|-\\s*kotak\\b/i, "Kotak Bank"],
      [/\\bidfc\\s*first(?:\\s*bank)?\\b/i, "IDFC First Bank"],
      [/\\bindusind(?:\\s*bank)?\\b/i, "IndusInd Bank"],
      [/\\byes\\s*bank\\b/i, "Yes Bank"],
      [/\\bpunjab\\s*national\\s*bank\\b|\\bpnb\\b/i, "PNB"],
      [/\\bbank\\s*of\\s*baroda\\b|\\bbob\\b/i, "Bank of Baroda"],
      [/\\bcanara\\s*bank\\b/i, "Canara Bank"],
      [/\\bunion\\s*bank\\b/i, "Union Bank"],
      [/\\brbl\\s*bank\\b/i, "RBL Bank"],
      [/\\bau\\s*(?:small\\s*finance\\s*)?bank\\b/i, "AU Bank"],
      [/\\bhsbc\\b/i, "HSBC"],
      [/\\bstandard\\s*chartered\\b/i, "Standard Chartered"]
    ];
    for (var kb = 0; kb < knownBanks.length; kb++) {
      if (knownBanks[kb][0].test(cleanSms)) {
        bank = knownBanks[kb][1];
        break;
      }
    }
  }

  var mode = "Bank Transfer";
  if (isExplicitDebitCard) mode = "Debit Card";
  else if (/\\bupi\\b/i.test(cleanSms)) mode = "UPI";
  else if (/\\bimps\\b/i.test(cleanSms)) mode = "IMPS";
  else if (/\\bneft\\b/i.test(cleanSms)) mode = "NEFT";
  else if (/\\brtgs\\b/i.test(cleanSms)) mode = "RTGS";
  else if (/\\batm\\b/i.test(cleanSms)) mode = "ATM";
  else if (/\\bauto[- ]?debit\\b|\\bnach\\b|\\bmandate\\b/i.test(cleanSms)) mode = "Auto-Debit";

  return { bank: bank, mode: mode };
}

function matchesBank_(cleanSms, bankName, last4, smsKeyword) {
  if (last4 && new RegExp("(?:xx|x|\\\\*|a/c\\\\s*)?" + escapeRegex_(last4) + "\\\\b", "i").test(cleanSms)) {
    return true;
  }
  if (smsKeyword) {
    var kws = smsKeyword.split(",");
    var lower = cleanSms.toLowerCase();
    for (var k = 0; k < kws.length; k++) {
      var kw = kws[k].trim().toLowerCase();
      if (kw && lower.indexOf(kw) !== -1) return true;
    }
  }
  if (bankName) {
    var token = bankName.toLowerCase().split(/\\s+/)[0];
    if (token && cleanSms.toLowerCase().indexOf(token) !== -1) return true;
  }
  return false;
}

function extractMerchant_(cleanSms) {
  var tidy = function(s) {
    return String(s || "").trim().replace(/\\s+/g, " ").replace(/[.,;:]+$/, "");
  };

  var multiLineUpi = cleanSms.match(/UPI\\/P2[AM]\\/\\d+\\/([^\\/\\r\\n]+)/i);
  if (multiLineUpi && tidy(multiLineUpi[1])) {
    return tidy(multiLineUpi[1]);
  }

  var ccUpi = cleanSms.match(/\\bfor\\s+UPI-\\d+-([^.\\r\\n]+)/i);
  if (ccUpi && tidy(ccUpi[1])) {
    return tidy(ccUpi[1]);
  }

  var semiUpi = cleanSms.match(/;\\s*([^;\\r\\n]+?)\\s+credited\\b/i);
  if (semiUpi && tidy(semiUpi[1])) {
    return tidy(semiUpi[1]);
  }

  var spentAt = cleanSms.match(/\\bspent\\s+(?:at|on)\\s+([^.\\r\\n]+?)(?:\\s+on\\s+\\d|\\s+via\\s|\\s+using\\s|$)/i);
  if (spentAt && tidy(spentAt[1])) {
    return tidy(spentAt[1]);
  }

  var infoMatch = cleanSms.match(/(?:info(?:\\s*[:\\-]\\s*|\\s+|(?=[A-Z]))|vpa\\s+)([a-zA-Z0-9\\s\\.\\-_&@\\/]+?)(?=\\s+on\\s+|\\s+ref|\\s+upi|\\s+avl|\\s+bal|\\s+limit|\\s+not\\s+you|\\.|,|$)/i);
  if (infoMatch && tidy(infoMatch[1])) {
    return tidy(infoMatch[1]);
  }

  var towardsMatch = cleanSms.match(/\\btowards\\s+([A-Za-z0-9][A-Za-z0-9 &._'-]{1,42}?)(?=\\s+(?:for|on|via|with|ref|upi|umrn|dated)\\b|[.,;\\r\\n]|$)/i);
  if (towardsMatch && tidy(towardsMatch[1])) {
    return tidy(towardsMatch[1]);
  }

  var atToFrom = cleanSms.match(/\\b(?:at|to|from|by)\\s+([A-Za-z0-9][A-Za-z0-9 &._'-]{1,42}?)(?=\\s+(?:on|via|ref|upi|avl|for|dated)\\b|[.,;\\r\\n]|$)/i);
  if (atToFrom && tidy(atToFrom[1])) {
    return tidy(atToFrom[1]);
  }

  return "Bank Transaction";
}

function parseManualEntry_(payload, now) {
  var rawNote = String(payload.note || payload.merchant || "Manual Entry").trim();
  var rawAmt = String(payload.amount || "0").trim();
  var amount = Math.abs(parseFloat(rawAmt.replace(/[^0-9.-]/g, "")) || 0);
  var dateStr = Utilities.formatDate(now, CONFIG.TIMEZONE || "Asia/Kolkata", "yyyy-MM-dd");

  var type = payload.type === "Credit" ? "Credit" : "Debit";
  var cleanNote = rawNote;

  if (/^\\+/.test(rawAmt) || /^\\+/.test(rawNote)) {
    type = "Credit";
    cleanNote = cleanNote.replace(/^\\+\\s*/, "");
  } else if (/^(credit:|cr:)\\s*/i.test(rawNote)) {
    type = "Credit";
    cleanNote = cleanNote.replace(/^(credit:|cr:)\\s*/i, "");
  } else if (/\\b(salary|refund|cashback|dividend|interest|acct closure|rd closure|rd maturity|reimbursement|received)\\b/i.test(rawNote)) {
    type = "Credit";
  }

  var bank = String(payload.bank || CONFIG.SPENDING_BANK_NAME || CONFIG.SALARY_BANK_NAME || "Primary Bank");
  var mode = String(payload.mode || "Manual");
  var lowerNote = cleanNote.toLowerCase();
  var isCardBillPayment = false;

  for (var i = 0; i < CONFIG.CREDIT_FACILITIES.length; i++) {
    var fac = CONFIG.CREDIT_FACILITIES[i];
    var matchFac =
      lowerNote.indexOf(fac.name.toLowerCase()) !== -1 ||
      (fac.last4 && lowerNote.indexOf(fac.last4) !== -1) ||
      (fac.smsKeyword && lowerNote.indexOf(fac.smsKeyword.toLowerCase()) !== -1) ||
      (payload.bank && String(payload.bank).toLowerCase() === fac.name.toLowerCase());

    if (matchFac) {
      if (/\\b(bill|payment|paid bill|cc bill|repay)\\b/i.test(lowerNote)) {
        bank = CONFIG.SPENDING_BANK_NAME || CONFIG.SALARY_BANK_NAME;
        mode = "Bank Transfer";
        isCardBillPayment = true;
      } else {
        bank = fac.name;
        mode = fac.isBnpl ? "Credit Line" : "Credit Card";
      }
      break;
    }
  }

  var category = payload.category || categorizeTransaction(cleanNote, cleanNote, type, bank, mode);
  if (
    isCardBillPayment ||
    (type === "Debit" &&
      mode !== "Credit Card" &&
      mode !== "Credit Line" &&
      /\\b(card bill|cc bill|credit card payment|pay later bill|bnpl payment)\\b/i.test(lowerNote))
  ) {
    category = "Internal Transfer";
  }

  if (category === "Salary" && type === "Credit") {
    bank = CONFIG.SALARY_BANK_NAME || bank;
    mode = "Bank Transfer";
  }

  return {
    date: dateStr,
    bank: bank,
    type: type,
    category: category,
    merchant: cleanNote || "Quick Entry",
    amount: amount,
    mode: mode,
    rawNote: rawNote
  };
}

function appendTransactionRow_(sheet, rowValues) {
  var nextRow = getLastDataRowInLog_(sheet) + 1;
  if (nextRow < 2) nextRow = 2;
  sheet.getRange(nextRow, 1, 1, 8).setValues([rowValues]);
  return nextRow;
}

function getLastDataRowInLog_(sheet) {
  var vals = sheet.getRange("A1:A500").getValues();
  for (var i = vals.length - 1; i >= 0; i--) {
    if (String(vals[i][0] || "").trim() !== "") {
      return i + 1;
    }
  }
  return 1;
}

function formatMonthTabName_(date) {
  return Utilities.formatDate(date, CONFIG.TIMEZONE || "Asia/Kolkata", "MMM yyyy");
}

function parseTabDate_(tabName) {
  var parts = String(tabName).trim().split(/\\s+/);
  var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  var mIdx = months.indexOf(parts[0]);
  var yr = parseInt(parts[1], 10) || new Date().getFullYear();
  return new Date(yr, mIdx >= 0 ? mIdx : 0, 1);
}

function toDateOnly_(val) {
  if (val instanceof Date) {
    return new Date(val.getFullYear(), val.getMonth(), val.getDate());
  }
  var parsed = new Date(String(val || ""));
  if (isNaN(parsed.getTime())) {
    var now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

function escapeRegex_(str) {
  return String(str).replace(/[.*+?^\${}()|[\\]\\\\]/g, "\\\\$&");
}

function parseRequestPayload_(e) {
  if (e && e.postData && e.postData.contents) {
    var raw = String(e.postData.contents).trim();
    if (raw) {
      try {
        return JSON.parse(raw);
      } catch (err) {
        if (e.parameter && Object.keys(e.parameter).length > 0) {
          return e.parameter;
        }
        return { sms: raw };
      }
    }
  }
  return (e && e.parameter) || {};
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
`;
}
