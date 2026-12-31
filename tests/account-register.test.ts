import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  LOCAL_PROFILE_KEY,
  deleteLocalProfile,
  loadLocalProfile,
  parseLocalProfile,
  saveLocalProfile,
  validateLocalProfile,
  type KeyValueStorage,
} from "../src/account/localProfile";
import { routeFromHash, routeToHash } from "../src/shared/route";

const read = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

function memoryStorage(): KeyValueStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

describe("local registration profile", () => {
  test("validates name, email and optional phone", () => {
    expect(validateLocalProfile({ name: "A", email: "a@b.dz" })).toBe("name");
    expect(validateLocalProfile({ name: "Hocine", email: "not-an-email" })).toBe("email");
    expect(validateLocalProfile({ name: "Hocine", email: "a@b.dz", phone: "abc" })).toBe("phone");
    expect(validateLocalProfile({ name: "Hocine", email: "a@b.dz" })).toBeNull();
    expect(validateLocalProfile({ name: "Hocine", email: "a@b.dz", phone: "+213 555 00 00 00" })).toBeNull();
  });

  test("saves, reloads, updates and deletes on-device only", () => {
    const storage = memoryStorage();
    const saved = saveLocalProfile(
      { name: "  Hocine  ", email: "Hocine@Example.DZ", company: "TOPOX" },
      storage,
    );
    expect(saved.name).toBe("Hocine");
    expect(saved.email).toBe("hocine@example.dz");
    expect(saved.accountInterest).toBe(true);
    expect(storage.data.has(LOCAL_PROFILE_KEY)).toBe(true);
    expect(loadLocalProfile(storage)?.company).toBe("TOPOX");

    const updated = saveLocalProfile(
      { name: "Hocine", email: "hocine@example.dz", phone: "0555000000" },
      storage,
    );
    expect(updated.createdAt).toBe(saved.createdAt);
    expect(loadLocalProfile(storage)?.phone).toBe("0555000000");

    deleteLocalProfile(storage);
    expect(loadLocalProfile(storage)).toBeNull();
  });

  test("corrupt stored data is ignored, never trusted", () => {
    expect(parseLocalProfile("not json")).toBeNull();
    expect(parseLocalProfile(JSON.stringify({ name: "X", email: "bad" }))).toBeNull();
    expect(parseLocalProfile(null)).toBeNull();
  });

  test("registration route round-trips through the hash", () => {
    expect(routeToHash({ kind: "register" })).toBe("#/register");
    expect(routeFromHash("#/register")).toEqual({ kind: "register" });
  });

  test("card lives in Settings only, with subscription status below it", () => {
    const home = read("src/home/Home.tsx");
    const settings = read("src/settings/Settings.tsx");
    const app = read("src/App.tsx");
    const account = read("src/account/Account.tsx");
    const dxf = read("src/dxf/DxfScreen.tsx");
    // Removed from Home; never inside DWG/CAD.
    expect(home).not.toContain("فتح حساب");
    expect(home).not.toContain("UserPlus");
    expect(home).not.toContain('kind: "register"');
    expect(dxf).not.toContain("فتح حساب");
    expect(dxf).not.toContain("register");
    // Settings top: guest/user card, register navigation, honest sync.
    expect(settings).toContain('L("حساب ضيف", "Compte invité", "Guest account")');
    expect(settings).toContain('L("فتح حساب", "Créer un compte", "Create account")');
    expect(settings).toContain("احفظ مشاريعك ومزامنتها بين أجهزتك");
    expect(settings).toContain("ملف محلي على هذا الجهاز فقط");
    expect(settings).toContain("avatarInitial");
    expect(settings).toContain("onClick={onRegister}");
    expect(app).toContain('onRegister={() => go({ kind: "register" })}');
    expect(app).toContain('<AccountScreen onBack={() => go({ kind: "settings" })} />');
    // Subscription status below account: trial, price, expiry, manage.
    expect(settings.indexOf("حساب ضيف")).toBeLessThan(settings.indexOf("حالة الاشتراك"));
    expect(settings).toContain('L("حالة الاشتراك", "État de l\'abonnement", "Subscription status")');
    expect(settings).toContain("PRICING.proMonthlyDA"); // canonical 500 DA/month (src/pricing.ts)
    expect(settings).toContain("sub.trialEndsAt");
    expect(settings).toContain('L("إدارة الاشتراك", "Gérer l\'abonnement", "Manage subscription")');
    expect(settings).toContain("onClick={onSubscription}");
    // Registration still honest: no password, no network.
    expect(account).not.toContain('type="password"');
    expect(account).not.toContain("fetch(");
    expect(account).toContain("لا يوجد خادم حسابات بعد");
    expect(account).toContain("لم يُنشأ حساب سحابي بعد");
  });
});
