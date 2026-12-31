// BaridiMob / CCP manual-payment settings and requests.
//
// TOPOX has no backend/server yet, so nothing here can be truly
// server-secured or server-verified. By design:
//  - Admin payment details (notification email, CCP, RIP, holder)
//    are typed by the owner and stored ONLY in this device's
//    localStorage. They are never in source code or the repo.
//    Customers on other devices cannot see them until a server
//    exists to publish them safely.
//  - A submitted proof creates a PAYMENT_PENDING request stored on
//    this device. It never activates any subscription.
//  - Admin verification only records the owner's decision on this
//    device; entitlement activation still needs a server.
//  - Email "notifications" are honest mailto: drafts the user sends
//    from their own mail app — nothing is sent automatically.

import type { KeyValueStorage } from "../account/localProfile";
import { PRICING } from "../pricing";

export const PAYMENT_SETTINGS_KEY = "topox-payment-settings-v1";
export const PAYMENT_REQUEST_KEY = "topox-payment-request-v1";

/** Pro monthly test price shown for the BaridiMob/CCP method. */
export const BARIDIMOB_AMOUNT_DA = PRICING.proMonthlyDA;
/** Proof files are kept on-device; keep them small enough for localStorage. */
export const MAX_PROOF_BYTES = 1_500_000;

export interface PaymentSettings {
  /** Email that should receive payment notifications (future server). */
  notificationEmail: string;
  ccpAccount: string;
  /** RIP key, only when needed. */
  rip: string;
  accountHolder: string;
  updatedAt: string;
}

export interface PaymentSettingsInput {
  notificationEmail: string;
  ccpAccount: string;
  rip?: string;
  accountHolder: string;
}

export type PaymentSettingsError = "email" | "ccp" | "rip" | "holder";

export type PaymentStatus = "PAYMENT_PENDING" | "VERIFIED" | "REJECTED";

export interface PaymentRequest {
  id: string;
  method: "baridimob-ccp";
  amountDA: number;
  plan: "pro-monthly";
  status: PaymentStatus;
  customerName: string;
  customerEmail: string;
  proofName: string;
  proofType: string;
  proofSize: number;
  /** data: URL of the proof, stored on this device only. */
  proofDataUrl: string;
  createdAt: string;
  decidedAt: string;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
// CCP account / RIP: digits, optionally grouped with spaces or dashes.
const ACCOUNT_RE = /^[\d][\d\s-]{3,38}\d$/;

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

function digits(value: string): string {
  return value.replace(/\D/g, "");
}

export function validatePaymentSettings(
  input: PaymentSettingsInput,
): PaymentSettingsError | null {
  const email = clean(input.notificationEmail, 160).toLowerCase();
  if (email && !EMAIL_RE.test(email)) return "email";
  const ccp = clean(input.ccpAccount, 40);
  if (ccp && (!ACCOUNT_RE.test(ccp) || digits(ccp).length < 5)) return "ccp";
  const rip = clean(input.rip, 40);
  if (rip && (!ACCOUNT_RE.test(rip) || digits(rip).length < 10)) return "rip";
  if (clean(input.accountHolder, 120).length > 0
    && clean(input.accountHolder, 120).length < 2) return "holder";
  return null;
}

/** Configured = a customer could actually make the transfer. */
export function paymentConfigured(settings: PaymentSettings | null): boolean {
  return Boolean(settings?.ccpAccount && settings.accountHolder);
}

export function normalizePaymentSettings(
  input: PaymentSettingsInput,
  now = new Date().toISOString(),
): PaymentSettings {
  return {
    notificationEmail: clean(input.notificationEmail, 160).toLowerCase(),
    ccpAccount: clean(input.ccpAccount, 40),
    rip: clean(input.rip, 40),
    accountHolder: clean(input.accountHolder, 120),
    updatedAt: now,
  };
}

export function parsePaymentSettings(raw: string | null): PaymentSettings | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<PaymentSettings>;
    const input = {
      notificationEmail: value.notificationEmail ?? "",
      ccpAccount: value.ccpAccount ?? "",
      rip: value.rip ?? "",
      accountHolder: value.accountHolder ?? "",
    };
    if (validatePaymentSettings(input)) return null;
    return {
      ...normalizePaymentSettings(input),
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
    };
  } catch {
    return null;
  }
}

/** Masked display for admin summaries: only the last 4 digits show. */
export function maskAccount(value: string): string {
  const d = digits(value);
  if (!d) return "";
  if (d.length <= 4) return "••••";
  return `•••• ${d.slice(-4)}`;
}

function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadPaymentSettings(
  storage: KeyValueStorage | null = browserStorage(),
): PaymentSettings | null {
  if (!storage) return null;
  try {
    return parsePaymentSettings(storage.getItem(PAYMENT_SETTINGS_KEY));
  } catch {
    return null;
  }
}

export function savePaymentSettings(
  input: PaymentSettingsInput,
  storage: KeyValueStorage | null = browserStorage(),
): PaymentSettings {
  const error = validatePaymentSettings(input);
  if (error) throw new Error(error);
  if (!storage) throw new Error("storage-unavailable");
  const settings = normalizePaymentSettings(input);
  storage.setItem(PAYMENT_SETTINGS_KEY, JSON.stringify(settings));
  return settings;
}

export function deletePaymentSettings(
  storage: KeyValueStorage | null = browserStorage(),
): void {
  try {
    storage?.removeItem(PAYMENT_SETTINGS_KEY);
  } catch {
    // Settings only ever lived on this device.
  }
}

export type ProofError = "proof-missing" | "proof-type" | "proof-size" | "email";

