import { TransactionCategory, TransactionType, UserConfig } from "@/types/finance";

export interface ParsedSmsResult {
  skipped: boolean;
  skipReason?: string;
  date: string;
  bank: string;
  type: TransactionType;
  category: TransactionCategory;
  merchant: string;
  amount: number;
  mode: string;
  rawSms: string;
  cleanedSms: string;
  isSalaryCredit: boolean;
}

const FOOTER_SPLIT_REGEX =
  /to dispute|call 1800|to convert this txn|avl lmt|avl bal|available balance|reward points|not you\?|sms block/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function getTodayIso(timezone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === "year")?.value ?? "2026";
    const m = parts.find((p) => p.type === "month")?.value ?? "01";
    const d = parts.find((p) => p.type === "day")?.value ?? "01";
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export function stripSmsFooter(sms: string): string {
  return sms.split(FOOTER_SPLIT_REGEX)[0].trim();
}

export function categorizeTransaction(
  merchant: string,
  cleanSms: string,
  type: TransactionType,
  bank: string,
  mode: string,
  config: UserConfig
): TransactionCategory {
  const haystack = `${merchant} ${cleanSms}`.toLowerCase();

  // 1. Account / RD / FD / Post Office maturity or closure credits -> RD / SIP / Investments
  if (
    type === "Credit" &&
    /\b(acct closure|account closure|rd closure|rd maturity|fd closure|fd maturity|term deposit maturity|post office maturity|maturity proceeds)\b/i.test(
      haystack
    )
  ) {
    return "RD / SIP / Investments";
  }

  // 1b. User-trained custom SMS rules (highest priority after explicit closures)
  for (const rule of config.customSmsRules || []) {
    const kw = (rule.keyword || "").trim();
    if (!kw) continue;
    const parts = kw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (new RegExp(`\\b${escapeRegex(part)}\\b`, "i").test(haystack)) {
        return rule.category;
      }
    }
  }

  // 1c. User-defined custom category tags mapped to Sheet-safe categories
  for (const tag of config.customCategories || []) {
    const kws = (tag.smsKeywords || tag.tagName || "").trim();
    if (!kws) continue;
    const parts = kws
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (new RegExp(`\\b${escapeRegex(part)}\\b`, "i").test(haystack)) {
        return tag.sheetCategory;
      }
    }
  }

  // 2. Credit Card / BNPL bill payments (when paid from a bank account, not spent on the card)
  const isCardSpendMode = mode === "Credit Card" || mode === "Credit Line";
  if (
    !isCardSpendMode &&
    /\b(credit card bill|cc bill|card payment|credit card payment|pay later bill|bnpl bill|billdesk.*card|cred club|cred\s*pay|cred\.club|cheq|bharat bill|bbps|fpl technologies|bobcard)\b/i.test(
      haystack
    )
  ) {
    return "Internal Transfer";
  }

  // 3. Salary credit check (supports comma-separated salary keywords)
  if (type === "Credit") {
    const rawSalaryKws = (config.salarySmsKeyword || "SALARY")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    const salaryParts = [...rawSalaryKws.map(escapeRegex), "salary", "payroll"];
    const salaryRegex = new RegExp(`\\b(${salaryParts.join("|")})\\b`, "i");

    if (salaryRegex.test(haystack)) {
      return "Salary";
    }
    if (/\b(refund|cashback|reversal|reversed|reward credit)\b/i.test(haystack)) {
      return "Refund / Cashback";
    }
    if (/\b(dividend|rd\b|fd\b|fixed deposit|post office|ippb|nsc|kvp|ppf|nps|sgb|sip\b|mutual fund|redemption)\b/i.test(haystack)) {
      return "RD / SIP / Investments";
    }
    return "Other Income";
  }

  // 4. Deposit funding rules (e.g., "dr tran for f" restricted to RD / Salary bank)
  const salaryBankLower = (config.salaryBankName || "").trim().toLowerCase();
  const isSalaryOrRdBank = salaryBankLower && bank.toLowerCase() === salaryBankLower;
  if (isSalaryOrRdBank && /\bdr tran for f\b/i.test(haystack)) {
    return "RD / SIP / Investments";
  }

  // 5. User-configured investment vehicle keywords (primary 3 + extra FD/Post Office/SIP vehicles)
  const allVehicles = [
    ...config.investmentVehicles,
    ...(config.extraVehicles || []),
  ];
  for (const vehicle of allVehicles) {
    const kw = (vehicle.smsKeyword || vehicle.name || "").trim();
    if (!kw) continue;
    const parts = kw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      const re = new RegExp(`\\b${escapeRegex(part)}\\b`, "i");
      if (re.test(haystack)) {
        return "RD / SIP / Investments";
      }
    }
  }

  // Generic investment / FD / Post Office keywords with strict \b word boundaries so "OneCard" / "card" never match "rd"
  if (
    /\b(rd|recurring deposit|fd|fixed deposit|term deposit|post office|ippb|mis|nsc|kvp|sukanya|ssy|sip|mutual fund|zerodha|groww|kuvera|coin|ppf|nps|epf|etf|sgb|sovereign gold|sinking fund)\b/i.test(
      haystack
    )
  ) {
    return "RD / SIP / Investments";
  }

  // 6. User-configured recurring fixed bills
  for (const bill of config.recurringBills) {
    if (!bill.smsKeyword) continue;
    const parts = bill.smsKeyword
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      const re = new RegExp(`\\b${escapeRegex(part)}\\b`, "i");
      if (re.test(haystack)) {
        const lowerLabel = bill.label.toLowerCase();
        if (/\b(sip|rd)\b/.test(lowerLabel)) {
          return "RD / SIP / Investments";
        }
        return "Fixed Liabilities";
      }
    }
  }

  if (
    /housingfin|pnbhousing|lichfl|finserv|\b(rent|emi|loan|mortgage|housing\s*finance|home\s*loan|hfl|electricity|bescom|tneb|mseb|water bill|gas bill|broadband|wifi|fiber|airtel|jio|act fibernet|insurance|lic|premium|tuition)\b/i.test(
      haystack
    )
  ) {
    return "Fixed Liabilities";
  }

  if (
    /\b(swiggy|zomato|zepto|blinkit|instamart|bigbasket|dmart|grocery|groceries|restaurant|cafe|coffee|starbucks|chai|bakery|food|dining|kfc|mcdonald|dominos|pizza|biryani|supermarket)\b/i.test(
      haystack
    )
  ) {
    return "Food & Groceries";
  }

  if (
    /\b(uber|ola|rapido|namma yatri|metro|irctc|rail|flight|indigo|air india|vistara|petrol|diesel|fuel|hpcl|bpcl|iocl|shell|fastag|toll|parking|cab|auto)\b/i.test(
      haystack
    )
  ) {
    return "Transport & Fuel";
  }

  if (
    /\b(amazon|flipkart|myntra|ajio|nykaa|meesho|croma|reliance digital|apple|ikea|decathlon|zara|h&m|uniqlo|mall|shopping|apparel|electronics)\b/i.test(
      haystack
    )
  ) {
    return "Shopping";
  }

  if (
    /\b(netflix|spotify|prime video|hotstar|youtube|bookmyshow|pvr|inox|cinema|movie|gaming|steam|playstation|concert|club|bar|pub)\b/i.test(
      haystack
    )
  ) {
    return "Entertainment";
  }

  if (
    /\b(pharmacy|apollo|1mg|pharmeasy|medplus|hospital|clinic|doctor|dental|lab|diagnostics|cult\.fit|gym|health|medical)\b/i.test(
      haystack
    )
  ) {
    return "Health";
  }

  return "Variable Expenses";
}

