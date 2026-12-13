/** @jsxRuntime classic */
import * as React from "react";
import { useRef, useState } from "react";
import { call, err, host, go, pathId, type Dict } from "./shared/visibility/bridge";
import { Chip } from "./shared/visibility/visual";
import { cleanText } from "./shared/visibility/text";
import { RawDisclosure } from "./shared/visibility/rows";
import { DecisionCard } from "./shared/visibility/decisions";
import { InlineError } from "./shared/visibility/states";
import { checkQuestion, type Question } from "./host";

function SimpleForm({ schema, values, set }: { schema: Dict; values: Dict; set: (x: Dict) => void }) {
  return (
    <div>
      {Object.entries<Dict>(schema.properties).map(([field, s]) => {
        const name = cleanText(s.title || field, 60),
          choose = (v: unknown) => set({ ...values, [field]: v });
        const options = s.enum ?? (s.type === "boolean" ? [true, false] : null);
        return options ? (
          <div key={field}>
            {name}
            {options.map((v: any) => (
              <label key={String(v)}>
                <input type="radio" checked={values[field] === v} onChange={() => choose(v)} />
                {typeof v === "boolean" ? (v ? "Да" : "Нет") : cleanText(v, 70)}
              </label>
            ))}
          </div>
        ) : (
          <div className="fields" key={field}>
            <label>
              {name}
              <input
                required={schema.required?.includes(field)}
                type={s.type === "string" ? "text" : "number"}
                min={s.minimum}
                max={s.maximum}
                minLength={s.minLength}
                maxLength={s.maxLength}
                step={s.type === "integer" ? 1 : "any"}
                value={values[field] ?? ""}
                onChange={(e) =>
                  choose(
                    !e.target.value
                      ? undefined
                      : s.type === "string"
                        ? e.target.value
                        : e.target.valueAsNumber,
                  )
                }
              />
            </label>
          </div>
        );
      })}
    </div>
  );
}
export function RequestBody({
  question,
  allowed,
  name,
  reload,
}: {
  question: Question;
  allowed: boolean;
  name: string;
  reload: () => void;
}) {
  const { row, run, signature } = question,
    q = row.input || {};
  const [selected, pick] = useState<string[]>([]),
    [text, write] = useState(""),
    [values, set] = useState<Dict>({});
  const [pending, wait] = useState(false),
    [done, finish] = useState(false),
    [error, fail] = useState(""),
    [locked, freeze] = useState(false);
  const lock = useRef(false);
  const form =
    q.kind === "form" &&
    q.schema?.properties &&
    Object.values<Dict>(q.schema.properties).every(
      (s) => ["string", "boolean", "number", "integer"].includes(s.type) && !s.oneOf && !s.anyOf,
    );
  const choices = Array.isArray(q.options) && q.options.length > 0;
  const valid = form
    ? (q.schema.required ?? []).every((k: string) => values[k] !== undefined)
    : !!text.trim() || selected.length > 0;
  async function submit() {
    if (!allowed || !valid || pending || lock.current || locked || done) return;
    lock.current = true;
    wait(true);
    fail("");
    let sent = false;
    try {
      await checkQuestion(question);
      const answer = form ? { form: values } : text.trim() ? { text } : { ids: selected };
      sent = true;
      const r = await call("request.answer", { id: row.id, answer });
      if (!r.accepted) {
        freeze(true);
        fail("Ответ не принят. Проверьте текущее состояние вопроса.");
        return;
      }
      finish(true);
      reload();
    } catch (e) {
      freeze(true);
      fail(sent ? "Приём ответа не подтверждён. Сверьте вопрос в Cockpit." : err(e));
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  return (
    <DecisionCard
      target={{ domain: "pstack", run, request: row.id, digest: signature }}
      title={q.title || row.title || row.question || "Требуется решение"}
      detail={q.detail || q.consequence}
      tag={
        <Chip color="amber" icon="clock">
          Ждёт ответа
        </Chip>
      }
      meta={name}
    >
      <RawDisclosure value={q.title || row.title || row.question} caption="Полный вопрос" limit={80} />
      <RawDisclosure value={q.detail || q.consequence} caption="Подробности" limit={90} />
      {done ? (
        <p>Ответ принят</p>
      ) : !allowed || (!choices && !form && q.kind !== "text") ? (
        <button className="link" onClick={() => host?.ui.openRun(run)}>
          Открыть вопрос в Cockpit
        </button>
      ) : (
        <div
          className="requestBody"
          data-protect={pending || !!text || !!selected.length || !!Object.keys(values).length}
        >
          <form
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target instanceof HTMLInputElement) e.preventDefault();
            }}
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            {choices
              ? q.options.map((o: Dict) => (
                  <label className="option" key={o.id}>
                    <input
                      disabled={pending || locked}
                      name={row.id}
                      type={q.kind === "multi" ? "checkbox" : "radio"}
                      checked={selected.includes(o.id)}
                      onChange={(e) => {
                        write("");
                        pick(
                          q.kind === "multi"
                            ? e.target.checked
                              ? [...selected, o.id]
                              : selected.filter((x) => x !== o.id)
                            : [o.id],
                        );
                      }}
                    />
                    <span>
                      {cleanText(o.label, 90)}
                      <small>{cleanText(o.description, 115)}</small>
                    </span>
                  </label>
                ))
              : null}
            {(q.kind === "text" || q.allowOther) && (
              <textarea
                disabled={pending || locked}
                aria-label="Ваш ответ"
                rows={3}
                value={text}
                onChange={(e) => {
                  pick([]);
                  write(e.target.value);
                }}
              />
            )}
            {form && <SimpleForm schema={q.schema} values={values} set={set} />}
            <InlineError error={error} retry={locked ? reload : undefined} />
            <div className="actions">
              <button type="submit" className="primary" disabled={!valid || pending || locked}>
                Отправить ответ
              </button>
              <button type="button" className="link" onClick={() => go("/run/" + pathId(run))}>
                К запуску
              </button>
            </div>
          </form>
        </div>
      )}
    </DecisionCard>
  );
}
