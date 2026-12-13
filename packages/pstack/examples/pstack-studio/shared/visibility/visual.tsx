/** @jsxRuntime classic */
import * as React from "react";
import { cleanText, projectName } from "./text";
import { go, host, date, type Dict } from "./bridge";
import { SessionMessage } from "./session-message";
const paths: Record<string, string> = {
  repo: "M5 18V5a2 2 0 0 1 2-2h12v14H7a2 2 0 0 0 0 4h1 M19 17v4h-3 M9 7h6 M10 17v5l2-1.5 2 1.5v-5",
  grid: "M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z",
  stack: "M2 7l10-5 10 5-10 5z M2 12l10 5 10-5 M2 17l10 5 10-5",
  pulse: "M2 12h5l3-9 4 18 3-9h5",
  moon: "M20.7 14A9 9 0 0 1 10 3.3 9 9 0 1 0 20.7 14z M17 2v6 M14 5h6 M21 9v2 M20 10h2",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  history: "M3 5v5h5 M3 10a9 9 0 1 1 1 7 M12 7v5l3 2",
  check: "M5 12l4 4L19 6",
  cross: "M6 6l12 12M6 18L18 6",
  decision: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M8 12l3 3 5-6",
  folder: "M3 6a2 2 0 0 1 2-2h5l2 3h7a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18",
  question: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0 M9 9a3 3 0 1 1 4 3c-1 .4-1 1-1 2 M12 17h.1",
  warn: "M3 18L11 4q1-2 2 0l8 14q1 2-1 2H4q-2 0-1-2M12 9v4 M12 16h.1",
  return: "M4 10a8 8 0 1 1 0 5 M4 4v6h6 M12 8v4l3 2",
  chat: "M4 4h16v13H9l-5 4z M8 9h8 M8 12h5",
  terminal: "M3 4h18v16H3z M7 9l3 3-3 3 M13 15h4",
  capsule: "M4 10L10 4a7 7 0 0 1 10 10l-6 6A7 7 0 0 1 4 10z M7 7l10 10",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 1 0-7-7l-2 2 M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 1 0 7 7l2-2",
  plus: "M12 4v16 M4 12h16",
  minus: "M4 12h16",
  swap: "M3 7h17l-4-4 M21 17H4l4 4",
  edit: "M4 16L17 3l4 4L8 20l-5 1z M14 6l4 4",
  lock: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
  arrow: "M4 12h16 M14 6l6 6-6 6",
  open: "M13 4h7v7M20 4L9 15M9 5H4v15h15v-5",
  send: "M3 4l18 8-18 8 3-8z M6 12h15",
  bug: "M7 8h10v7a5 5 0 0 1-10 0zM9 8V6a3 3 0 0 1 6 0v2M3 7l4 3M21 7l-4 3M3 14h4 M17 14h4M3 20l4-3M21 20l-4-3",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0 M15 15l6 6",
  file: "M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 17h5",
  branch: "M6 8a3 3 0 1 0 0-6 3 3 0 0 0 0 6v8a3 3 0 1 0 .1 0 M6 15c0-6 12 0 12-7a3 3 0 1 0-.1 0",
  bell: "M5 11a7 7 0 0 1 14 0v3l2 3H3l2-3z M10 20q2 3 4 0",
  spark: "M10 3q0 9 8 10-8 0-8 9 0-9-8-9 8-1 8-10zM19 2v6M16 5h6",
  play: "M6 3l14 9-14 9z",
  code: "M7 6l-5 6 5 6 M17 6l5 6-5 6 M14 3l-4 18",
  claude: "M12 2v20M2 12h20M5 5l14 14M5 19L19 5M3 8l18 8M8 3l8 18M3 16l18-8M8 21l8-18",
  agy: "M3 19L12 3l9 16-9-5z",
  ncode: "M4 20V4l16 16V4",
};
export function Icon({ name, size = 16 }: { name: string; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name] || paths.stack} />
    </svg>
  );
}
export type Tone = "blue" | "green" | "red" | "amber" | "gray";
export function tone(s: string): Tone {
  if (/ошиб|спор|отклон|конфликт|сбой|failed|cancelled/i.test(s)) return "red";
  if (/жд[её]|ожид|пауза|нуж|заблок|pending|waiting|paused/i.test(s)) return "amber";
  if (/заверш|готов|принят|выполнен|проверено|закры|done|finished|completed|passed|success/i.test(s))
    return "green";
  if (/архив|устар|останов|неизвест|нет данных|ahead|skipped/i.test(s)) return "gray";
  return "blue";
}
export function Chip({
  icon,
  children,
  color = "gray",
  dot = false,
}: {
  icon?: string;
  children: React.ReactNode;
  color?: Tone;
  dot?: boolean;
}) {
  return (
    <span className={"chip " + color}>
      {dot && <i className="dot" />}
      {icon && <Icon name={icon} />}
      <span>{typeof children === "string" ? cleanText(children, 64) : children}</span>
    </span>
  );
}
export function Status({ value, color }: { value: string; color?: Tone }) {
  return (
    <Chip dot color={color || tone(value)}>
      {value}
    </Chip>
  );
}
export function Project({ item }: { item: Dict }) {
  const value =
    item.project?.name ||
    item.project?.path ||
    item.projectName ||
    item.project ||
    item.directory ||
    item.cwd ||
    item.scope;
  return <Chip icon="folder">{projectName(value) || "Рабочая область"}</Chip>;
}
export function Tile({
  item,
  title,
  summary,
  status,
  path,
  children,
  at,
}: {
  item: Dict;
  title: string;
  summary?: string;
  status: string;
  path: string;
  children?: React.ReactNode;
  at: any;
}) {
  const name = cleanText(title, 110, "Рабочая линия"),
    info = cleanText(summary, 180);
  return (
    <button className="tile surface" onClick={() => go(path)}>
      <span className="bar">
        <Project item={item} />
        <Status value={status} />
      </span>
      <strong className="clamp">{name}</strong>
      {info && info !== name && <span className="detail clamp">{info}</span>}
      <span className="tilefoot">
        {children}
        <span className="stamp">
          <Icon name="clock" />
          {date(at)}
        </span>
        <Icon name="arrow" />
      </span>
    </button>
  );
}
export function SessionPanel({
  item: s,
  session,
  enabled,
}: {
  item: Dict;
  session?: string;
  enabled: boolean;
}) {
  const harness = cleanText(s.harness || s.ref?.split?.(" ")[0], 22, "Сессия");
  const live = enabled && !!session;
  return (
    <div className="seat">
      <div className="bar">
        <Chip
          icon={
            /claude/i.test(harness)
              ? "claude"
              : /codex/i.test(harness)
                ? "code"
                : /agy/i.test(harness)
                  ? "agy"
                  : /ncode/i.test(harness)
                    ? "ncode"
                    : "terminal"
          }
          color="blue"
        >
          {harness}
        </Chip>
        <span className="stamp">{date(s.lastMeaningfulAt || s.startedAt)}</span>
      </div>
      <strong className="clamp">
        {cleanText(s.label || s.title || s.ref || session, 86, "Сессия")}
      </strong>
      <div className="actions">
        <Status
          value={s.end ? "Закрыта" : s.canMessage && live ? "Канал открыт" : live ? "Сессия" : "Чтение"}
          color={live && s.canMessage ? "green" : "gray"}
        />
        {session && host && (
          <button className="link" onClick={() => host?.ui.openSession(session)}>
            <Icon name="open" />
            Открыть
          </button>
        )}
        {live && (
          <SessionMessage
            key={session}
            session={session!}
            label={cleanText(s.label || harness)}
            expected={s.messageTarget || undefined}
          />
        )}
      </div>
    </div>
  );
}
