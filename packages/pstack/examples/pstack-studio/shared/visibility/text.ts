// Presentation only. Never feed these labels back to the host as identifiers or evidence.
const path =
  /((?:[a-z]:)?[\\/](?:Users|home|private|var|tmp|opt|mnt|Volumes|root|workspace|workspaces)[\\/]|~[\\/]|file:\/\/)[^\n]*/i;
const envelope =
  /(?:^\s*[\[{]|[{\[]\s*(?:["'{\[\]}]|-?\d+[,\]]|(?:true|false|null)[,\]])|["'](?:kind|callId|CommandLine|input|target|toolSummary|locator|type|content)["']\s*:|["'][^"'\s]{1,60}["']\s*:\s*["'{[]|<\/?[a-z][\w:-]*(?:\s|\/?>|$)|<\?xml|<!\[CDATA|&lt;\/?[\w-]+|```|^(\$ |cmd:|bash -c|zsh -c)|(?:^|\s)(?:grep|rg|cd|cat|sed|git diff)\s+[-./]|(?:[\\/][\w.-]+){5,})/i;
function normalize(s: string) {
  return s
    .replace(/\u001b\[[\d;]*m/g, "")
    .replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\ufeff]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
const clip = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
export function technical(value: unknown) {
  if (typeof value !== "string") return value != null && typeof value === "object";
  const plain = normalize(value.slice(0, 32000)).replace(/\\+(["/])/g, "$1");
  return value.length > 32000 || path.test(plain) || envelope.test(plain) || /\S{125}/.test(plain);
}
export function rawText(value: unknown) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2) ?? "";
  } catch {
    return "";
  }
}
export function humanizeOrCollapse(value: unknown) {
  const s = normalize(rawText(value).slice(0, 32000)).replace(/\\+(["/])/g, "$1");
  if (/task-notification/i.test(s)) return "Уведомление о задаче";
  const names: Record<string, string> = {
    run_command: "Команда терминала",
    exec_command: "Команда терминала",
    edit_file: "Изменение файла",
    write_file: "Запись файла",
    read_file: "Чтение файла",
    apply_patch: "Изменение кода",
    search: "Поиск",
  };
  const name = s.match(/"name"\s*:\s*"([\w.-]+)"/)?.[1] || "";
  const tool = Object.hasOwn(names, name)
    ? names[name]
    : /tool[-_]call/i.test(s)
      ? "Вызов инструмента"
      : /tool[-_]result/i.test(s)
        ? "Результат инструмента"
        : "";
  const summary = s.match(/"(?:toolSummary|summary)"\s*:\s*"([^"\\]{3,300})"/)?.[1];
  if (summary && !technical(summary)) return summary;
  if (tool) return tool;
  if (envelope.test(s)) return "Техническая запись";
  if (path.test(s)) return clip(s.split(path)[0].replace(/[·:\s—-]+$/, ""), 90) || "Локальный файл";
  return "Техническая запись";
}
export function cleanText(value: unknown, max = 180, fallback = "") {
  if (value == null) return fallback;
  const s = technical(value) ? humanizeOrCollapse(value) : normalize(String(value));
  return clip(s || fallback, max);
}
export function projectName(value: unknown) {
  if (typeof value !== "string" || ["default", "@host"].includes(value)) return "";
  if (envelope.test(value.trim().split(/[\\/]/)[0])) return "";
  const parts = value
    .trim()
    .replace(/^[a-z]:/i, "")
    .split(/[\\/]/)
    .filter(Boolean);
  if (parts.length < 1 || (/^(?:Users|home)$/i.test(parts[0]) && parts.length < 3)) return "";
  const tail = parts.at(-1)!;
  if (
    technical(tail) ||
    /[\n\r]/.test(value) ||
    /^[a-f\d-]{16,}$|^(?:scope|project)[-:][a-f\d-]{6,}$/i.test(tail) ||
    /[{}<>"'|:=]/.test(tail)
  )
    return "";
  return clip(tail, 32);
}
