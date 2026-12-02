import { describe, expect, it } from "vitest";
import {
  extractSuggestedKeyword,
  parseBankSMSPreview,
  parseManualEntryPreview,
  stripSmsFooter,
  validateKeywordAgainstSms,
} from "@/lib/smsParserPreview";
import { DEFAULT_USER_CONFIG, UserConfig } from "@/types/finance";

const TEST_CONFIG: UserConfig = {
  ...DEFAULT_USER_CONFIG,
  firstName: "Vishnu",
  salaryBankName: "Federal Bank",
  salaryBankLast4: "1122",
  spendingBankName: "HDFC Bank",
  spendingBankLast4: "4321",
  selfMobileLast5: "98765",
  rolloverDay: 25,
  salarySmsKeyword: "ACMEPAY",
  creditFacilities: [
    {
      id: "cc-1",
      enabled: true,
      name: "OneCard",
      last4: "8899",
      smsKeyword: "OneCard",
      limit: 100000,
      isBnpl: false,
    },
    {
      id: "cc-2",
      enabled: true,
      name: "Axis Credit Card",
      last4: "5544",
      smsKeyword: "Axis Bank Card",
      limit: 75000,
      isBnpl: false,
    },
    {
      id: "cc-3",
      enabled: true,
      name: "Amazon Pay Later",
      last4: "",
      smsKeyword: "Pay Later",
      limit: 25000,
      isBnpl: true,
    },
  ],
};

