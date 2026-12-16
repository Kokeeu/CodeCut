import type { AppPrefKey, PrefsAdapter } from './backend/adapter.ts';

let adapter: PrefsAdapter | null = null;
const memoryFallback = new Map<AppPrefKey, string>();

export function configurePrefsAdapter(nextAdapter: PrefsAdapter): void {
  adapter = nextAdapter;
}

export async function readAppPref(key: AppPrefKey): Promise<string | null> {
  if (adapter) return adapter.readPref(key);
  return memoryFallback.get(key) ?? null;
}

export async function writeAppPref(key: AppPrefKey, contents: string): Promise<void> {
  memoryFallback.set(key, contents);
  if (adapter) await adapter.writePref(key, contents);
}

export interface HydratePrefOptions<T> {
  key: AppPrefKey;
  legacyStorageKey: string;
  parse: (raw: unknown) => T | null;
  fallback: T;
}

export async function hydrateOrMigrateJsonPref<T>({
  key,
  legacyStorageKey,
  parse,
  fallback,
}: HydratePrefOptions<T>): Promise<T> {
  try {
    const nativeRaw = await readAppPref(key);
    if (nativeRaw !== null) {
      const parsed = parse(JSON.parse(nativeRaw));
      if (parsed !== null) return parsed;
    }
  } catch {
    // Si el archivo aún no existe o está dañado, intentar migración o fallback.
  }

  let legacyValue: T | null = null;
  let hasLegacy = false;
  if (typeof window !== 'undefined') {
    try {
      const legacyRaw = window.localStorage.getItem(legacyStorageKey);
      if (legacyRaw !== null) {
        hasLegacy = true;
        legacyValue = parse(JSON.parse(legacyRaw));
      }
    } catch {
      // Ignorar datos previos corruptos en localStorage.
    }
  }

  if (legacyValue !== null) {
    try {
      await writeAppPref(key, JSON.stringify(legacyValue));
      const verifiedRaw = await readAppPref(key);
      if (verifiedRaw !== null && parse(JSON.parse(verifiedRaw)) !== null && typeof window !== 'undefined') {
        window.localStorage.removeItem(legacyStorageKey);
      }
    } catch (error) {
      console.warn(`[prefs] No se pudo migrar ${key} a disco:`, error);
    }
    return legacyValue;
  }

  if (hasLegacy && typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(legacyStorageKey);
    } catch {
      // ignore
    }
  }
  return fallback;
}