export function validateProof(input: {
  proofName: string;
  proofType: string;
  proofSize: number;
  customerEmail?: string;
}): ProofError | null {
  if (!input.proofName || input.proofSize <= 0) return "proof-missing";
  const type = input.proofType.toLowerCase();
  if (!type.startsWith("image/") && type !== "application/pdf") return "proof-type";
  if (input.proofSize > MAX_PROOF_BYTES) return "proof-size";
  const email = clean(input.customerEmail, 160).toLowerCase();
  if (email && !EMAIL_RE.test(email)) return "email";
  return null;
}

export function createPaymentRequest(input: {
  customerName?: string;
  customerEmail?: string;
  proofName: string;
  proofType: string;
  proofSize: number;
  proofDataUrl: string;
}, now = new Date().toISOString(), id = `pay-${Date.now().toString(36)}`): PaymentRequest {
  const error = validateProof(input);
  if (error) throw new Error(error);
  return {
    id,
    method: "baridimob-ccp",
    amountDA: BARIDIMOB_AMOUNT_DA,
    plan: "pro-monthly",
    // Never activated on submission: admin verification comes first,
    // and real entitlement activation still needs a server.
    status: "PAYMENT_PENDING",
    customerName: clean(input.customerName, 80),
    customerEmail: clean(input.customerEmail, 160).toLowerCase(),
    proofName: clean(input.proofName, 160),
    proofType: clean(input.proofType, 80).toLowerCase(),
    proofSize: input.proofSize,
    proofDataUrl: input.proofDataUrl,
    createdAt: now,
    decidedAt: "",
  };
}

export function parsePaymentRequest(raw: string | null): PaymentRequest | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as Partial<PaymentRequest>;
    if (v.method !== "baridimob-ccp") return null;
    if (v.status !== "PAYMENT_PENDING" && v.status !== "VERIFIED" && v.status !== "REJECTED") {
      return null;
    }
    if (typeof v.proofDataUrl !== "string" || !v.proofDataUrl.startsWith("data:")) return null;
    if (validateProof({
      proofName: v.proofName ?? "",
      proofType: v.proofType ?? "",
      proofSize: typeof v.proofSize === "number" ? v.proofSize : 0,
      customerEmail: v.customerEmail ?? "",
    })) return null;
    return {
      id: clean(v.id, 64) || "pay-unknown",
      method: "baridimob-ccp",
      amountDA: BARIDIMOB_AMOUNT_DA,
      plan: "pro-monthly",
      status: v.status,
      customerName: clean(v.customerName, 80),
      customerEmail: clean(v.customerEmail, 160).toLowerCase(),
      proofName: clean(v.proofName, 160),
      proofType: clean(v.proofType, 80).toLowerCase(),
      proofSize: v.proofSize as number,
      proofDataUrl: v.proofDataUrl,
      createdAt: typeof v.createdAt === "string" ? v.createdAt : "",
      decidedAt: typeof v.decidedAt === "string" ? v.decidedAt : "",
    };
  } catch {
    return null;
  }
}

export function loadPaymentRequest(
  storage: KeyValueStorage | null = browserStorage(),
): PaymentRequest | null {
  if (!storage) return null;
  try {
    return parsePaymentRequest(storage.getItem(PAYMENT_REQUEST_KEY));
  } catch {
    return null;
  }
}

export function savePaymentRequest(
  request: PaymentRequest,
  storage: KeyValueStorage | null = browserStorage(),
): PaymentRequest {
  if (!storage) throw new Error("storage-unavailable");
  storage.setItem(PAYMENT_REQUEST_KEY, JSON.stringify(request));
  return request;
}

/**
 * Admin decision. Only a pending request can be decided, and the
 * decision is a local record only — it does not activate any
 * subscription entitlement (that requires the future server).
 */
export function decidePaymentRequest(
  request: PaymentRequest,
  decision: "VERIFIED" | "REJECTED",
  now = new Date().toISOString(),
): PaymentRequest {
  if (request.status !== "PAYMENT_PENDING") throw new Error("not-pending");
  return { ...request, status: decision, decidedAt: now };
}

export function deletePaymentRequest(
  storage: KeyValueStorage | null = browserStorage(),
): void {
  try {
    storage?.removeItem(PAYMENT_REQUEST_KEY);
  } catch {
    // Request only ever lived on this device.
  }
}

/**
 * Honest email drafts: without a backend nothing can be sent
 * automatically, so these build mailto: links the user opens and
 * sends from their own mail app (proof attached manually).
 */
export function proofMailto(settings: PaymentSettings, request: PaymentRequest): string {
  const subject = `TOPOX — إثبات دفع BaridiMob/CCP (${request.amountDA} دج)`;
  const body = [
    "السلام عليكم،",
    `أرسلت ${request.amountDA} دج عبر BaridiMob/CCP لاشتراك TOPOX Pro الشهري.`,
    request.customerName ? `الاسم: ${request.customerName}` : "",
    `رقم الطلب: ${request.id}`,
    "إثبات الدفع مرفق مع هذه الرسالة (أرفقه يدوياً قبل الإرسال).",
  ].filter(Boolean).join("\n");
  return `mailto:${settings.notificationEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export function confirmationMailto(request: PaymentRequest): string {
  const subject = "TOPOX — تأكيد استلام الدفع";
  const body = [
    "السلام عليكم،",
    `تم التحقق من وصول مبلغ ${request.amountDA} دج لاشتراك TOPOX Pro الشهري.`,
    `رقم الطلب: ${request.id}`,
    "سيتم تفعيل اشتراكك من الإدارة.",
  ].join("\n");
  return `mailto:${request.customerEmail}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}
