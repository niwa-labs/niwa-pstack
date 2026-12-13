import { call, host } from "./shared/visibility/bridge";

export type Root = {
  id: string;
  rev: number;
  name: string;
  remote: { host: string; path: string } | null;
  base: string;
  source: "config" | "action";
};
type Page = { items: Root[]; nextCursor: string | null };
type Resolved = { root: Root; local: string; worktreesRoot: string };
export type Catalog = { roots: Root[]; selected?: Root };

const present = (v: unknown): v is string => typeof v === "string" && !!v.trim();
const absolute = (v: string) => present(v) && /^(?:\/|[a-z]:[\\/])[^\0\r\n]+$/i.test(v);
const validRemote = (remote: Root["remote"]) =>
  remote === null || (present(remote?.host) && present(remote?.path));
const valid = (root: Root) =>
  /^root-[0-9a-f]{32}$/.test(root?.id) &&
  Number.isSafeInteger(root.rev) &&
  root.rev > 0 &&
  present(root.name) &&
  validRemote(root.remote) &&
  present(root.base) &&
  (root.source === "action" || root.source === "config");

function same(a: Root, b: Root) {
  return (
    a.id === b.id &&
    a.rev === b.rev &&
    (a.remote?.host ?? null) === (b.remote?.host ?? null) &&
    (a.remote?.path ?? null) === (b.remote?.path ?? null) &&
    a.base === b.base &&
    a.name === b.name
  );
}

export async function listRoots(previous?: Root | null): Promise<Catalog> {
  // Only an ID is a preference. Registry metadata always comes from Niwa.
  let saved: unknown;
  if (previous === undefined) {
    try {
      saved = await host?.state.get("selectedRootId");
    } catch {
      /* State is optional. */
    }
  }
  const roots: Root[] = [];
  const seen = new Set<string>();
  let cursor: string | null = null;
  do {
    const page: Page = await call<Page>("git.root.list", cursor ? { cursor } : {});
    if (!Array.isArray(page?.items)) throw Error("Не удалось прочитать реестр Niwa.");
    for (const root of page.items) {
      if (!valid(root) || seen.has(root.id)) throw Error("Список проектов изменился.");
      roots.push(root);
      seen.add(root.id);
    }
    cursor = page.nextCursor;
    if (cursor !== null && (!cursor || cursor !== page.items.at(-1)?.id))
      throw Error("Ошибка страницы реестра.");
  } while (cursor);
  const selected =
    previous === undefined
      ? present(saved)
        ? roots.find((r) => r.id === saved)
        : roots[0]
      : previous
        ? roots.find((r) => same(previous, r))
        : undefined;
  if (selected && roots[0] !== selected) {
    roots.splice(roots.indexOf(selected), 1);
    roots.unshift(selected);
  }
  return { roots, selected };
}

export async function resolveRoot(selected: Root) {
  const result = await call<Resolved>("git.root.resolve", { id: selected.id, rev: selected.rev });
  if (
    !valid(result?.root) ||
    !same(selected, result.root) ||
    !absolute(result.local) ||
    !absolute(result.worktreesRoot)
  )
    throw Error("Привязка проекта изменилась. Выберите его заново.");
  const { remote, base, name } = result.root;
  const localPath = name.trim().replace(/[\s*@:{}%/\\]+/g, "-") || "repo";
  return {
    repo: remote
      ? { host: remote.host, path: remote.path, local: result.local }
      : { host: "local", path: localPath, local: result.local },
    base,
    worktrees: result.worktreesRoot,
  };
}

// Serialize switches. A slow previous write must not undo the last click.
let writing = Promise.resolve();
export function rememberRoot(id: string) {
  const save = writing.then(async () => {
    await host?.state.set("selectedRootId", id);
  });
  writing = save.catch(() => {});
  return save;
}
