/**
 * Pure JSON Schema utilities for generating typed playbook forms in Pstack Workbench.
 */

export interface JsonSchemaObject {
  readonly type?: string | readonly string[];
  readonly title?: string;
  readonly description?: string;
  readonly default?: unknown;
  readonly enum?: readonly unknown[];
  readonly properties?: Readonly<Record<string, JsonSchemaObject>>;
  readonly required?: readonly string[];
}

export interface SchemaField {
  readonly name: string;
  readonly kind: "string" | "number" | "integer" | "boolean" | "enum" | "json";
  readonly required: boolean;
  readonly description?: string;
  readonly enumValues?: readonly unknown[];
  readonly defaultValue?: unknown;
}

const SHARED_PLAYBOOK_FIELDS = new Set(["task", "request", "repo", "worktrees", "base"]);

function primaryType(schema: JsonSchemaObject): string | undefined {
  if (typeof schema.type === "string") return schema.type;
  if (Array.isArray(schema.type)) return schema.type.find((t) => t !== "null");
  return undefined;
}

/** Extract top-level editable fields from a JSON Schema object. */
export function extractSchemaFields(schema: unknown, omitShared = false): SchemaField[] | null {
  if (!schema || typeof schema !== "object") return null;
  const obj = schema as JsonSchemaObject;
  const props = obj.properties;
  if (!props || typeof props !== "object") return null;
  const required = new Set(Array.isArray(obj.required) ? obj.required : []);
  const fields: SchemaField[] = [];
  for (const [name, prop] of Object.entries(props)) {
    if (!prop || typeof prop !== "object") continue;
    if (omitShared && SHARED_PLAYBOOK_FIELDS.has(name)) continue;
    let kind: SchemaField["kind"] = "json";
    if (Array.isArray(prop.enum) && prop.enum.length > 0) {
      kind = "enum";
    } else {
      const t = primaryType(prop);
      if (t === "string") kind = "string";
      else if (t === "integer") kind = "integer";
      else if (t === "number") kind = "number";
      else if (t === "boolean") kind = "boolean";
      else kind = "json";
    }
    fields.push({
      name,
      kind,
      required: required.has(name),
      ...(typeof prop.description === "string" ? { description: prop.description } : {}),
      ...(Array.isArray(prop.enum) ? { enumValues: prop.enum } : {}),
      ...(prop.default !== undefined ? { defaultValue: prop.default } : {}),
    });
  }
  return fields;
}

/** Build initial form drafts for extracted schema fields. */
export function initialFieldDrafts(fields: readonly SchemaField[]): Record<string, string | boolean> {
  const drafts: Record<string, string | boolean> = {};
  for (const field of fields) {
    if (field.kind === "boolean") {
      drafts[field.name] = typeof field.defaultValue === "boolean" ? field.defaultValue : false;
    } else if (field.kind === "enum") {
      const first = field.defaultValue ?? (field.required ? field.enumValues?.[0] : "");
      drafts[field.name] = first === undefined ? "" : String(first);
    } else if (field.kind === "json") {
      drafts[field.name] = field.defaultValue !== undefined ? JSON.stringify(field.defaultValue, null, 2) : "";
    } else {
      drafts[field.name] = field.defaultValue !== undefined ? String(field.defaultValue) : "";
    }
  }
  return drafts;
}

/** Convert form draft state into typed arguments matching the extracted schema fields. */
export function buildArgsFromFields(
  fields: readonly SchemaField[],
  drafts: Readonly<Record<string, string | boolean>>,
): { readonly ok: true; readonly value: Record<string, unknown> } | { readonly ok: false; readonly error: string } {
  const out: Record<string, unknown> = {};
  for (const field of fields) {
    const raw = drafts[field.name];
    if (field.kind === "boolean") {
      if (raw !== undefined) out[field.name] = Boolean(raw);
      continue;
    }
    const text = typeof raw === "string" ? raw : "";
    if (text.trim() === "") {
      if (field.required) return { ok: false, error: `Field "${field.name}" is required.` };
      continue;
    }
    if (field.kind === "string") {
      out[field.name] = text;
    } else if (field.kind === "enum") {
      const match = field.enumValues?.find((v) => String(v) === text);
      out[field.name] = match !== undefined ? match : text;
    } else if (field.kind === "integer" || field.kind === "number") {
      const num = Number(text);
      if (!Number.isFinite(num) || (field.kind === "integer" && !Number.isInteger(num))) {
        return { ok: false, error: `Field "${field.name}" must be a valid ${field.kind}.` };
      }
      out[field.name] = num;
    } else {
      try {
        out[field.name] = JSON.parse(text);
      } catch (err) {
        return {
          ok: false,
          error: `Field "${field.name}" contains invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    }
  }
  return { ok: true, value: out };
}
