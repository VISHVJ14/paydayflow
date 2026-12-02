export const CREDIT_CATEGORIES = [
  "Salary",
  "Balance Brought Forward",
  "Refund / Cashback",
  "Other Income",
  "RD / SIP / Investments",
] as const;

export const DEBIT_CATEGORIES = [
  "Fixed Liabilities",
  "RD / SIP / Investments",
  "Food & Groceries",
  "Transport & Fuel",
  "Shopping",
  "Entertainment",
  "Health",
  "Variable Expenses",
] as const;

export const ALL_CATEGORIES = [
  "Salary",
  "Balance Brought Forward",
  "Refund / Cashback",
  "Other Income",
  "Fixed Liabilities",
  "RD / SIP / Investments",
  "Food & Groceries",
  "Transport & Fuel",
  "Shopping",
  "Entertainment",
  "Health",
  "Variable Expenses",
  "Internal Transfer",
] as const;

export type TransactionCategory = (typeof ALL_CATEGORIES)[number];

export type TransactionType = "Debit" | "Credit";

export const PAYMENT_MODES = [
  "UPI",
  "IMPS",
  "NEFT",
  "Credit Card",
  "Debit Card",
  "Auto-Debit",
  "Bank Transfer",
  "Credit Line",
  "Manual",
  "Carry Forward",
] as const;

export interface CreditFacilityConfig {
  id: string;
  enabled: boolean;
  name: string;
  last4: string;
  smsKeyword: string;
  limit: number;
  isBnpl: boolean;
}

export interface RecurringBillConfig {
  id: string;
  label: string;
  amount: number;
  smsKeyword: string;
}

export type DepositVehicleType =
  | "RD"
  | "FD"
  | "Post Office"
  | "SIP"
  | "PPF / NPS"
  | "Other";

export interface InvestmentVehicleConfig {
  id: string;
  name: string;
  vehicleType?: DepositVehicleType;
  openingCorpus: number;
  smsKeyword: string;
  targetAmount: number; // 0 = ongoing (no cap)
  targetDate?: string; // optional yyyy-MM-dd
}

export interface ExtraBankConfig {
  id: string;
  name: string;
  last4: string;
  debitCardLast4?: string;
  smsKeyword?: string;
}

export interface CustomSmsRule {
  id: string;
  sampleSms: string;
  keyword: string;
  bank: string;
  type: TransactionType;
  category: TransactionCategory;
  mode: string;
}

export interface CustomCategoryTag {
  id: string;
  tagName: string;
  sheetCategory: TransactionCategory;
  smsKeywords: string;
}

export interface BucketSplitConfig {
  house: number;
  investment: number;
  travel: number;
  guiltFree: number;
  savings: number;
}

export interface UserConfig {
  firstName: string;
  timezone: string;
  currencySymbol: string;
  salaryBankName: string;
  salaryBankLast4: string;
  salaryBankDebitLast4?: string;
  spendingBankName: string;
  spendingBankLast4: string;
  spendingBankDebitLast4?: string;
  selfMobileLast5: string;
  extraBanks?: ExtraBankConfig[];
  creditFacilities: [CreditFacilityConfig, CreditFacilityConfig, CreditFacilityConfig];
  extraCreditFacilities?: CreditFacilityConfig[];
  rolloverDay: number;
  salarySmsKeyword: string;
  recurringBills: RecurringBillConfig[];
  investmentVehicles: [InvestmentVehicleConfig, InvestmentVehicleConfig, InvestmentVehicleConfig];
  extraVehicles?: InvestmentVehicleConfig[];
  customSmsRules?: CustomSmsRule[];
  customCategories?: CustomCategoryTag[];
  buckets: BucketSplitConfig;
}

export interface ProvisioningState {
  spreadsheetId: string;
  spreadsheetUrl: string;
  scriptId?: string;
  webAppUrl?: string;
  manualFallback?: boolean;
  provisionedAt: string;
}

export interface TransactionRow {
  rowIndex: number;
  date: string;
  bank: string;
  type: TransactionType;
  category: TransactionCategory;
  merchant: string;
  amount: number;
  mode: string;
  rawSms: string;
}

export interface MonthlySummaryMetrics {
  balanceBroughtForward: number;
  totalIncome: number;
  totalAvailable: number;
  fixedLiabilities: number;
  variableSpend: number;
  totalOperatingSpend: number;
  netInvestments: number;
  netCashSurplus: number;
  saveInvestRate: number;
  currentBankBalance: number;
}

