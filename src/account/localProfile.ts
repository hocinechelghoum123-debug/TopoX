// Local-only registration profile.
//
// TOPOX has no account backend yet. This module deliberately stores
// only the details the user types on this device so the future cloud
// account can be prepared honestly: nothing is sent anywhere, no
// password is collected, and saving a profile unlocks nothing.

export const LOCAL_PROFILE_KEY = "topox-local-profile-v1";

export interface LocalProfile {
  name: string;
  email: string;
  phone: string;
  company: string;
  /** User asked to be ready for the future cloud account. */
  accountInterest: true;
  createdAt: string;
  updatedAt: string;
}

export interface LocalProfileInput {
  name: string;
  email: string;
  phone?: string;
  company?: string;
}

export type LocalProfileError = "name" | "email" | "phone";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_RE = /^[+\d][\d\s().-]{5,24}$/;

function clean(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

export function validateLocalProfile(input: LocalProfileInput): LocalProfileError | null {
  if (clean(input.name, 80).length < 2) return "name";
  if (!EMAIL_RE.test(clean(input.email, 160).toLowerCase())) return "email";
  const phone = clean(input.phone, 32);
  if (phone && !PHONE_RE.test(phone)) return "phone";
  return null;
}

export function normalizeLocalProfile(
  input: LocalProfileInput,
  existing?: LocalProfile | null,
  now = new Date().toISOString(),
): LocalProfile {
  return {
    name: clean(input.name, 80),
    email: clean(input.email, 160).toLowerCase(),
    phone: clean(input.phone, 32),
    company: clean(input.company, 120),
    accountInterest: true,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function parseLocalProfile(raw: string | null): LocalProfile | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<LocalProfile>;
    if (validateLocalProfile({
      name: value.name ?? "",
      email: value.email ?? "",
      phone: value.phone ?? "",
      company: value.company ?? "",
    })) return null;
    return {
      name: clean(value.name, 80),
      email: clean(value.email, 160).toLowerCase(),
      phone: clean(value.phone, 32),
      company: clean(value.company, 120),
      accountInterest: true,
      createdAt: typeof value.createdAt === "string" ? value.createdAt : "",
      updatedAt: typeof value.updatedAt === "string" ? value.updatedAt : "",
    };
  } catch {
    return null;
  }
}

function browserStorage(): KeyValueStorage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadLocalProfile(storage: KeyValueStorage | null = browserStorage()): LocalProfile | null {
  if (!storage) return null;
  try {
    return parseLocalProfile(storage.getItem(LOCAL_PROFILE_KEY));
  } catch {
    return null;
  }
}

export function saveLocalProfile(
  input: LocalProfileInput,
  storage: KeyValueStorage | null = browserStorage(),
): LocalProfile {
  const error = validateLocalProfile(input);
  if (error) throw new Error(error);
  if (!storage) throw new Error("storage-unavailable");
  const profile = normalizeLocalProfile(input, loadLocalProfile(storage));
  storage.setItem(LOCAL_PROFILE_KEY, JSON.stringify(profile));
  return profile;
}

export function deleteLocalProfile(storage: KeyValueStorage | null = browserStorage()): void {
  try {
    storage?.removeItem(LOCAL_PROFILE_KEY);
  } catch {
    // Nothing else to do: the profile only ever lived on this device.
  }
}