describe("smsParserPreview", () => {
  it("strips bank footers BEFORE extracting amount or merchant name", () => {
    const sms =
      "Rs.450.00 debited from HDFC Bank A/c XX4321 on 01-12-26 via UPI/P2M/433120987654/Swiggy. Avl Bal Rs.99,999.00. To dispute call 18002026161.";
    const clean = stripSmsFooter(sms);
    expect(clean).not.toContain("99,999");
    expect(clean).not.toContain("18002026161");

    const parsed = parseBankSMSPreview(sms, TEST_CONFIG);
    expect(parsed.skipped).toBe(false);
    expect(parsed.amount).toBe(450);
    expect(parsed.merchant).toBe("Swiggy");
    expect(parsed.bank).toBe("HDFC Bank");
    expect(parsed.type).toBe("Debit");
    expect(parsed.category).toBe("Food & Groceries");
    expect(parsed.mode).toBe("UPI");
  });

  it("checks Debit keywords BEFORE Credit keywords in UPI SMS containing 'credited'", () => {
    const sms =
      "Rs.750.00 debited from A/c XX4321 on 01-12-26; Uber India credited. Avl Bal Rs.12,000.00";
    const parsed = parseBankSMSPreview(sms, TEST_CONFIG);
    expect(parsed.skipped).toBe(false);
    expect(parsed.type).toBe("Debit");
    expect(parsed.merchant).toBe("Uber India");
    expect(parsed.category).toBe("Transport & Fuel");
  });

  it("uses strict \\b word boundaries so 'OneCard' or 'card' never false-match 'rd'", () => {
    const sms =
      "INR 1,299.00 spent on OneCard XX8899 at Decathlon on 01-12-26. Avl Lmt INR 98,701. Not you? SMS BLOCK";
    const parsed = parseBankSMSPreview(sms, TEST_CONFIG);
    expect(parsed.skipped).toBe(false);
    expect(parsed.bank).toBe("OneCard");
    expect(parsed.mode).toBe("Credit Card");
    expect(parsed.category).toBe("Shopping");
    expect(parsed.category).not.toBe("RD / SIP / Investments");
  });

  it("handles RD / account closure as Credit under RD / SIP / Investments", () => {
    const sms =
      "Federal Bank A/c XX1122 credited with INR 62,500.00 on 01-12-26 Info: RD Closure Maturity Proceeds.";
    const parsed = parseBankSMSPreview(sms, TEST_CONFIG);
    expect(parsed.skipped).toBe(false);
    expect(parsed.type).toBe("Credit");
    expect(parsed.category).toBe("RD / SIP / Investments");
  });

  it("restricts 'dr tran for f' deposit funding rule to Salary / RD bank", () => {
    const salaryBankSms =
      "Federal Bank A/c XX1122 debited Rs.10000.00 on 01-12-26 Info: Dr Tran for F 1234.";
    const otherBankSms =
      "HDFC Bank A/c XX4321 debited Rs.10000.00 on 01-12-26 Info: Dr Tran for F 1234.";

    expect(parseBankSMSPreview(salaryBankSms, TEST_CONFIG).category).toBe(
      "RD / SIP / Investments"
    );
    expect(parseBankSMSPreview(otherBankSms, TEST_CONFIG).category).toBe(
      "Variable Expenses"
    );
  });

  it("skips OTPs, declined alerts, statement due reminders, CC payment confirmations, and self-mobile credits", () => {
    expect(
      parseBankSMSPreview("Your OTP for Rs.5000 txn is 482910.", TEST_CONFIG).skipped
    ).toBe(true);
    expect(
      parseBankSMSPreview("Txn of Rs.2000 on OneCard declined due to limit.", TEST_CONFIG).skipped
    ).toBe(true);
    expect(
      parseBankSMSPreview("Your HDFC Card statement total due is Rs.14,200 due date 15-12-26.", TEST_CONFIG).skipped
    ).toBe(true);
    expect(
      parseBankSMSPreview("Thank you for payment of Rs.9000 received towards your OneCard.", TEST_CONFIG).skipped
    ).toBe(true);
    expect(
      parseBankSMSPreview("Rs.5000 credited to A/c XX4321 via UPI from 98765.", TEST_CONFIG).skipped
    ).toBe(true);
  });

  it("detects Salary credit via custom salarySmsKeyword", () => {
    const sms =
      "Federal Bank A/c XX1122 credited with INR 1,15,000.00 Info: NEFT ACMEPAY NOV.";
    const parsed = parseBankSMSPreview(sms, TEST_CONFIG);
    expect(parsed.skipped).toBe(false);
    expect(parsed.type).toBe("Credit");
    expect(parsed.category).toBe("Salary");
    expect(parsed.isSalaryCredit).toBe(true);
  });

  it("parses manual entries for Credit (+/credit:), Card spends, and Card bill payments", () => {
    const refund = parseManualEntryPreview({ note: "+Cashback reward", amount: "250" }, TEST_CONFIG);
    expect(refund.type).toBe("Credit");
    expect(refund.category).toBe("Refund / Cashback");

    const cardSpend = parseManualEntryPreview(
      { note: "OneCard dinner", amount: "900", preferredType: "Card" },
      TEST_CONFIG
    );
    expect(cardSpend.bank).toBe("OneCard");
    expect(cardSpend.mode).toBe("Credit Card");

    const cardBill = parseManualEntryPreview(
      { note: "OneCard bill payment", amount: "5000" },
      TEST_CONFIG
    );
    expect(cardBill.category).toBe("Internal Transfer");
    expect(cardBill.mode).toBe("Bank Transfer");
  });

  it("detects Debit Card spends separately from Credit Cards and supports FD/Post Office deposits & custom rules", () => {
    const richConfig: UserConfig = {
      ...TEST_CONFIG,
      spendingBankDebitLast4: "5511",
      extraBanks: [
        { id: "b-3", name: "SBI", last4: "9090", debitCardLast4: "2233", smsKeyword: "State Bank" },
      ],
      customSmsRules: [
        {
          id: "r-1",
          sampleSms: "",
          keyword: "pawcare",
          bank: "HDFC Bank",
          type: "Debit",
          category: "Variable Expenses",
          mode: "UPI",
        },
      ],
      customCategories: [
        {
          id: "c-1",
          tagName: "Subscriptions",
          sheetCategory: "Entertainment",
          smsKeywords: "icloud,chatgpt",
        },
      ],
    };

    const dc = parseBankSMSPreview(
      "Rs.850.00 spent using HDFC Bank Debit Card XX5511 at Shell Petrol on 01-12-26.",
      richConfig
    );
    expect(dc.bank).toBe("HDFC Bank");
    expect(dc.mode).toBe("Debit Card");
    expect(dc.category).toBe("Transport & Fuel");

    const sbi = parseBankSMSPreview(
      "Rs.2,500.00 debited from State Bank A/c XX9090 via UPI/P2M/998877665544/Post Office NSC.",
      richConfig
    );
    expect(sbi.bank).toBe("SBI");
    expect(sbi.category).toBe("RD / SIP / Investments");

    const fdMat = parseBankSMSPreview(
      "HDFC Bank A/c XX4321 credited with INR 1,05,000.00 Info: FD Maturity Proceeds.",
      richConfig
    );
    expect(fdMat.type).toBe("Credit");
    expect(fdMat.category).toBe("RD / SIP / Investments");

    const customCat = parseBankSMSPreview(
      "Rs.199.00 debited from HDFC Bank A/c XX4321 via UPI/P2M/112233445566/iCloud Storage.",
      richConfig
    );
    expect(customCat.category).toBe("Entertainment");

    const extraCardConfig: UserConfig = {
      ...richConfig,
      extraCreditFacilities: [
        {
          id: "cc-4",
          enabled: true,
          name: "Axis Ace",
          last4: "7744",
          smsKeyword: "Axis Ace",
          limit: 120000,
          isBnpl: false,
        },
      ],
    };
    const extraCardRes = parseBankSMSPreview(
      "INR 1,450.00 spent on Axis Ace Credit Card XX7744 at Swiggy Instamart.",
      extraCardConfig
    );
    expect(extraCardRes.bank).toBe("Axis Ace");
    expect(extraCardRes.mode).toBe("Credit Card");
    expect(extraCardRes.category).toBe("Food & Groceries");
  });

  it("extracts a unique keyword from SMS and validates edited keywords against SMS text", () => {
    const sampleSms =
      "Rs.649.00 debited from HDFC Bank A/c XX4321 via UPI/P2M/998811223344/Spotify India.";
    const suggested = extractSuggestedKeyword(sampleSms, TEST_CONFIG);
    expect(suggested.toLowerCase()).toContain("spotify");

    expect(validateKeywordAgainstSms(suggested, sampleSms)).toEqual({
      valid: true,
      missingKeywords: [],
    });

    const invalidCheck = validateKeywordAgainstSms("Spotify, Netflix", sampleSms);
    expect(invalidCheck.valid).toBe(false);
    expect(invalidCheck.missingKeywords).toEqual(["Netflix"]);

    const nachSms =
      "NACH debit towards TP ACH PNBHOUSINGFIN for INR 39,367.00 with UMRN UTIB7030909261004596 has been successfully processed in A/c no. XX3329 today - Axis Bank";
    const parsedNach = parseBankSMSPreview(nachSms, TEST_CONFIG);
    expect(parsedNach.bank).toBe("Axis Bank");
    expect(parsedNach.mode).toBe("Auto-Debit");
    expect(parsedNach.category).toBe("Fixed Liabilities");
    expect(parsedNach.merchant).toBe("TP ACH PNBHOUSINGFIN");
    expect(extractSuggestedKeyword(nachSms, TEST_CONFIG)).toBe("PNBHOUSINGFIN");
  });
});
