import type { FeedbackSurface } from "@/domain/feedback";

export const FEEDBACK_DRAFT_MESSAGE_PREFIX = "foodbiz_feedback_draft_msg";
export const FEEDBACK_DRAFT_DB_NAME = "foodbiz-feedback-drafts";
export const FEEDBACK_DRAFT_STORE_NAME = "attachments";
export const FEEDBACK_DRAFT_DB_VERSION = 1;

export interface StoredDraftAttachment {
  readonly id: string;
  readonly name: string;
  readonly blob: Blob;
}

export interface FeedbackTextStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface FeedbackAttachmentStore {
  get(scopeKey: string): Promise<StoredDraftAttachment[]>;
  set(scopeKey: string, attachments: readonly StoredDraftAttachment[]): Promise<void>;
  delete(scopeKey: string): Promise<void>;
}

export interface FeedbackDraft {
  readonly message: string;
  readonly attachments: StoredDraftAttachment[];
}

export interface FeedbackDraftStore {
  loadMessage(surface: FeedbackSurface, businessId: string): string;
  saveMessage(surface: FeedbackSurface, businessId: string, message: string): void;
  loadAttachments(surface: FeedbackSurface, businessId: string): Promise<StoredDraftAttachment[]>;
  saveAttachments(
    surface: FeedbackSurface,
    businessId: string,
    attachments: readonly StoredDraftAttachment[],
  ): Promise<void>;
  loadDraft(surface: FeedbackSurface, businessId: string): Promise<FeedbackDraft>;
  clearDraft(surface: FeedbackSurface, businessId: string): Promise<void>;
}

interface StoredDraftRecord {
  readonly scopeKey: string;
  readonly attachments: StoredDraftAttachment[];
}

export function buildFeedbackDraftScopeKey(surface: FeedbackSurface, businessId: string): string {
  return `${surface}:${businessId}`;
}

export function buildFeedbackMessageStorageKey(
  surface: FeedbackSurface,
  businessId: string,
): string {
  return `${FEEDBACK_DRAFT_MESSAGE_PREFIX}:${surface}:${businessId}`;
}

function isStoredAttachment(value: unknown): value is StoredDraftAttachment {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<StoredDraftAttachment>;
  return (
    typeof candidate.id === "string" &&
    candidate.id.length > 0 &&
    typeof candidate.name === "string" &&
    candidate.blob instanceof Blob
  );
}

