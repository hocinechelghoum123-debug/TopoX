import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import type { KeyValueStorage } from "../src/account/localProfile";
import {
  BARIDIMOB_AMOUNT_DA,
  PAYMENT_REQUEST_KEY,
  PAYMENT_SETTINGS_KEY,
  confirmationMailto,
  createPaymentRequest,
  decidePaymentRequest,
  deletePaymentSettings,
  loadPaymentRequest,
  loadPaymentSettings,
  maskAccount,
  parsePaymentRequest,
  parsePaymentSettings,
  paymentConfigured,
  proofMailto,
  savePaymentRequest,
  savePaymentSettings,
  validatePaymentSettings,
  validateProof,
} from "../src/payment/paymentSettings";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

// Fictitious test values only — never real account data.
const SETTINGS = {
  notificationEmail: "admin@example.dz",
  ccpAccount: "0000000000 00",
  rip: "00799999000000000000",
  accountHolder: "Test Holder",
};

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

function pendingRequest() {
  return createPaymentRequest({
    customerName: "Customer",
    customerEmail: "customer@example.dz",
    proofName: "proof.png",
    proofType: "image/png",
    proofSize: 1234,
    proofDataUrl: "data:image/png;base64,iVBORw0KGgo=",
  }, "2026-12-27T18:00:00.000Z", "pay-test1");
}

describe("BaridiMob/CCP payment settings", () => {
  test("validates email, CCP, RIP and holder", () => {
    expect(validatePaymentSettings(SETTINGS)).toBeNull();
    expect(validatePaymentSettings({ ...SETTINGS, notificationEmail: "bad" })).toBe("email");
    expect(validatePaymentSettings({ ...SETTINGS, ccpAccount: "abc" })).toBe("ccp");
    expect(validatePaymentSettings({ ...SETTINGS, rip: "123" })).toBe("rip");
    expect(validatePaymentSettings({ ...SETTINGS, rip: "" })).toBeNull();
    expect(validatePaymentSettings({ ...SETTINGS, accountHolder: "X" })).toBe("holder");
  });

  test("settings live only in device storage, masked for display", () => {
    const storage = memoryStorage();
    const saved = savePaymentSettings(SETTINGS, storage);
    expect(storage.data.has(PAYMENT_SETTINGS_KEY)).toBe(true);
    expect(loadPaymentSettings(storage)?.ccpAccount).toBe(SETTINGS.ccpAccount);
    expect(paymentConfigured(saved)).toBe(true);
    expect(paymentConfigured(null)).toBe(false);
    expect(maskAccount(SETTINGS.ccpAccount)).toBe("•••• 0000");
    expect(maskAccount("123")).toBe("••••");
    deletePaymentSettings(storage);
    expect(loadPaymentSettings(storage)).toBeNull();
  });

  test("corrupt stored settings/requests are ignored", () => {
    expect(parsePaymentSettings("not json")).toBeNull();
    expect(parsePaymentSettings(JSON.stringify({ ccpAccount: "abc" }))).toBeNull();
    expect(parsePaymentRequest("not json")).toBeNull();
    expect(parsePaymentRequest(JSON.stringify({ method: "other" }))).toBeNull();
  });

  test("proof validation: image/PDF only, size capped, email checked", () => {
    expect(validateProof({ proofName: "p.png", proofType: "image/png", proofSize: 10 })).toBeNull();
    expect(validateProof({ proofName: "p.pdf", proofType: "application/pdf", proofSize: 10 })).toBeNull();
    expect(validateProof({ proofName: "", proofType: "", proofSize: 0 })).toBe("proof-missing");
    expect(validateProof({ proofName: "p.exe", proofType: "application/x-msdownload", proofSize: 10 })).toBe("proof-type");
    expect(validateProof({ proofName: "p.png", proofType: "image/png", proofSize: 2_000_000 })).toBe("proof-size");
    expect(validateProof({ proofName: "p.png", proofType: "image/png", proofSize: 10, customerEmail: "bad" })).toBe("email");
  });

  test("submission is PAYMENT_PENDING at 500 DA and activates nothing", () => {
    const request = pendingRequest();
    expect(request.status).toBe("PAYMENT_PENDING");
    expect(request.amountDA).toBe(500);
    expect(BARIDIMOB_AMOUNT_DA).toBe(500);
    const storage = memoryStorage();
    savePaymentRequest(request, storage);
    expect(storage.data.has(PAYMENT_REQUEST_KEY)).toBe(true);
    expect(loadPaymentRequest(storage)?.status).toBe("PAYMENT_PENDING");
  });

  test("only pending requests can be verified or rejected, once", () => {
    const verified = decidePaymentRequest(pendingRequest(), "VERIFIED");
    expect(verified.status).toBe("VERIFIED");
    expect(verified.decidedAt).not.toBe("");
    expect(() => decidePaymentRequest(verified, "REJECTED")).toThrow("not-pending");
    expect(decidePaymentRequest(pendingRequest(), "REJECTED").status).toBe("REJECTED");
  });

  test("email notifications are honest mailto drafts, nothing auto-sent", () => {
    const settings = savePaymentSettings(SETTINGS, memoryStorage());
    const request = pendingRequest();
    const proof = proofMailto(settings, request);
    expect(proof.startsWith("mailto:admin@example.dz?")).toBe(true);
    expect(decodeURIComponent(proof)).toContain("500");
    const confirmation = confirmationMailto(decidePaymentRequest(request, "VERIFIED"));
    expect(confirmation.startsWith("mailto:customer@example.dz?")).toBe(true);
  });

  test("UI guards: owner-only admin, no fake activation, no network", () => {
    const panel = read("src/payment/PaymentPanel.tsx");
    const screen = read("src/Subscription.tsx");
    expect(screen).toContain("{!sub.previewMode && <PaymentPanel ownerMode />}"); // hidden from visitors
    expect(panel).toContain("BaridiMob / CCP");
    expect(panel).toContain("PAYMENT_PENDING");
    expect(panel).toContain("ownerMode &&");
    expect(panel).not.toContain("fetch(");
    expect(panel).not.toContain("activateDemoPro");
    // No real account data may ever be hard-coded.
    expect(panel).not.toMatch(/\b\d{10,}\b/);
    expect(read("src/payment/paymentSettings.ts")).not.toMatch(/\b\d{10,}\b/);
  });
});
