import vm from "node:vm";
import { describe, expect, it } from "vitest";
import { generateAppsScript, generateAppsScriptManifest } from "@/lib/appsScriptGenerator";
import { DEFAULT_USER_CONFIG, UserConfig } from "@/types/finance";

const TEST_CONFIG: UserConfig = {
  ...DEFAULT_USER_CONFIG,
  firstName: "Vishnu",
  salaryBankName: "Federal Bank",
  salaryBankLast4: "1122",
  spendingBankName: "HDFC Bank",
  spendingBankLast4: "4321",
  spendingBankDebitLast4: "5511",
  rolloverDay: 25,
  salarySmsKeyword: "ACMEPAY",
  customSmsRules: [
    {
      id: "r-1",
      sampleSms: "",
      keyword: "pawcare",
      bank: "HDFC Bank",
      type: "Debit",
      category: "Health",
      mode: "UPI",
    },
  ],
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
      enabled: false,
      name: "Amazon Pay Later",
      last4: "",
      smsKeyword: "Pay Later",
      limit: 25000,
      isBnpl: true,
    },
  ],
};

function createMockSpreadsheetHarness(
  initialTabs: Record<string, unknown[][]> = {},
  configOverride: UserConfig = TEST_CONFIG
) {
  const sheets = new Map<
    string,
    {
      name: string;
      hidden: boolean;
      rows: unknown[][];
      formulas: Record<string, string>;
    }
  >();

  const tabOrder: string[] = [];
  const moveCalls: { name: string; index: number }[] = [];

  const registerSheet = (name: string, rows: unknown[][] = [], hidden = false) => {
    sheets.set(name, { name, hidden, rows: rows.map((r) => [...r]), formulas: {} });
    if (!tabOrder.includes(name)) tabOrder.push(name);
  };

  registerSheet("Master Dashboard", []);
  registerSheet("_Template", [], false);
  for (const [k, v] of Object.entries(initialTabs)) {
    registerSheet(k, v);
  }

  let activeSheetName = "Master Dashboard";

  const makeSheetApi = (name: string) => {
    const s = sheets.get(name)!;
    const ensureRow = (r: number) => {
      while (s.rows.length < r) s.rows.push(["", "", "", "", "", "", "", ""]);
    };

    return {
      getName: () => s.name,
      setName: (nextName: string) => {
        const old = s.name;
        sheets.delete(old);
        s.name = nextName;
        sheets.set(nextName, s);
        const idx = tabOrder.indexOf(old);
        if (idx !== -1) tabOrder[idx] = nextName;
      },
      showSheet: () => {
        s.hidden = false;
      },
      copyTo: () => {
        const cloneName = `_Copy_${Date.now()}_${Math.random()}`;
        registerSheet(cloneName, s.rows, false);
        return makeSheetApi(cloneName);
      },
      getRange: (a1OrRow: string | number, col?: number, numRows = 1, numCols = 1) => {
        if (typeof a1OrRow === "string") {
          if (a1OrRow === "A1:A500") {
            return {
              getValues: () => s.rows.map((r) => [r[0] || ""]),
            };
          }
          if (a1OrRow === "A2:H2") {
            return {
              setValues: (vals: unknown[][]) => {
                ensureRow(2);
                s.rows[1] = [...vals[0]];
              },
            };
          }
          if (a1OrRow === "O24:O26") {
            return {
              setFormulas: (formulas: string[][]) => {
                s.formulas["O24"] = formulas[0][0];
                s.formulas["O25"] = formulas[1][0];
                s.formulas["O26"] = formulas[2][0];
              },
            };
          }
          return { setValues: () => {}, setFormulas: () => {}, getValues: () => [[]] };
        }

        const startRow = a1OrRow;
        const startCol = col || 1;
        return {
          getValues: () => {
            const out: unknown[][] = [];
            for (let r = 0; r < numRows; r++) {
              ensureRow(startRow + r);
              out.push(s.rows[startRow + r - 1].slice(startCol - 1, startCol - 1 + numCols));
            }
            return out;
          },
          getValue: () => {
            ensureRow(startRow);
            return s.rows[startRow - 1][startCol - 1];
          },
          setValues: (vals: unknown[][]) => {
            for (let r = 0; r < vals.length; r++) {
              ensureRow(startRow + r);
              for (let c = 0; c < vals[r].length; c++) {
                s.rows[startRow + r - 1][startCol - 1 + c] = vals[r][c];
              }
            }
          },
          setValue: (val: unknown) => {
            ensureRow(startRow);
            s.rows[startRow - 1][startCol - 1] = val;
          },
        };
      },
    };
  };

  const ss = {
    getName: () => "Vishnu Financial Manager",
    getSheetByName: (name: string) => (sheets.has(name) ? makeSheetApi(name) : null),
    setActiveSheet: (sheetApi: { getName: () => string }) => {
      activeSheetName = sheetApi.getName();
    },
    moveActiveSheet: (pos: number) => {
      moveCalls.push({ name: activeSheetName, index: pos });
      const curIdx = tabOrder.indexOf(activeSheetName);
      if (curIdx !== -1) {
        tabOrder.splice(curIdx, 1);
        tabOrder.splice(pos - 1, 0, activeSheetName);
      }
    },
    getActiveSheet: () => makeSheetApi(activeSheetName),
  };

  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const context = {
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        releaseLock: () => {},
      }),
    },
    ContentService: {
      MimeType: { JSON: "JSON" },
      createTextOutput: (txt: string) => ({
        setMimeType: () => txt,
      }),
    },
    Utilities: {
      formatDate: (d: Date, _tz: string, fmt: string) => {
        if (fmt === "d") return String(d.getDate());
        if (fmt === "M") return String(d.getMonth() + 1);
        if (fmt === "yyyy") return String(d.getFullYear());
        if (fmt === "MMM yyyy") return `${months[d.getMonth()]} ${d.getFullYear()}`;
        if (fmt === "yyyy-MM-dd") {
          const m = String(d.getMonth() + 1).padStart(2, "0");
          const day = String(d.getDate()).padStart(2, "0");
          return `${d.getFullYear()}-${m}-${day}`;
        }
        return d.toISOString();
      },
    },
  };

  const code = generateAppsScript(configOverride);
  vm.runInNewContext(code, context);

  return {
    ctx: context as unknown as Record<string, (...args: unknown[]) => unknown>,
    ss,
    sheets,
    tabOrder,
    moveCalls,
  };
}