function openFeedbackDraftDb(idb: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = idb.open(FEEDBACK_DRAFT_DB_NAME, FEEDBACK_DRAFT_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(FEEDBACK_DRAFT_STORE_NAME)) {
        db.createObjectStore(FEEDBACK_DRAFT_STORE_NAME, { keyPath: "scopeKey" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Failed to open IndexedDB"));
    request.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
}

/**
 * Native browser IndexedDB store for feedback screenshot Blobs.
 * Fails safely in SSR or restricted browser storage contexts.
 */
export function createIndexedDbAttachmentStore(
  idbFactory?: IDBFactory | null,
): FeedbackAttachmentStore {
  const resolveIdb = (): IDBFactory | null => {
    if (idbFactory !== undefined) return idbFactory;
    return typeof window !== "undefined" && "indexedDB" in window ? window.indexedDB : null;
  };

  return {
    async get(scopeKey: string): Promise<StoredDraftAttachment[]> {
      const idb = resolveIdb();
      if (!idb) return [];
      let db: IDBDatabase | null = null;
      try {
        db = await openFeedbackDraftDb(idb);
        return await new Promise<StoredDraftAttachment[]>((resolve, reject) => {
          const tx = db!.transaction(FEEDBACK_DRAFT_STORE_NAME, "readonly");
          const store = tx.objectStore(FEEDBACK_DRAFT_STORE_NAME);
          const req = store.get(scopeKey);
          let result: StoredDraftAttachment[] = [];
          req.onsuccess = () => {
            const record = req.result as StoredDraftRecord | undefined;
            if (record && Array.isArray(record.attachments)) {
              result = record.attachments.filter(isStoredAttachment);
            }
          };
          req.onerror = () => reject(req.error ?? new Error("Failed to read draft attachments"));
          tx.oncomplete = () => resolve(result);
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB read transaction failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB read transaction aborted"));
        });
      } catch {
        return [];
      } finally {
        db?.close();
      }
    },

    async set(scopeKey: string, attachments: readonly StoredDraftAttachment[]): Promise<void> {
      if (attachments.length === 0) {
        await this.delete(scopeKey);
        return;
      }
      const idb = resolveIdb();
      if (!idb) return;
      let db: IDBDatabase | null = null;
      try {
        db = await openFeedbackDraftDb(idb);
        await new Promise<void>((resolve, reject) => {
          const tx = db!.transaction(FEEDBACK_DRAFT_STORE_NAME, "readwrite");
          const store = tx.objectStore(FEEDBACK_DRAFT_STORE_NAME);
          const record: StoredDraftRecord = {
            scopeKey,
            attachments: attachments.map((item) => ({ ...item })),
          };
          const req = store.put(record);
          req.onerror = () => reject(req.error ?? new Error("Failed to write draft attachments"));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write transaction failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write transaction aborted"));
        });
      } catch {
        // Degrade silently in private/restricted storage environments.
      } finally {
        db?.close();
      }
    },

    async delete(scopeKey: string): Promise<void> {
      const idb = resolveIdb();
      if (!idb) return;
      let db: IDBDatabase | null = null;
      try {
        db = await openFeedbackDraftDb(idb);
        await new Promise<void>((resolve, reject) => {
          const tx = db!.transaction(FEEDBACK_DRAFT_STORE_NAME, "readwrite");
          const store = tx.objectStore(FEEDBACK_DRAFT_STORE_NAME);
          const req = store.delete(scopeKey);
          req.onerror = () => reject(req.error ?? new Error("Failed to delete draft attachments"));
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB delete transaction failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB delete transaction aborted"));
        });
      } catch {
        // Degrade silently in private/restricted storage environments.
      } finally {
        db?.close();
      }
    },
  };
}

function defaultTextStorage(): FeedbackTextStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * Draft persistence store: text in localStorage and screenshot Blobs in IndexedDB,
 * both namespaced by `(surface, businessId)`.
 */
export function createFeedbackDraftStore(deps?: {
  textStorage?: FeedbackTextStorage | null;
  attachmentStore?: FeedbackAttachmentStore;
}): FeedbackDraftStore {
  const resolveTextStorage = (): FeedbackTextStorage | null =>
    deps?.textStorage !== undefined ? deps.textStorage : defaultTextStorage();
  const attachmentStore = deps?.attachmentStore ?? createIndexedDbAttachmentStore();

  return {
    loadMessage(surface, businessId) {
      const storage = resolveTextStorage();
      if (!storage) return "";
      try {
        return storage.getItem(buildFeedbackMessageStorageKey(surface, businessId)) ?? "";
      } catch {
        return "";
      }
    },

    saveMessage(surface, businessId, message) {
      const storage = resolveTextStorage();
      if (!storage) return;
      const key = buildFeedbackMessageStorageKey(surface, businessId);
      try {
        if (message === "") {
          storage.removeItem(key);
        } else {
          storage.setItem(key, message);
        }
      } catch {
        // Ignore quota or restricted storage errors.
      }
    },

    async loadAttachments(surface, businessId) {
      try {
        return await attachmentStore.get(buildFeedbackDraftScopeKey(surface, businessId));
      } catch {
        return [];
      }
    },

    async saveAttachments(surface, businessId, attachments) {
      try {
        await attachmentStore.set(buildFeedbackDraftScopeKey(surface, businessId), attachments);
      } catch {
        // Ignore quota or restricted storage errors.
      }
    },

    async loadDraft(surface, businessId) {
      const message = this.loadMessage(surface, businessId);
      const attachments = await this.loadAttachments(surface, businessId);
      return { message, attachments };
    },

    async clearDraft(surface, businessId) {
      const storage = resolveTextStorage();
      if (storage) {
        try {
          storage.removeItem(buildFeedbackMessageStorageKey(surface, businessId));
        } catch {
          // Ignore restricted storage errors.
        }
      }
      try {
        await attachmentStore.delete(buildFeedbackDraftScopeKey(surface, businessId));
      } catch {
        // Ignore restricted storage errors.
      }
    },
  };
}

let sharedDraftStore: FeedbackDraftStore | null = null;

export function getFeedbackDraftStore(): FeedbackDraftStore {
  if (!sharedDraftStore) {
    sharedDraftStore = createFeedbackDraftStore();
  }
  return sharedDraftStore;
}
