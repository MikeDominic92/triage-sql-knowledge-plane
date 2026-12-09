import { deleteDB, openDB, type IDBPDatabase } from "idb";
import type { ChapterId, ProfileId, Receipt } from "./types";

// Two tier versioned persistence.
// * localStorage key resolvegraph:v1:state holds small preferences.
// * IndexedDB resolvegraph-db (idb 8.0.4) holds decisions, the SHA-256 receipt
//   chain, saved SQL, promoted guides, failure triage, skills, and edited drafts.
// Both degrade to an in-memory session when storage is blocked or full.
// BroadcastChannel resolvegraph-sync keeps other tabs in step on change and reset.

export const SEED = 20261207;
export const LS_KEY = "resolvegraph:v1:state";
export const DB_NAME = "resolvegraph-db";
export const DB_VERSION = 1;
export const CHANNEL = "resolvegraph-sync";

export interface LocalState {
  v: 1;
  seed: typeof SEED;
  theme?: "light" | "dark";
  profile?: ProfileId;
  chapter?: ChapterId;
}

export const DEFAULT_LOCAL: LocalState = { v: 1, seed: SEED };

export interface DecisionRecord {
  key: string;
  profile: ProfileId;
  decision: "approve" | "reject" | "escalate";
  draft: string;
  receipt_seq: number | null;
  decided_at: string;
}
export interface SavedQuery { id: string; name: string; sql: string; saved_at: string }
export interface GuideRecord { id: string; profile: ProfileId; title: string; kind: "kb" | "skill"; source: string; receipt_seq: number; created_at: string }
export interface FailureRecord { id: string; profile: ProfileId; cls: "retrieval" | "content" | "product_truth"; promoted?: "kb" | "skill"; updated_at: string }
export interface SkillRecordStored { name: string; profile: ProfileId; text: string; saved_at: string; passed: boolean }
export interface DraftRecord { id: string; text: string; updated_at: string }
export interface ReceiptRecord extends Receipt { profile_id: ProfileId; payload_hash: string; actor: string; action_type: string; target_id: string }

export interface Stores {
  decisions: DecisionRecord;
  receipts: ReceiptRecord;
  queries: SavedQuery;
  guides: GuideRecord;
  failures: FailureRecord;
  skills: SkillRecordStored;
  drafts: DraftRecord;
}
export type StoreName = keyof Stores;
export const STORE_KEYS: Record<StoreName, string> = {
  decisions: "key", receipts: "seq_num", queries: "id", guides: "id", failures: "id", skills: "name", drafts: "id",
};
export const STORE_NAMES = Object.keys(STORE_KEYS) as StoreName[];

// ---------------------------------------------------------------------------
// Status notices (quota, blocked storage) surface in the footer.

type Listener = () => void;
const statusListeners = new Set<Listener>();
let storageNotice = "";
export function storageStatus(): string {
  return storageNotice;
}
export function onStorageStatus(fn: Listener): () => void {
  statusListeners.add(fn);
  return () => statusListeners.delete(fn);
}
function notice(msg: string) {
  if (storageNotice === msg) return;
  storageNotice = msg;
  statusListeners.forEach((f) => f());
}

// ---------------------------------------------------------------------------
// localStorage

let memoryLocal: LocalState | null = null;