describe("appsScriptGenerator", () => {
  it("generates valid V8 manifest with ANYONE_ANONYMOUS web app access", () => {
    const manifest = JSON.parse(generateAppsScriptManifest("Asia/Kolkata"));
    expect(manifest.timeZone).toBe("Asia/Kolkata");
    expect(manifest.webapp.executeAs).toBe("USER_DEPLOYING");
    expect(manifest.webapp.access).toBe("ANYONE_ANONYMOUS");
  });

  it("includes LockService waitLock(15000) and doGet health response", () => {
    const code = generateAppsScript(TEST_CONFIG);
    expect(code).toContain("LockService.getScriptLock()");
    expect(code).toContain("waitLock(15000)");

    const harness = createMockSpreadsheetHarness();
    const res = JSON.parse(harness.ctx.doGet({}) as string);
    expect(res.status).toBe("active");
    expect(res.app).toBe("PaydayFlow");
  });

  it("enforces salary-triggered month rollover at Tab 2 with Row 2 carry-forward & O24:O26 CC links", () => {
    const harness = createMockSpreadsheetHarness({
      "Nov 2026": [["Date", "Bank", "Type", "Category", "Merchant", "Amount", "Mode", "Raw SMS"]],
    });

    const nov26 = new Date(2026, 10, 26); // Nov 26 (day >= 25)

    // Non-salary spend on Nov 26 MUST stay in Nov 2026 (does not create Dec 2026)
    const spendSheet = harness.ctx.getOrCreateTargetMonthSheet(harness.ss, nov26, false) as {
      getName: () => string;
    };
    expect(spendSheet.getName()).toBe("Nov 2026");
    expect(harness.sheets.has("Dec 2026")).toBe(false);

    // Salary credit on Nov 26 creates Dec 2026 at Tab 2 with carry-forward & O24:O26 links
    const salarySheet = harness.ctx.getOrCreateTargetMonthSheet(harness.ss, nov26, true) as {
      getName: () => string;
    };
    expect(salarySheet.getName()).toBe("Dec 2026");
    expect(harness.tabOrder[0]).toBe("Master Dashboard");
    expect(harness.tabOrder[1]).toBe("Dec 2026");
    expect(harness.moveCalls[0]).toEqual({ name: "Dec 2026", index: 2 });

    const decMeta = harness.sheets.get("Dec 2026")!;
    expect(decMeta.rows[1][3]).toBe("Balance Brought Forward");
    expect(String(decMeta.rows[1][5])).toContain("SUMIFS('Nov 2026'!F2:F500");
    expect(decMeta.formulas["O24"]).toBe("='Nov 2026'!N2");
    expect(decMeta.formulas["O25"]).toBe("='Nov 2026'!N3");
    expect(decMeta.formulas["O26"]).toBe("='Nov 2026'!N4");

    // Subsequent spend on Nov 27 now routes into existing Dec 2026
    const nextSpendSheet = harness.ctx.getOrCreateTargetMonthSheet(
      harness.ss,
      new Date(2026, 10, 27),
      false
    ) as { getName: () => string };
    expect(nextSpendSheet.getName()).toBe("Dec 2026");
  });

  it("matches 48-hour Pass-Through opposite pairs while respecting protected categories & modes", () => {
    const harness = createMockSpreadsheetHarness({
      "Dec 2026": [
        ["Date", "Bank", "Type", "Category", "Merchant", "Amount", "Mode", "Raw SMS"],
        // Row 2: Protected Salary (same amount 5000 must NOT match)
        ["2026-12-01", "Federal Bank", "Credit", "Salary", "Salary Bonus", 5000, "NEFT", ""],
        // Row 3: Protected Credit Card mode (must NOT match)
        ["2026-12-01", "OneCard", "Debit", "Shopping", "Amazon", 2500, "Credit Card", ""],
        // Row 4: Unprotected Credit 1500
        ["2026-12-01", "HDFC Bank", "Credit", "Other Income", "Friend Transfer", 1500, "UPI", ""],
        // Row 5: Unprotected Debit 1500 within 48h
        ["2026-12-02", "HDFC Bank", "Debit", "Variable Expenses", "Dinner Split", 1500, "UPI", ""],
      ],
    });

    const decSheet = harness.ss.getSheetByName("Dec 2026")!;
    const matched = harness.ctx.tryAutoMatchPassThrough(decSheet, 5);
    expect(matched).toBe(true);

    const rows = harness.sheets.get("Dec 2026")!.rows;
    // Row 4 & 5 flipped to Internal Transfer + [Pass-Through]
    expect(rows[3][3]).toBe("Internal Transfer");
    expect(String(rows[3][4])).toContain("[Pass-Through]");
    expect(rows[4][3]).toBe("Internal Transfer");
    expect(String(rows[4][4])).toContain("[Pass-Through]");

    // Protected rows untouched
    expect(rows[1][3]).toBe("Salary");
    expect(rows[2][3]).toBe("Shopping");
  });

  it("deduplicates by 12-digit UPI reference in last 60 rows and enforces footer stripping + \\b bounds", () => {
    const harness = createMockSpreadsheetHarness({
      "Dec 2026": [
        ["Date", "Bank", "Type", "Category", "Merchant", "Amount", "Mode", "Raw SMS"],
        [
          "2026-12-01",
          "HDFC Bank",
          "Debit",
          "Food & Groceries",
          "Swiggy",
          450,
          "UPI",
          "Rs.450.00 debited UPI/P2M/433120987654/Swiggy. Avl Bal Rs.50000",
        ],
      ],
    });

    const decSheet = harness.ss.getSheetByName("Dec 2026")!;
    const dup = harness.ctx.isDuplicateTransaction(decSheet, {
      rawSms: "Alert: Rs 450 debited ref 433120987654",
    });
    expect(dup).toBe(true);

    const parsedCard = harness.ctx.parseBankSMS(
      "INR 1,299.00 spent on OneCard XX8899 at Decathlon. Avl Lmt INR 98,701.",
      new Date(2026, 11, 1)
    ) as { bank: string; category: string; amount: number; mode: string };
    expect(parsedCard.bank).toBe("OneCard");
    expect(parsedCard.mode).toBe("Credit Card");
    expect(parsedCard.amount).toBe(1299);
    expect(parsedCard.category).toBe("Shopping");
  });

  it("handles setup=1 month creation, Debit Card detection, FD/Post Office deposits, and raw text doPost payloads", () => {
    const manifest = JSON.parse(generateAppsScriptManifest("Asia/Kolkata"));
    expect(manifest.oauthScopes).toContain("https://www.googleapis.com/auth/spreadsheets");

    const harness = createMockSpreadsheetHarness();
    const setupRes = JSON.parse(
      harness.ctx.doGet({ parameter: { setup: "1" } }) as string
    ) as { status: string; spreadsheetAuthorized: boolean; sheetName: string; activeTab: string };
    expect(setupRes.status).toBe("active");
    expect(setupRes.spreadsheetAuthorized).toBe(true);
    expect(setupRes.sheetName).toBe("Vishnu Financial Manager");
    expect(setupRes.activeTab).toBeTruthy();

    // Raw text body from Apple Shortcuts
    const rawPostRes = JSON.parse(
      harness.ctx.doPost({
        postData: {
          contents: "Rs.850.00 spent using HDFC Bank Debit Card XX5511 at Pawcare Clinic.",
        },
      }) as string
    ) as { status: string; transaction: { mode: string; bank: string; category: string } };
    expect(rawPostRes.status).toBe("success");
    expect(rawPostRes.transaction.bank).toBe("HDFC Bank");
    expect(rawPostRes.transaction.mode).toBe("Debit Card");
    expect(rawPostRes.transaction.category).toBe("Health");

    // Post Office / Fixed Deposit detection
    const fdParsed = harness.ctx.parseBankSMS(
      "Rs.10,000.00 debited from HDFC Bank A/c XX4321 via UPI/P2M/123456789012/Post Office FD.",
      new Date(2026, 11, 2)
    ) as { category: string };
    expect(fdParsed.category).toBe("RD / SIP / Investments");

    // BNPL 'availing pay later credit' phrasing detection + 4th+ credit card (extraCreditFacilities)
    const extraHarness = createMockSpreadsheetHarness(
      {},
      {
        ...TEST_CONFIG,
        creditFacilities: [
          TEST_CONFIG.creditFacilities[0],
          TEST_CONFIG.creditFacilities[1],
          { ...TEST_CONFIG.creditFacilities[2], enabled: true },
        ],
        extraCreditFacilities: [
          {
            id: "cc-extra-1",
            enabled: true,
            name: "Axis Ace",
            last4: "7744",
            smsKeyword: "Axis Ace",
            limit: 120000,
            isBnpl: false,
          },
        ],
      }
    );

    const bnplParsed = extraHarness.ctx.parseBankSMS(
      "Thank you for availing pay later credit of Rs.1,299.00 on Amazon Pay Later on 01-12-26.",
      new Date(2026, 11, 2)
    ) as { mode: string; bank: string };
    expect(bnplParsed.mode).toBe("Credit Line");
    expect(bnplParsed.bank).toBe("Amazon Pay Later");

    const extraCardParsed = extraHarness.ctx.parseBankSMS(
      "INR 1,450.00 spent on Axis Ace Credit Card XX7744 at Swiggy Instamart.",
      new Date(2026, 11, 2)
    ) as { bank: string; mode: string; category: string };
    expect(extraCardParsed.bank).toBe("Axis Ace");
    expect(extraCardParsed.mode).toBe("Credit Card");
    expect(extraCardParsed.category).toBe("Food & Groceries");

    // Axis Bank A/c NACH debit should resolve to Axis Bank (not HDFC Bank fallback or Axis Credit Card)
    const nachParsed = extraHarness.ctx.parseBankSMS(
      "NACH debit towards TP ACH PNBHOUSINGFIN for INR 39,367.00 with UMRN UTIB7030909261004596 has been successfully processed in A/c no. XX3329 today - Axis Bank",
      new Date(2026, 11, 2)
    ) as { bank: string; mode: string; category: string; merchant: string };
    expect(nachParsed.bank).toBe("Axis Bank");
    expect(nachParsed.mode).toBe("Auto-Debit");
    expect(nachParsed.category).toBe("Fixed Liabilities");
    expect(nachParsed.merchant).toBe("TP ACH PNBHOUSINGFIN");
  });
});
