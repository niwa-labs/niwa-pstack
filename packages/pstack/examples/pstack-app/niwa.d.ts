/**
 * Ambient TypeScript declarations for the Niwa Apps client bridge (`window.niwa`).
 * Matches `@niwa-labs/niwa/web`'s auto-injected `/a/_/niwa.js` bridge.
 */

interface NiwaAppMeta {
  readonly id: string;
  readonly version: string;
  readonly title: string;
  readonly author?: string;
  readonly workflows: Readonly<Record<string, string>>;
}

interface BridgeRecord {
  readonly id: string;
  readonly seq: number;
  readonly stream: string;
  readonly type: string;
  readonly schema: number;
  readonly root: string;
  readonly cause: string | null;
  readonly at: number;
  readonly actor: { readonly kind: "host" | "client" | "handler"; readonly [key: string]: unknown };
  readonly data: unknown;
}

interface BridgeRecordQuery {
  readonly types?: readonly string[];
  readonly filter?: Readonly<Record<string, unknown>>;
  readonly stream?: string;
  readonly from?: number;
  readonly where?: (record: BridgeRecord) => boolean;
}

interface BridgeStateChange {
  readonly key: string;
  readonly value?: unknown;
  readonly version?: number;
  readonly deleted?: boolean;
}

interface BridgeFileInfo {
  readonly name: string;
  readonly size: number;
  readonly contentType: string;
  readonly updatedAt: number;
  readonly url: string;
}

interface BridgeViewer {
  readonly id: string;
  readonly owner: boolean;
  readonly actions: ReadonlySet<string>;
  can(action: string | { readonly name: string }): boolean;
}

type BridgeTheme = "light" | "dark";

declare class NiwaCallError extends Error {
  override readonly name: "NiwaCallError";
  readonly status: number;
  readonly action?: string;
  constructor(status: number, message: string, action?: string);
}

interface NiwaBridge {
  readonly app: NiwaAppMeta;
  readonly CallError: typeof NiwaCallError;
  call<T = unknown>(action: string, input?: unknown): Promise<T>;
  readonly records: {
    read(query?: BridgeRecordQuery): Promise<BridgeRecord[]>;
    on(fn: (record: BridgeRecord) => void): () => void;
    on(query: BridgeRecordQuery, fn: (record: BridgeRecord) => void): () => void;
  };
  readonly state: {
    get<T = unknown>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown, opts?: { readonly expectedVersion?: number }): Promise<{ version: number }>;
    delete(key: string, opts?: { readonly expectedVersion?: number }): Promise<void>;
    list(prefix?: string): Promise<Array<{ key: string; value: unknown; version: number }>>;
    on(fn: (change: BridgeStateChange) => void): () => void;
  };
  readonly files: {
    list(): Promise<BridgeFileInfo[]>;
    upload(fileOrBlob: Blob | ArrayBuffer | Uint8Array | string, name?: string): Promise<BridgeFileInfo>;
    url(name: string): string;
    delete(name: string): Promise<{ deleted: boolean }>;
  };
  run<T = unknown>(name: string, input?: unknown): Promise<T>;
  start(name: string, input?: unknown): Promise<{ run: string }>;
  readonly requests: {
    open(opts?: Record<string, unknown>): Promise<unknown[]>;
    answer(id: string, answer: unknown): Promise<unknown>;
  };
  viewer(): Promise<BridgeViewer>;
  readonly ui: {
    readonly theme: BridgeTheme;
    onTheme(fn: (theme: BridgeTheme) => void): () => void;
    navigate(path: string): void;
    openApp(id: string, path?: string): void;
    openSession(id: string): void;
    openRun(id: string): void;
  };
}

declare const niwa: NiwaBridge;

interface Window {
  readonly niwa: NiwaBridge;
  readonly NiwaCallError: typeof NiwaCallError;
  readonly __NIWA_APP__?: Partial<NiwaAppMeta>;
}
