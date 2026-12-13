import { useEffect, useRef, useState } from "react";
export type Dict = Record<string, any>;
type Bridge = {
  call<T = Dict>(action: string, input?: unknown): Promise<T>;
  viewer(): Promise<{ owner: boolean; can(action: string): boolean }>;
  records: { on(q: { types: string[] }, receive: (r: Dict) => void): () => void };
  state: {
    get<T>(key: string): Promise<T | undefined>;
    set(key: string, value: unknown): Promise<unknown>;
  };
  ui: { navigate(path: string): void; openSession(id: string): void; openRun(id: string): void };
};
declare global {
  interface Window {
    niwa?: Bridge;
  }
}
const params = new URLSearchParams(location.search);
const mode = params.get("preview");
export const preview =
  mode && ["active", "empty", "editing", "dream-review"].includes(mode) ? mode : null;
export const host = preview ? undefined : window.niwa;
let mock: ((name: string, input: Dict) => unknown) | undefined;
export function fixtures(fn: typeof mock) {
  if (preview) mock = fn;
}
export async function call<T = Dict>(action: string, input: Dict = {}): Promise<T> {
  if (new TextEncoder().encode(JSON.stringify({ action, input })).length > 65536)
    throw Error("Превышен размер запроса Niwa.");
  if (preview) {
    if (!mock) throw Error("Нет данных для просмотра");
    return (await mock(action, input)) as T;
  }
  if (!host) throw Error("Нет подключения к Niwa. Откройте приложение в Cockpit.");
  return host.call<T>(action, input);
}
export const err = (e: any) => String(e?.details?.message || e?.message || e);
export const code = (e: any) => String(e?.details?.code || e?.code || "");
export const denied = (e: any) => [401, 403].includes(e?.status) || code(e) === "FORBIDDEN";
export const key = () => crypto.randomUUID();
export const date = (at: any) =>
  at
    ? new Date(at).toLocaleString("ru", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "";
export const time = (at: number) =>
  new Date(at).toLocaleTimeString("ru", { hour: "2-digit", minute: "2-digit" });
export const pathId = (s: string) => encodeURIComponent(s);
export async function all(action: string, params: Dict = {}, field = "items", first?: Dict) {
  const rows: Dict[] = [];
  let cursor: string | undefined;
  const seen = new Set<string>();
  do {
    const p: Dict = first ?? (await call<Dict>(action, { limit: 20, ...params, cursor }));
    first = undefined;
    if (!Array.isArray(p[field])) throw Error("Не удалось прочитать список");
    rows.push(...p[field]);
    cursor = p.nextCursor;
    if (cursor && seen.has(cursor)) throw Error("Повтор страницы");
    if (cursor) seen.add(cursor);
  } while (cursor);
  return rows;
}
const route = () =>
  location.hash.slice(1) ||
  new URLSearchParams(location.search).get("path") ||
  (location.protocol === "file:" ? "/" : location.pathname)
    .replace(/^\/(a|apps)\/[^/]+/, "")
    .replace(/\/index\.html$/, "") ||
  "/";
export function go(path: string) {
  if (host?.ui?.navigate) host.ui.navigate(path);
  else if (location.hash !== "#" + path) history.pushState(null, "", "#" + path);
  window.dispatchEvent(new CustomEvent("visibility:path", { detail: path }));
}
export function useRoute() {
  const [path, set] = useState(route);
  useEffect(() => {
    const change = (e: Event) => {
      const d = (e as CustomEvent).detail;
      set((typeof d === "string" ? d : d?.path) || route());
    };
    const names = ["visibility:path", "hashchange", "popstate", "niwa:path"];
    names.forEach((n) => addEventListener(n, change));
    return () => names.forEach((n) => removeEventListener(n, change));
  }, []);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);
  const [page, raw] = path.split("?")[0].split("/").filter(Boolean);
  let id = "";
  try {
    id = decodeURIComponent(raw || "");
  } catch {}
  return { page: page || "", id, path };
}
export const editing = () =>
  !!document.querySelector(
    '[data-protect="true"],details[open],textarea:focus,input:focus,[aria-busy="true"]',
  );
function fingerprint(value: unknown): string | null {
  try {
    return JSON.stringify(value, (k, v) => (k === "asOf" ? undefined : v));
  } catch {
    return null;
  }
}
export function useSnapshot<T>(load: () => Promise<T>, events: string[]) {
  const fn = useRef(load);
  fn.current = load;
  const [data, set] = useState<T>(),
    [error, fail] = useState(""),
    [stale, flag] = useState(false),
    [at, stamp] = useState(0);
  const refresh = useRef<(force?: boolean) => void>(() => {});
  const eventsKey = events.join("\0");
  useEffect(() => {
    let alive = true,
      seq = 0,
      timer = 0,
      loaded = false,
      lastSig: string | null = null;
    const update = async (force = false) => {
      const n = ++seq;
      try {
        const result = await fn.current();
        if (!alive || seq !== n) return;
        const nextSig = fingerprint(result);
        if (!force && loaded && editing()) {
          if (nextSig === null || nextSig !== lastSig) flag(true);
          else {
            stamp(Date.now());
            flag(false);
          }
          return;
        }
        set(result);
        loaded = true;
        lastSig = nextSig;
        stamp(Date.now());
        flag(false);
        fail("");
      } catch (e) {
        if (alive && n === seq) {
          if (!force && loaded && editing()) return;
          fail(err(e));
          if (denied(e)) {
            set(undefined);
            loaded = false;
            lastSig = null;
          }
        }
      }
    };
    refresh.current = update;
    function changed() {
      if (!timer)
        timer = window.setTimeout(() => {
          timer = 0;
          void update();
        }, 300);
    }
    function visible() {
      if (!document.hidden && !editing()) changed();
    }
    let stop: (() => void) | undefined;
    try {
      stop = host?.records?.on({ types: events }, changed);
    } catch {
      /* Polling also supports older bridges. */
    }
    const interval = window.setInterval(visible, 60000);
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("focus", visible);
    window.addEventListener("online", visible);
    void update();
    return () => {
      alive = false;
      stop?.();
      clearTimeout(timer);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("focus", visible);
      window.removeEventListener("online", visible);
    };
  }, [eventsKey]);
  return { data, error, at, stale, reload: () => refresh.current(true) };
}