export interface CreditFacilityStatus {
  name: string;
  spent: number;
  limit: number;
  utilization: number;
  available: number;
  isBnpl: boolean;
}

export interface RecurringBillStatus {
  label: string;
  amount: number;
  status: "Paid" | "Pending" | "N/A";
  isCreditDue: boolean;
}

export interface BucketStatus {
  key: keyof BucketSplitConfig;
  label: string;
  percentage: number;
  targetBank: string;
  isSavingsSide: boolean;
  allocated: number;
  spent: number;
  remaining: number;
}

export interface PaydaySummary {
  openingBalance: number;
  salary: number;
  totalAvailable: number;
  totalRecurringAndDebts: number;
  finalAllocationFund: number;
  spendingBankTotal: number;
  savingsBankTotal: number;
  spendingBankLabel?: string;
  savingsBankLabel?: string;
}

export interface MonthlySnapshot {
  tabName: string;
  summary: MonthlySummaryMetrics;
  creditFacilities: CreditFacilityStatus[];
  paydaySummary: PaydaySummary;
  bills: RecurringBillStatus[];
  buckets: BucketStatus[];
  verificationStatus: string;
  transactions: TransactionRow[];
  availableTabs: string[];
}

export interface PortfolioVehicleSummary {
  name: string;
  vehicleType?: DepositVehicleType;
  openingCorpus: number;
  monthlyAdded: number;
  totalCorpus: number;
  targetAmount: number; // 0 = ongoing
  targetDate?: string;
}

export interface PortfolioSummary {
  vehicles: PortfolioVehicleSummary[];
  totalCorpus: number;
  monthlyTotalAdded: number;
}

export type MasterPeriodMode = "Single Month" | "Overall" | "Single Year";

export interface DailyBudgetCheckEntry {
  date: string; // yyyy-MM-dd
  stayedOnBudget: boolean;
}

export const DEFAULT_USER_CONFIG: UserConfig = {
  firstName: "",
  timezone: "Asia/Kolkata",
  currencySymbol: "₹",
  salaryBankName: "Federal Bank",
  salaryBankLast4: "",
  salaryBankDebitLast4: "",
  spendingBankName: "HDFC Bank",
  spendingBankLast4: "",
  spendingBankDebitLast4: "",
  selfMobileLast5: "",
  extraBanks: [],
  creditFacilities: [
    {
      id: "cc-1",
      enabled: true,
      name: "HDFC Credit Card",
      last4: "",
      smsKeyword: "HDFC Card",
      limit: 100000,
      isBnpl: false,
    },
    {
      id: "cc-2",
      enabled: true,
      name: "Axis Credit Card",
      last4: "",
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
  extraCreditFacilities: [],
  rolloverDay: 25,
  salarySmsKeyword: "SALARY",
  recurringBills: [
    { id: "bill-1", label: "Rent", amount: 0, smsKeyword: "rent" },
    { id: "bill-2", label: "Loan EMI", amount: 0, smsKeyword: "emi" },
    { id: "bill-3", label: "Family Support", amount: 0, smsKeyword: "family" },
    { id: "bill-4", label: "Monthly SIP", amount: 0, smsKeyword: "sip" },
    { id: "bill-5", label: "Internet & Mobile", amount: 0, smsKeyword: "airtel,jio,broadband" },
    { id: "bill-6", label: "Monthly RD", amount: 0, smsKeyword: "rd" },
  ],
  investmentVehicles: [
    { id: "inv-1", name: "RD 1", vehicleType: "RD", openingCorpus: 0, smsKeyword: "RD 1", targetAmount: 200000 },
    { id: "inv-2", name: "RD 2", vehicleType: "RD", openingCorpus: 0, smsKeyword: "RD 2", targetAmount: 150000 },
    { id: "inv-3", name: "Mutual Fund SIP", vehicleType: "SIP", openingCorpus: 0, smsKeyword: "SIP", targetAmount: 500000 },
  ],
  extraVehicles: [],
  customSmsRules: [],
  customCategories: [],
  buckets: {
    house: 35,
    investment: 20,
    travel: 15,
    guiltFree: 15,
    savings: 15,
  },
};