function extractMerchant(cleanSms: string): string {
  const tidy = (s: string) => s.trim().replace(/\s+/g, " ").replace(/[.,;:]+$/, "");

  // 1. Multi-line UPI: UPI/P2[AM]/123456/MerchantName
  const multiLineUpi = cleanSms.match(/UPI\/P2[AM]\/\d+\/([^/\r\n]+)/i);
  if (multiLineUpi && tidy(multiLineUpi[1])) {
    return tidy(multiLineUpi[1]);
  }

  // 2. CC UPI: for UPI-123456-MerchantName
  const ccUpi = cleanSms.match(/\bfor\s+UPI-\d+-([^.\r\n]+)/i);
  if (ccUpi && tidy(ccUpi[1])) {
    return tidy(ccUpi[1]);
  }

  // 3. Semicolon UPI: ; MerchantName credited
  const semiUpi = cleanSms.match(/;\s*([^;\r\n]+?)\s+credited\b/i);
  if (semiUpi && tidy(semiUpi[1])) {
    return tidy(semiUpi[1]);
  }

  // 4. spent at/on <merchant>
  const spentAt = cleanSms.match(
    /\bspent\s+(?:at|on)\s+([^.\r\n]+?)(?:\s+on\s+\d|\s+via\s|\s+using\s|$)/i
  );
  if (spentAt && tidy(spentAt[1])) {
    return tidy(spentAt[1]);
  }

  // 5. Info: <merchant>
  const infoMatch = cleanSms.match(/\bInfo[:\s-]+([^.\r\n]+)/i);
  if (infoMatch && tidy(infoMatch[1])) {
    return tidy(infoMatch[1]);
  }

  // 5b. NACH / Auto-debit "towards <merchant>"
  const towardsMatch = cleanSms.match(
    /\btowards\s+([A-Za-z0-9][A-Za-z0-9 &._'-]{1,42}?)(?=\s+(?:for|on|via|with|ref|upi|umrn|dated)\b|[.,;\r\n]|$)/i
  );
  if (towardsMatch && tidy(towardsMatch[1])) {
    return tidy(towardsMatch[1]);
  }

  // 6. at <merchant> / to <merchant> / from <merchant>
  const atToFrom = cleanSms.match(
    /\b(?:at|to|from|by)\s+([A-Za-z0-9][A-Za-z0-9 &._'-]{1,42}?)(?=\s+(?:on|via|ref|upi|avl|for|dated)\b|[.,;\r\n]|$)/i
  );
  if (atToFrom && tidy(atToFrom[1])) {
    return tidy(atToFrom[1]);
  }

  return "Bank Transaction";
}

function detectBankAndMode(
  cleanSms: string,
  config: UserConfig
): { bank: string; mode: string } {
  const lower = cleanSms.toLowerCase();

  const matchLast4 = (last4?: string): boolean =>
    Boolean(
      last4 &&
        new RegExp(`(?:xx|x|\\*|a/c\\s*|card\\s*)?\\b${escapeRegex(last4)}\\b`, "i").test(cleanSms)
    );

  // 1. Check explicit Debit Card spend (by Debit Card last4 or explicit "debit card" phrase)
  const isExplicitDebitCard = /\b(debit\s*card|atm\s*wdl|atm\s*cash|pos\s*txn)\b/i.test(cleanSms);
  const allBanks: { name: string; last4?: string; debitLast4?: string; smsKeyword?: string }[] = [
    {
      name: config.salaryBankName,
      last4: config.salaryBankLast4,
      debitLast4: config.salaryBankDebitLast4,
    },
    {
      name: config.spendingBankName,
      last4: config.spendingBankLast4,
      debitLast4: config.spendingBankDebitLast4,
    },
    ...(config.extraBanks || []).map((b) => ({
      name: b.name,
      last4: b.last4,
      debitLast4: b.debitCardLast4,
      smsKeyword: b.smsKeyword,
    })),
  ];

  for (const b of allBanks) {
    if (b.name && matchLast4(b.debitLast4)) {
      return { bank: b.name, mode: "Debit Card" };
    }
  }

  // 2. Check enabled Credit Cards / BNPL (primary 3 + extra cards, unless explicitly a Debit Card or A/c NACH/transfer SMS)
  const looksLikeBankAccountSms =
    /\b(a\/?c|acct|account\s+no|nach|umrn|neft|imps|rtgs)\b/i.test(cleanSms) &&
    !/\b(credit\s*card|card\s*ending|bnpl|pay\s*later)\b/i.test(cleanSms);
  const allCreditFacilities = [
    ...config.creditFacilities,
    ...(config.extraCreditFacilities || []),
  ];
  if (!isExplicitDebitCard) {
    for (const facility of allCreditFacilities) {
      if (!facility.enabled) continue;
      const last4Match =
        facility.last4 &&
        new RegExp(`(?:xx|x|\\*|ending|card\\s*)?\\b${escapeRegex(facility.last4)}\\b`, "i").test(
          cleanSms
        );
      if (looksLikeBankAccountSms && !last4Match) {
        continue;
      }
      const kwMatch =
        facility.smsKeyword &&
        facility.smsKeyword
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean)
          .some((kw) => lower.includes(kw));
      const nameMatch = facility.name && lower.includes(facility.name.toLowerCase());

      if (kwMatch || last4Match || nameMatch) {
        return {
          bank: facility.name,
          mode: facility.isBnpl ? "Credit Line" : "Credit Card",
        };
      }
    }
  }

  // 3. Check user-trained custom SMS rules (preserving explicit Debit Card if detected)
  for (const rule of config.customSmsRules || []) {
    const kw = (rule.keyword || "").trim();
    if (!kw) continue;
    const parts = kw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    for (const part of parts) {
      if (new RegExp(`\\b${escapeRegex(part)}\\b`, "i").test(cleanSms)) {
        return {
          bank: rule.bank,
          mode: isExplicitDebitCard ? "Debit Card" : rule.mode || "UPI",
        };
      }
    }
  }

  // 3. Check Salary Bank, Spending Bank & Extra Banks (comma-separated aliases supported)
  const matchBank = (
    name: string,
    last4?: string,
    smsKeyword?: string
  ): boolean => {
    if (matchLast4(last4)) return true;
    if (smsKeyword) {
      const kws = smsKeyword
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      if (kws.some((kw) => lower.includes(kw))) return true;
    }
    if (name) {
      const token = name.toLowerCase().split(/\s+/)[0];
      if (token && lower.includes(token)) return true;
    }
    return false;
  };

  let bank = config.spendingBankName || config.salaryBankName || "Primary Bank";
  let matchedConfiguredBank = false;
  for (const b of allBanks) {
    if (b.name && matchBank(b.name, b.last4, b.smsKeyword)) {
      bank = b.name;
      matchedConfiguredBank = true;
      break;
    }
  }

  if (!matchedConfiguredBank) {
    const knownBankPatterns: [RegExp, string][] = [
      [/\baxis\s*bank\b|-\s*axis\b/i, "Axis Bank"],
      [/\bhdfc\s*bank\b|-\s*hdfc\b/i, "HDFC Bank"],
      [/\bicici\s*bank\b|-\s*icici\b/i, "ICICI Bank"],
      [/\bfederal\s*bank\b|-\s*federal\b/i, "Federal Bank"],
      [/\b(?:sbi|state\s*bank(?:\s+of\s+india)?)\b/i, "SBI"],
      [/\bkotak(?:\s+mahindra)?\s*bank\b|-\s*kotak\b/i, "Kotak Bank"],
      [/\bidfc\s*first(?:\s*bank)?\b/i, "IDFC First Bank"],
      [/\bindusind(?:\s*bank)?\b/i, "IndusInd Bank"],
      [/\byes\s*bank\b/i, "Yes Bank"],
      [/\bpunjab\s*national\s*bank\b|\bpnb\b/i, "PNB"],
      [/\bbank\s*of\s*baroda\b|\bbob\b/i, "Bank of Baroda"],
      [/\bcanara\s*bank\b/i, "Canara Bank"],
      [/\bunion\s*bank\b/i, "Union Bank"],
      [/\brbl\s*bank\b/i, "RBL Bank"],
      [/\bau\s*(?:small\s*finance\s*)?bank\b/i, "AU Bank"],
      [/\bhsbc\b/i, "HSBC"],
      [/\bstandard\s*chartered\b/i, "Standard Chartered"],
    ];
    for (const [pattern, detectedName] of knownBankPatterns) {
      if (pattern.test(cleanSms)) {
        bank = detectedName;
        break;
      }
    }
  }

  // Determine mode
  let mode = "Bank Transfer";
  if (isExplicitDebitCard) mode = "Debit Card";
  else if (/\bupi\b/i.test(cleanSms)) mode = "UPI";
  else if (/\bimps\b/i.test(cleanSms)) mode = "IMPS";
  else if (/\bneft\b/i.test(cleanSms)) mode = "NEFT";
  else if (/\bauto[- ]?debit\b|\bnach\b|\bsi\b|\bmandate\b/i.test(cleanSms)) mode = "Auto-Debit";
  else if (/\bcredit card\b/i.test(cleanSms)) mode = "Credit Card";

  return { bank, mode };
}

export function parseBankSMSPreview(rawSms: string, config: UserConfig): ParsedSmsResult {
  const sms = rawSms.trim();
  const today = getTodayIso(config.timezone);

  const buildSkip = (reason: string): ParsedSmsResult => ({
    skipped: true,
    skipReason: reason,
    date: today,
    bank: "",
    type: "Debit",
    category: "Variable Expenses",
    merchant: "",
    amount: 0,
    mode: "Manual",
    rawSms: sms,
    cleanedSms: sms,
    isSalaryCredit: false,
  });

  if (!sms) return buildSkip("Empty SMS");

  // Skip OTPs
  if (/\botp\b|one[- ]time password|verification code|\bpin\b\s+is/i.test(sms)) {
    return buildSkip("OTP / Verification message skipped");
  }

  // Skip declined/failed alerts
  if (/\b(declined|failed|unsuccessful|rejected|insufficient funds|timed out)\b/i.test(sms)) {
    return buildSkip("Declined / failed transaction alert skipped");
  }

  // Skip statement / bill due reminders (when not an actual debit/spend)
  if (
    /\b(statement|bill due|minimum amount due|total due|payment due|due date|outstanding balance)\b/i.test(
      sms
    ) &&
    !/\b(debited|spent|paid)\b/i.test(sms)
  ) {
    return buildSkip("Statement / bill due reminder skipped");
  }

  // Skip Credit Card payment-received confirmations
  if (
    /\b(payment of .* received|thank you for .* payment|received towards your .* card|payment received for .* card)\b/i.test(
      sms
    )
  ) {
    return buildSkip("Credit card payment confirmation skipped");
  }

  // Strip footer BEFORE extracting amount or merchant name
  const cleanSms = stripSmsFooter(sms);

  // Determine Debit vs Credit: check Debit keywords BEFORE Credit keywords
  // Exception: RD / Account closure proceeds are Credits
  let type: TransactionType = "Debit";
  if (/\b(acct closure|account closure|rd closure|rd maturity|maturity proceeds)\b/i.test(cleanSms)) {
    type = "Credit";
  } else if (/\b(debited|spent|withdrawn|paid|sent|charged|purchase)\b/i.test(cleanSms)) {
    type = "Debit";
  } else if (/\b(credited|received|deposited|refund|reversal|cashback)\b/i.test(cleanSms)) {
    type = "Credit";
  }

  // Skip incoming self-transfer credit alerts matching SELF_MOBILE_LAST5
  const self5 = (config.selfMobileLast5 || "").trim();
  if (
    type === "Credit" &&
    self5 &&
    new RegExp(escapeRegex(self5)).test(cleanSms) &&
    /\b(credited|received|upi|imps)\b/i.test(cleanSms)
  ) {
    return buildSkip(`Self-transfer credit matching mobile *${self5} skipped`);
  }

  // Extract amount
  const amountMatch = cleanSms.match(/(?:INR|Rs\.?|₹)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
  const fallbackAmt = !amountMatch
    ? cleanSms.match(/\b([0-9,]+(?:\.[0-9]{1,2}))\b/)
    : null;
  const rawNum = (amountMatch?.[1] || fallbackAmt?.[1] || "0").replace(/,/g, "");
  const amount = parseFloat(rawNum) || 0;

  if (amount <= 0) {
    return buildSkip("Could not detect valid transaction amount");
  }

  const { bank, mode } = detectBankAndMode(cleanSms, config);
  const merchant = extractMerchant(cleanSms);
  const category = categorizeTransaction(merchant, cleanSms, type, bank, mode, config);

  return {
    skipped: false,
    date: today,
    bank,
    type,
    category,
    merchant,
    amount,
    mode,
    rawSms: sms,
    cleanedSms: cleanSms,
    isSalaryCredit: category === "Salary" && type === "Credit",
  };
}

export interface ManualEntryInput {
  note: string;
  amount: number | string;
  preferredType?: TransactionType | "Card";
  selectedBank?: string;
}

export function parseManualEntryPreview(
  input: ManualEntryInput,
  config: UserConfig
): {
  date: string;
  bank: string;
  type: TransactionType;
  category: TransactionCategory;
  merchant: string;
  amount: number;
  mode: string;
  isSalaryCredit: boolean;
} {
  const rawNote = input.note.trim();
  const rawAmtStr = String(input.amount).trim();
  const numericAmount = Math.abs(parseFloat(rawAmtStr.replace(/[^0-9.-]/g, "")) || 0);

  let type: TransactionType = input.preferredType === "Credit" ? "Credit" : "Debit";
  let cleanNote = rawNote;

  if (/^\+/.test(rawAmtStr) || /^\+/.test(rawNote)) {
    type = "Credit";
    cleanNote = cleanNote.replace(/^\+\s*/, "");
  } else if (/^(credit:|cr:)\s*/i.test(rawNote)) {
    type = "Credit";
    cleanNote = cleanNote.replace(/^(credit:|cr:)\s*/i, "");
  } else if (
    /\b(salary|refund|cashback|dividend|interest|acct closure|rd closure|rd maturity|reimbursement|received)\b/i.test(
      rawNote
    )
  ) {
    type = "Credit";
  }

  let bank = input.selectedBank || config.spendingBankName || config.salaryBankName || "Primary Bank";
  let mode = "Manual";
  let isCardBillPayment = false;

  // Check if Card was toggled or note mentions an enabled card/BNPL
  const lowerNote = cleanNote.toLowerCase();
  const enabledFacilities = [
    ...config.creditFacilities,
    ...(config.extraCreditFacilities || []),
  ].filter((f) => f.enabled);

  if (input.preferredType === "Card" && enabledFacilities.length > 0) {
    const matched =
      enabledFacilities.find(
        (f) =>
          lowerNote.includes(f.name.toLowerCase()) ||
          (f.smsKeyword && lowerNote.includes(f.smsKeyword.toLowerCase())) ||
          (f.last4 && lowerNote.includes(f.last4))
      ) || enabledFacilities[0];
    bank = matched.name;
    mode = matched.isBnpl ? "Credit Line" : "Credit Card";
  } else {
    for (const facility of enabledFacilities) {
      if (
        lowerNote.includes(facility.name.toLowerCase()) ||
        (facility.smsKeyword &&
          facility.smsKeyword
            .split(",")
            .some((kw) => kw.trim() && lowerNote.includes(kw.trim().toLowerCase()))) ||
        (facility.last4 && lowerNote.includes(facility.last4))
      ) {
        // Check if it's a card bill payment rather than card spend
        if (/\b(bill|payment|paid bill|cc bill|repay)\b/i.test(lowerNote)) {
          bank = config.spendingBankName || config.salaryBankName;
          mode = "Bank Transfer";
          isCardBillPayment = true;
        } else {
          bank = facility.name;
          mode = facility.isBnpl ? "Credit Line" : "Credit Card";
        }
        break;
      }
    }
  }

  let category = categorizeTransaction(cleanNote, cleanNote, type, bank, mode, config);
  if (
    isCardBillPayment ||
    (type === "Debit" &&
      mode !== "Credit Card" &&
      mode !== "Credit Line" &&
      /\b(card bill|cc bill|credit card payment|pay later bill|bnpl payment)\b/i.test(lowerNote))
  ) {
    category = "Internal Transfer";
  }

  if (category === "Salary" && type === "Credit") {
    bank = config.salaryBankName || bank;
    mode = "Bank Transfer";
  }

  return {
    date: getTodayIso(config.timezone),
    bank,
    type,
    category,
    merchant: cleanNote || "Quick Entry",
    amount: numericAmount,
    mode,
    isSalaryCredit: category === "Salary" && type === "Credit",
  };
}

/**
 * Extracts the best unique keyword from an SMS so users don't have to figure it out manually.
 */
export function extractSuggestedKeyword(rawSms: string, config: UserConfig): string {
  const clean = stripSmsFooter(rawSms);
  if (!clean) return "";

  const parsed = parseBankSMSPreview(rawSms, config);
  if (
    !parsed.skipped &&
    parsed.merchant &&
    parsed.merchant !== "Bank Transaction" &&
    parsed.merchant.length >= 3
  ) {
    const cleanedMerchant = parsed.merchant.replace(/^TP\s+ACH\s+/i, "").trim();
    return cleanedMerchant.length >= 3 ? cleanedMerchant : parsed.merchant;
  }

  const infoMatch = clean.match(/\bInfo[:\s-]+([A-Za-z0-9*/._-]{3,28})/i);
  if (infoMatch?.[1]) return infoMatch[1].trim();

  const maskedCard = clean.match(/(?:XX|X|\*|ending\s+)(\d{4})\b/i);
  if (maskedCard?.[1]) return maskedCard[1];

  const words = clean
    .replace(/(?:INR|Rs\.?|₹)\s*[0-9,.]+/gi, " ")
    .split(/[\s,;:/()]+/)
    .map((w) => w.trim())
    .filter(
      (w) =>
        w.length >= 4 &&
        !/^(debited|credited|spent|paid|from|with|your|bank|card|account|acct|date|avbl|avil|this|that|towards)$/i.test(
          w
        )
    );

  return words[0] || "";
}

/**
 * Validates that every comma-separated keyword entered by the user actually appears inside the pasted SMS.
 */
export function validateKeywordAgainstSms(
  keyword: string,
  sms: string
): { valid: boolean; missingKeywords: string[] } {
  const trimmedSms = sms.trim().toLowerCase();
  const parts = keyword
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean);

  if (parts.length === 0) {
    return { valid: false, missingKeywords: [] };
  }

  const missingKeywords = parts.filter((p) => !trimmedSms.includes(p.toLowerCase()));
  return {
    valid: missingKeywords.length === 0,
    missingKeywords,
  };
}