function validLocal(v: unknown): v is LocalState {
  if (!v || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return o.v === 1 && o.seed === SEED;
}

export function readLocal(): LocalState {
  if (memoryLocal) return structuredClone(memoryLocal);
  try {
    const raw = localStorage.getItem(LS_KEY);
    if (!raw) return structuredClone(DEFAULT_LOCAL);
    const parsed: unknown = JSON.parse(raw);
    return validLocal(parsed) ? parsed : structuredClone(DEFAULT_LOCAL);
  } catch {
    return structuredClone(DEFAULT_LOCAL);
  }
}

export function writeLocal(patch: Partial<Omit<LocalState, "v" | "seed">>): LocalState {
  const next: LocalState = { ...readLocal(), ...patch, v: 1, seed: SEED };
  try {
    localStorage.setItem(LS_KEY, JSON.stringify(next));
    memoryLocal = null;
  } catch {
    memoryLocal = next;
    notice("Browser storage is unavailable, so changes last for this session only.");
  }
  return next;
}

function clearLocal() {
  memoryLocal = null;
  try {
    localStorage.removeItem(LS_KEY);
  } catch {
    /* storage blocked; nothing to clear */
  }
}

// ---------------------------------------------------------------------------
// IndexedDB with an in-memory fallback

type DB = IDBPDatabase<unknown>;
let dbPromise: Promise<DB | null> | null = null;
const memory: { [K in StoreName]: Map<IDBValidKey, Stores[K]> } = {
  decisions: new Map(), receipts: new Map(), queries: new Map(), guides: new Map(), failures: new Map(), skills: new Map(), drafts: new Map(),
};

function open(): Promise<DB | null> {
  dbPromise ??= (async () => {
    if (typeof indexedDB === "undefined") {
      notice("IndexedDB is unavailable, so changes last for this session only.");
      return null;
    }
    try {
      return await openDB(DB_NAME, DB_VERSION, {
        upgrade(db) {
          for (const name of STORE_NAMES) {
            if (!db.objectStoreNames.contains(name)) db.createObjectStore(name, { keyPath: STORE_KEYS[name] });
          }
        },
        blocking() {
          // Another tab is resetting or upgrading: let go so it never stalls.
          void dbPromise?.then((d) => d?.close());
          dbPromise = null;
        },
        terminated() {
          dbPromise = null;
        },
      });
    } catch {
      notice("IndexedDB could not open, so changes last for this session only.");
      return null;
    }
  })();
  return dbPromise;
}

export async function getAll<K extends StoreName>(store: K): Promise<Stores[K][]> {
  const db = await open();
  if (!db) return [...memory[store].values()];
  try {
    return (await db.getAll(store)) as Stores[K][];
  } catch {
    return [...memory[store].values()];
  }
}

export async function getOne<K extends StoreName>(store: K, key: IDBValidKey): Promise<Stores[K] | undefined> {
  const db = await open();
  if (!db) return memory[store].get(key);
  try {
    return (await db.get(store, key)) as Stores[K] | undefined;
  } catch {
    return memory[store].get(key);
  }
}

export async function put<K extends StoreName>(store: K, value: Stores[K], opts: { silent?: boolean } = {}): Promise<void> {
  const key = (value as unknown as Record<string, IDBValidKey>)[STORE_KEYS[store]]!;
  const db = await open();
  if (!db) {
    memory[store].set(key, structuredClone(value));
  } else {
    try {
      const tx = db.transaction(store, "readwrite", { durability: "strict" });
      await tx.store.put(value);
      await tx.done;
    } catch (e) {
      memory[store].set(key, structuredClone(value));
      notice(e instanceof DOMException && e.name === "QuotaExceededError" ? "Browser storage is full, so new changes last for this session only." : "A change could not be saved to IndexedDB; it lasts for this session only.");
    }
  }
  if (!opts.silent) broadcast({ type: "changed", store });
}

export async function remove(store: StoreName, key: IDBValidKey): Promise<void> {
  const db = await open();
  memory[store].delete(key);
  if (db) {
    try {
      const tx = db.transaction(store, "readwrite", { durability: "strict" });
      await tx.store.delete(key);
      await tx.done;
    } catch {
      /* already gone */
    }
  }
  broadcast({ type: "changed", store });
}

// ---------------------------------------------------------------------------
// Cross tab sync

export type SyncMessage = { type: "changed"; store: StoreName | "local" } | { type: "reset" } | { type: "import" };
const tabId = Math.random().toString(36).slice(2);
let channel: BroadcastChannel | null = null;
const syncListeners = new Set<(m: SyncMessage, remote: boolean) => void>();

function getChannel(): BroadcastChannel | null {
  if (channel || typeof BroadcastChannel === "undefined") return channel;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = (e: MessageEvent<{ from: string; msg: SyncMessage }>) => {
    if (e.data?.from === tabId) return;
    if (e.data?.msg?.type === "reset") {
      void dbPromise?.then((d) => d?.close());
      dbPromise = null;
      for (const name of STORE_NAMES) memory[name].clear();
    }
    syncListeners.forEach((f) => f(e.data.msg, true));
  };
  return channel;
}

function broadcast(msg: SyncMessage) {
  try {
    getChannel()?.postMessage({ from: tabId, msg });
  } catch {
    /* channel closed */
  }
  syncListeners.forEach((f) => f(msg, false));
}

export function onSync(fn: (m: SyncMessage, remote: boolean) => void): () => void {
  getChannel();
  syncListeners.add(fn);
  return () => syncListeners.delete(fn);
}

// ---------------------------------------------------------------------------
// Reset, export, import

export async function resetDemo(): Promise<void> {
  const db = await open();
  db?.close();
  dbPromise = null;
  try {
    await deleteDB(DB_NAME, { blocked() { /* other tabs close on the reset broadcast */ } });
  } catch {
    /* fall through: stores are cleared below if the delete could not run */
  }
  for (const name of STORE_NAMES) memory[name].clear();
  clearLocal();
  broadcast({ type: "reset" });
}

export interface ExportedState {
  format: "resolvegraph-state";
  v: 1;
  seed: typeof SEED;
  exported_at: string;
  local: LocalState;
  stores: { [K in StoreName]: Stores[K][] };
}

export async function exportState(): Promise<ExportedState> {
  const stores = {} as ExportedState["stores"];
  for (const name of STORE_NAMES) (stores as Record<string, unknown[]>)[name] = await getAll(name);
  return { format: "resolvegraph-state", v: 1, seed: SEED, exported_at: new Date().toISOString(), local: readLocal(), stores };
}

export function validateImport(data: unknown): { ok: true; state: ExportedState } | { ok: false; reason: string } {
  if (!data || typeof data !== "object") return { ok: false, reason: "File is not a JSON object." };
  const o = data as Record<string, unknown>;
  if (o.format !== "resolvegraph-state") return { ok: false, reason: "File is not a ResolveGraph state export." };
  if (o.v !== 1) return { ok: false, reason: `Unsupported state version ${String(o.v)}; this build reads version 1.` };
  if (o.seed !== SEED) return { ok: false, reason: `State was exported from seed ${String(o.seed)}; this build uses seed ${SEED}.` };
  const stores = o.stores as Record<string, unknown> | undefined;
  if (!stores || typeof stores !== "object") return { ok: false, reason: "Export has no stores section." };
  for (const name of STORE_NAMES) {
    const list = stores[name];
    if (list !== undefined && !Array.isArray(list)) return { ok: false, reason: `Store ${name} must be a list.` };
    for (const item of (list as unknown[] | undefined) ?? []) {
      if (!item || typeof item !== "object" || !(STORE_KEYS[name] in (item as object))) return { ok: false, reason: `Store ${name} has a row without ${STORE_KEYS[name]}.` };
    }
  }
  const filled = Object.fromEntries(STORE_NAMES.map((n) => [n, (stores[n] as unknown[] | undefined) ?? []])) as ExportedState["stores"];
  return { ok: true, state: { ...(o as unknown as ExportedState), stores: filled, local: validLocal(o.local) ? o.local : structuredClone(DEFAULT_LOCAL) } };
}

export async function importState(state: ExportedState): Promise<void> {
  await resetDemo();
  for (const name of STORE_NAMES) {
    for (const row of state.stores[name] as Array<Stores[typeof name]>) await put(name, row, { silent: true });
  }
  const { theme, profile, chapter } = state.local;
  writeLocal({ theme, profile, chapter });
  broadcast({ type: "import" });
}
