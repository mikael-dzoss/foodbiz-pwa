import { describe, expect, it, vi } from "vitest";
import { DEMO_BUSINESS_ID } from "@/lib/repositories/mock/fixtures";
import {
  FEEDBACK_DRAFT_STORE_NAME,
  buildFeedbackDraftScopeKey,
  buildFeedbackMessageStorageKey,
  createFeedbackDraftStore,
  createIndexedDbAttachmentStore,
  getFeedbackDraftStore,
  type FeedbackAttachmentStore,
  type FeedbackTextStorage,
  type StoredDraftAttachment,
} from "../draft-store";

function makeMemoryTextStorage(): FeedbackTextStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
  };
}

function makeMemoryAttachmentStore(): FeedbackAttachmentStore {
  const map = new Map<string, StoredDraftAttachment[]>();
  return {
    async get(scopeKey) {
      return [...(map.get(scopeKey) ?? [])];
    },
    async set(scopeKey, attachments) {
      map.set(scopeKey, [...attachments]);
    },
    async delete(scopeKey) {
      map.delete(scopeKey);
    },
  };
}

interface FakeIdbRequest {
  result?: unknown;
  error: DOMException | null;
  onsuccess: ((ev: Event) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onupgradeneeded?: ((ev: IDBVersionChangeEvent) => void) | null;
  onblocked?: ((ev: Event) => void) | null;
}

interface FakeIdbTx {
  oncomplete: ((ev: Event) => void) | null;
  onerror: ((ev: Event) => void) | null;
  onabort: ((ev: Event) => void) | null;
  error: DOMException | null;
  objectStore: (name: string) => IDBObjectStore;
}

function makeFakeIndexedDbFactory(
  options: {
    failOpen?: boolean;
    blockOpen?: boolean;
    failRead?: boolean;
    failWrite?: boolean;
    failDelete?: boolean;
    preseedRaw?: Record<string, unknown>;
  } = {},
): IDBFactory {
  const stores = new Map<string, Map<string, unknown>>();
  let storeNames = new Set<string>();
  if (options.preseedRaw) {
    storeNames.add(FEEDBACK_DRAFT_STORE_NAME);
    const backing = new Map<string, unknown>();
    for (const [k, v] of Object.entries(options.preseedRaw)) {
      backing.set(k, v);
    }
    stores.set(FEEDBACK_DRAFT_STORE_NAME, backing);
  }

  const runAsync = (fn: () => void) => {
    queueMicrotask(fn);
  };

  const makeTx = () => {
    const tx: FakeIdbTx = {
      oncomplete: null,
      onerror: null,
      onabort: null,
      error: null,
      objectStore(name: string) {
        const backing = stores.get(name) ?? new Map<string, unknown>();
        stores.set(name, backing);
        return {
          get(key: IDBValidKey) {
            const req: FakeIdbRequest = { error: null, onsuccess: null, onerror: null };
            runAsync(() => {
              if (options.failRead) {
                req.error = new DOMException("Read failed");
                req.onerror?.(new Event("error"));
                tx.onerror?.(new Event("error"));
                return;
              }
              req.result = backing.get(String(key));
              req.onsuccess?.(new Event("success"));
              tx.oncomplete?.(new Event("complete"));
            });
            return req as unknown as IDBRequest;
          },
          put(record: { scopeKey: string }) {
            const req: FakeIdbRequest = { error: null, onsuccess: null, onerror: null };
            runAsync(() => {
              if (options.failWrite) {
                req.error = new DOMException("Quota exceeded");
                req.onerror?.(new Event("error"));
                tx.onerror?.(new Event("error"));
                return;
              }
              backing.set(record.scopeKey, record);
              req.result = record.scopeKey;
              req.onsuccess?.(new Event("success"));
              tx.oncomplete?.(new Event("complete"));
            });
            return req as unknown as IDBRequest;
          },
          delete(key: IDBValidKey) {
            const req: FakeIdbRequest = { error: null, onsuccess: null, onerror: null };
            runAsync(() => {
              if (options.failDelete) {
                req.error = new DOMException("Delete failed");
                req.onerror?.(new Event("error"));
                tx.onerror?.(new Event("error"));
                return;
              }
              backing.delete(String(key));
              req.onsuccess?.(new Event("success"));
              tx.oncomplete?.(new Event("complete"));
            });
            return req as unknown as IDBRequest;
          },
        } as unknown as IDBObjectStore;
      },
    };
    return tx as unknown as IDBTransaction;
  };

  return {
    open() {
      const req: FakeIdbRequest = {
        error: null,
        onupgradeneeded: null,
        onsuccess: null,
        onerror: null,
        onblocked: null,
      };
      const db: Partial<IDBDatabase> = {
        objectStoreNames: {
          contains: (name: string) => storeNames.has(name),
        } as DOMStringList,
        createObjectStore(name: string) {
          storeNames = new Set([...storeNames, name]);
          stores.set(name, new Map());
          return {} as IDBObjectStore;
        },
        transaction: () => makeTx(),
        close: vi.fn(),
      };
      runAsync(() => {
        if (options.failOpen) {
          req.error = new DOMException("Open failed");
          req.onerror?.(new Event("error"));
          return;
        }
        if (options.blockOpen) {
          req.onblocked?.(new Event("blocked"));
          return;
        }
        req.result = db as IDBDatabase;
        if (!storeNames.has(FEEDBACK_DRAFT_STORE_NAME)) {
          req.onupgradeneeded?.(new Event("upgradeneeded") as IDBVersionChangeEvent);
        }
        req.onsuccess?.(new Event("success"));
      });
      return req as unknown as IDBOpenDBRequest;
    },
  } as unknown as IDBFactory;
}

describe("feedback draft store (#515)", () => {
  it("namespaces keys per surface and businessId", () => {
    expect(buildFeedbackDraftScopeKey("storefront", DEMO_BUSINESS_ID)).toBe(
      `storefront:${DEMO_BUSINESS_ID}`,
    );
    expect(buildFeedbackMessageStorageKey("manager", DEMO_BUSINESS_ID)).toBe(
      `foodbiz_feedback_draft_msg:manager:${DEMO_BUSINESS_ID}`,
    );
  });

  it("persists, isolates and clears message text and Blob attachments", async () => {
    const textStorage = makeMemoryTextStorage();
    const attachmentStore = makeMemoryAttachmentStore();
    const store = createFeedbackDraftStore({ textStorage, attachmentStore });
    const otherBiz = "22222222-2222-4222-8222-222222222222";
    const blob = new Blob([new Uint8Array([1, 2, 3])], { type: "image/webp" });

    store.saveMessage("storefront", DEMO_BUSINESS_ID, "Checkout button jumped");
    store.saveMessage("manager", DEMO_BUSINESS_ID, "Orders filter misaligned");
    await store.saveAttachments("storefront", DEMO_BUSINESS_ID, [
      { id: "shot-1", name: "shot-1.webp", blob },
    ]);

    expect(await store.loadDraft("storefront", DEMO_BUSINESS_ID)).toEqual({
      message: "Checkout button jumped",
      attachments: [{ id: "shot-1", name: "shot-1.webp", blob }],
    });
    expect(await store.loadDraft("manager", DEMO_BUSINESS_ID)).toEqual({
      message: "Orders filter misaligned",
      attachments: [],
    });
    expect(await store.loadDraft("storefront", otherBiz)).toEqual({
      message: "",
      attachments: [],
    });

    // Clearing message with empty string removes key cleanly
    store.saveMessage("manager", DEMO_BUSINESS_ID, "");
    expect(store.loadMessage("manager", DEMO_BUSINESS_ID)).toBe("");

    // Clear draft clears both text and attachments for that namespace only
    await store.clearDraft("storefront", DEMO_BUSINESS_ID);
    expect(await store.loadDraft("storefront", DEMO_BUSINESS_ID)).toEqual({
      message: "",
      attachments: [],
    });
  });

  it("degrades safely when localStorage or attachment store throws", async () => {
    const brokenTextStorage: FeedbackTextStorage = {
      getItem: () => {
        throw new Error("Blocked");
      },
      setItem: () => {
        throw new Error("Quota");
      },
      removeItem: () => {
        throw new Error("Blocked");
      },
    };
    const brokenAttachmentStore: FeedbackAttachmentStore = {
      get: async () => {
        throw new Error("IDB blocked");
      },
      set: async () => {
        throw new Error("IDB quota");
      },
      delete: async () => {
        throw new Error("IDB blocked");
      },
    };
    const store = createFeedbackDraftStore({
      textStorage: brokenTextStorage,
      attachmentStore: brokenAttachmentStore,
    });

    expect(store.loadMessage("storefront", DEMO_BUSINESS_ID)).toBe("");
    expect(() => store.saveMessage("storefront", DEMO_BUSINESS_ID, "hi")).not.toThrow();
    await expect(store.loadAttachments("storefront", DEMO_BUSINESS_ID)).resolves.toEqual([]);
    await expect(
      store.saveAttachments("storefront", DEMO_BUSINESS_ID, []),
    ).resolves.toBeUndefined();
    await expect(store.clearDraft("storefront", DEMO_BUSINESS_ID)).resolves.toBeUndefined();
  });

  it("reads, writes and deletes Blobs via the native IndexedDB wrapper", async () => {
    const fakeIdb = makeFakeIndexedDbFactory();
    const idbStore = createIndexedDbAttachmentStore(fakeIdb);
    const scopeKey = buildFeedbackDraftScopeKey("storefront", DEMO_BUSINESS_ID);
    const blob = new Blob([new Uint8Array([82, 73, 70, 70])], { type: "image/webp" });

    expect(await idbStore.get(scopeKey)).toEqual([]);

    await idbStore.set(scopeKey, [{ id: "att-1", name: "screen.webp", blob }]);
    const loaded = await idbStore.get(scopeKey);
    expect(loaded).toHaveLength(1);
    expect(loaded[0]?.id).toBe("att-1");
    expect(loaded[0]?.blob).toBe(blob);

    // Setting empty list deletes the entry
    await idbStore.set(scopeKey, []);
    expect(await idbStore.get(scopeKey)).toEqual([]);
  });

  it("handles null IndexedDB, malformed records and transaction/open errors safely", async () => {
    const noIdb = createIndexedDbAttachmentStore(null);
    await expect(noIdb.get("k")).resolves.toEqual([]);
    await expect(
      noIdb.set("k", [{ id: "1", name: "a.webp", blob: new Blob() }]),
    ).resolves.toBeUndefined();
    await expect(noIdb.delete("k")).resolves.toBeUndefined();

    const failingWrite = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({ failWrite: true }),
    );
    const blob = new Blob([new Uint8Array([1])], { type: "image/webp" });
    await expect(
      failingWrite.set("k", [{ id: "1", name: "a.webp", blob }]),
    ).resolves.toBeUndefined();

    const failingRead = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({ failRead: true }),
    );
    await expect(failingRead.get("k")).resolves.toEqual([]);

    const failingDelete = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({ failDelete: true }),
    );
    await expect(failingDelete.delete("k")).resolves.toBeUndefined();

    const failingOpen = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({ failOpen: true }),
    );
    await expect(failingOpen.get("k")).resolves.toEqual([]);

    const blockedOpen = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({ blockOpen: true }),
    );
    await expect(blockedOpen.get("k")).resolves.toEqual([]);

    const corruptStore = createIndexedDbAttachmentStore(
      makeFakeIndexedDbFactory({
        preseedRaw: {
          k: {
            scopeKey: "k",
            attachments: [null, { id: "", name: "x", blob }, { id: "ok", name: "ok.webp", blob }],
          },
        },
      }),
    );
    const filtered = await corruptStore.get("k");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.id).toBe("ok");

    const nullTextStore = createFeedbackDraftStore({
      textStorage: null,
      attachmentStore: makeMemoryAttachmentStore(),
    });
    expect(nullTextStore.loadMessage("storefront", DEMO_BUSINESS_ID)).toBe("");
    nullTextStore.saveMessage("storefront", DEMO_BUSINESS_ID, "ignored");
    await expect(nullTextStore.clearDraft("storefront", DEMO_BUSINESS_ID)).resolves.toBeUndefined();

    const shared = getFeedbackDraftStore();
    expect(shared).toBe(getFeedbackDraftStore());
  });
});
