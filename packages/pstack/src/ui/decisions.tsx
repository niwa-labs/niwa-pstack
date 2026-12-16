/**
 * Pending owner decisions for Pstack Studio runs (migrated from `examples/pstack-studio/request.tsx`).
 */

import { useRef, useState, type ReactElement } from "react";
import { target, useNavigation, type NiwaClient } from "@niwa-labs/niwa/ui";
import { Alert, Badge, Button, Card, Input, Textarea } from "@niwa-labs/niwa/ui-kit";

import {
  cleanText,
  errorMessage,
  verifyDecisionFreshness,
  type Dict,
  type StudioDecision,
} from "./data.ts";

function SimpleFormFields({
  schema,
  values,
  onChange,
  disabled,
}: {
  readonly schema: Dict;
  readonly values: Dict;
  readonly onChange: (next: Dict) => void;
  readonly disabled: boolean;
}): ReactElement {
  return (
    <div className="space-y-2">
      {Object.entries<Dict>(schema.properties ?? {}).map(([field, spec]) => {
        const label = cleanText(spec.title || field, 64);
        const setField = (val: unknown) => onChange({ ...values, [field]: val });
        const options = spec.enum ?? (spec.type === "boolean" ? [true, false] : null);
        if (options) {
          return (
            <div key={field} className="space-y-1">
              <div className="text-xs font-medium">{label}</div>
              <div className="flex flex-wrap gap-3">
                {options.map((v: unknown) => (
                  <label key={String(v)} className="flex items-center gap-1.5 text-xs">
                    <input
                      type="radio"
                      disabled={disabled}
                      checked={values[field] === v}
                      onChange={() => setField(v)}
                    />
                    <span>{typeof v === "boolean" ? (v ? "Yes" : "No") : cleanText(v, 70)}</span>
                  </label>
                ))}
              </div>
            </div>
          );
        }
        return (
          <label key={field} className="block space-y-1 text-xs">
            <span className="font-medium">{label}</span>
            <Input
              disabled={disabled}
              required={Array.isArray(schema.required) && schema.required.includes(field)}
              type={spec.type === "string" ? "text" : "number"}
              value={values[field] ?? ""}
              onChange={(e) => {
                const raw = e.target.value;
                setField(
                  raw === ""
                    ? undefined
                    : spec.type === "string"
                      ? raw
                      : Number(raw),
                );
              }}
            />
          </label>
        );
      })}
    </div>
  );
}

export interface DecisionCardProps {
  readonly client: NiwaClient;
  readonly decision: StudioDecision;
  readonly runName: string;
  readonly allowed: boolean;
  readonly onResolved: () => void;
}

export function PstackDecisionCard({
  client,
  decision,
  runName,
  allowed,
  onResolved,
}: DecisionCardProps): ReactElement {
  const nav = useNavigation();
  const { row, run } = decision;
  const q = (row.input ?? {}) as Dict;
  const [selected, setSelected] = useState<string[]>([]);
  const [text, setText] = useState("");
  const [values, setValues] = useState<Dict>({});
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState(false);
  const [locked, setLocked] = useState(false);
  const [error, setError] = useState("");
  const lockRef = useRef(false);

  const isSimpleForm =
    q.kind === "form" &&
    Boolean(q.schema?.properties) &&
    Object.values<Dict>(q.schema.properties).every(
      (s) => ["string", "boolean", "number", "integer"].includes(s.type) && !s.oneOf && !s.anyOf,
    );
  const hasChoices = Array.isArray(q.options) && q.options.length > 0;
  const valid = isSimpleForm
    ? (q.schema.required ?? []).every((k: string) => values[k] !== undefined)
    : text.trim().length > 0 || selected.length > 0;

  async function submit(): Promise<void> {
    if (!allowed || !valid || pending || locked || done || lockRef.current) return;
    lockRef.current = true;
    setPending(true);
    setError("");
    try {
      await verifyDecisionFreshness(client, decision);
      const answer = isSimpleForm
        ? { form: values }
        : text.trim().length > 0
          ? { text: text.trim() }
          : { ids: selected };
      const res = await client.call<{ accepted?: boolean }>("request.answer", {
        id: row.id,
        answer,
      });
      if (!res?.accepted) {
        setLocked(true);
        setError("Answer was not accepted. Reload to inspect the latest request state.");
        return;
      }
      setDone(true);
      onResolved();
    } catch (err) {
      setLocked(true);
      setError(errorMessage(err));
    } finally {
      setPending(false);
      lockRef.current = false;
    }
  }

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default">Decision needed</Badge>
            <span className="text-xs text-muted-foreground">{runName}</span>
          </div>
          <h4 className="text-sm font-semibold">
            {cleanText(q.title || row.title || row.question, 160, "Owner decision required")}
          </h4>
          {q.detail || q.consequence ? (
            <p className="text-xs text-muted-foreground">{cleanText(q.detail || q.consequence, 300)}</p>
          ) : null}
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => nav.navigate(target.entity("request", String(row.id)))}
          >
            Request
          </Button>
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={() => nav.navigate(target.screen("pstack.studio", { run }))}
          >
            Run
          </Button>
        </div>
      </div>

      {done ? (
        <p className="text-xs font-medium text-muted-foreground">Decision submitted.</p>
      ) : !allowed || (!hasChoices && !isSimpleForm && q.kind !== "text") ? (
        <Button
          type="button"
          size="xs"
          variant="outline"
          onClick={() => nav.navigate(target.entity("request", String(row.id)))}
        >
          Open request in Niwa
        </Button>
      ) : (
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          {hasChoices ? (
            <div className="space-y-1.5">
              {q.options.map((opt: Dict) => (
                <label
                  key={opt.id}
                  className="flex cursor-pointer items-start gap-2 rounded-md border border-border p-2 text-xs hover:bg-muted/40"
                >
                  <input
                    disabled={pending || locked}
                    name={String(row.id)}
                    type={q.kind === "multi" ? "checkbox" : "radio"}
                    checked={selected.includes(opt.id)}
                    onChange={(e) => {
                      setText("");
                      setSelected(
                        q.kind === "multi"
                          ? e.target.checked
                            ? [...selected, opt.id]
                            : selected.filter((x) => x !== opt.id)
                          : [opt.id],
                      );
                    }}
                  />
                  <span className="space-y-0.5">
                    <span className="block font-medium">{cleanText(opt.label, 120)}</span>
                    {opt.description ? (
                      <span className="block text-muted-foreground">{cleanText(opt.description, 160)}</span>
                    ) : null}
                  </span>
                </label>
              ))}
            </div>
          ) : null}

          {q.kind === "text" || q.allowOther ? (
            <Textarea
              disabled={pending || locked}
              aria-label="Your answer"
              rows={2}
              placeholder="Write your decision or instructions…"
              value={text}
              onChange={(e) => {
                setSelected([]);
                setText(e.target.value);
              }}
            />
          ) : null}

          {isSimpleForm ? (
            <SimpleFormFields
              schema={q.schema}
              values={values}
              onChange={setValues}
              disabled={pending || locked}
            />
          ) : null}

          {error ? <Alert>{error}</Alert> : null}

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!valid || pending || locked}>
              {pending ? "Submitting…" : "Submit Decision"}
            </Button>
            {locked ? (
              <Button type="button" size="sm" variant="outline" onClick={onResolved}>
                Reload
              </Button>
            ) : null}
          </div>
        </form>
      )}
    </Card>
  );
}
