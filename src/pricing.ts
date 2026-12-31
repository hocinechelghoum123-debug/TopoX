// Canonical TOPOX test prices — the single source every surface
// (landing, subscription, settings, BaridiMob panel) must agree on.
// Simulation only: no payment is activated and no charge is made
// until Hocine approves prices/legal registration and a server
// verifies purchases. Do not add other price figures elsewhere.
export const PRICING = {
  trialDays: 7,
  proMonthlyDA: 500,
  proYearlyDA: 4000,
  businessMonthlyPerUserDA: 1500,
  businessYearlyPerUserDA: 12000,
} as const;

/** 4,000 DA/year spread over 12 months (≈333 DA/month, not a plan price). */
export const PRO_YEARLY_MONTHLY_EQUIVALENT_DA = Math.round(
  PRICING.proYearlyDA / 12,
);
/** Saving of yearly vs 12 × monthly (6,000 − 4,000 = 2,000 DA). */
export const PRO_YEARLY_SAVING_DA =
  PRICING.proMonthlyDA * 12 - PRICING.proYearlyDA;

/** Actual calculator registry size: 14 base + 19 extra specs = 33.
 *  Guarded by tests/consistency.test.ts against the registry files. */
export const CALCULATOR_COUNT = 33;
