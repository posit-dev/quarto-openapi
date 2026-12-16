/**
 * Convert OpenAPI Schema objects to markdown property tables.
 *
 * Handles: primitives, objects (including nested via flattened rows),
 * arrays, maps, allOf/anyOf/oneOf composition, and property attributes.
 */

import type { Schema, Reference } from "./types.ts";
import { isReference } from "./types.ts";
import type { OpenAPISpec } from "./types.ts";
import { resolve } from "./refs.ts";
import { fieldTable, type FieldRow } from "./fields.ts";

/**
 * Render a schema as markdown lines (description + property table). Whether
 * it may be null shows in a primitive's type label (`string|null`), or as a
 * closing "Or `null`." after an array, map or object.
 */
export function renderSchema(
  spec: OpenAPISpec,
  schema: Schema | Reference,
): string[] {
  const value = unwrapNullable(spec, schema);
  const lines = renderValue(spec, value.schema, value.nullable);
  if (value.nullable && isStructured(value.schema)) {
    lines.push("", "Or `null`.");
  }
  return lines;
}

/**
 * Whether a schema renders as a block (an array, map or object) rather than a
 * type label, so that whether it may be null has to be said in a sentence.
 */
function isStructured(schema: Schema): boolean {
  return typeOf(schema) === "array" || isMap(schema) || isObjectLike(schema);
}

/**
 * Render a resolved schema. `nullable` shows in a primitive's type label and
 * after a choice of alternatives; for an array, map or object the caller says
 * it, in a heading or a closing sentence.
 */
function renderValue(
  spec: OpenAPISpec,
  resolved: Schema,
  nullable = false,
): string[] {
  const lines: string[] = [];

  if (resolved.description) {
    lines.push(resolved.description);
    lines.push("");
  }

  if (typeOf(resolved) === "array") {
    return renderArray(spec, resolved, lines);
  }

  if (isMap(resolved)) {
    return renderMap(spec, resolved, lines);
  }

  if (isObjectLike(resolved)) {
    return renderObject(spec, resolved, lines);
  }

  const alternatives = alternativesOf(resolved);
  if (alternatives) {
    return renderAlternatives(spec, alternatives, nullable, lines);
  }

  if (resolved.type !== undefined) {
    lines.push(formatTypeString(spec, resolved, false, nullable));
  }

  return lines;
}

/**
 * A schema with its `$ref` resolved and its `allOf` members merged into it.
 * Properties and required lists combine; for any other keyword the schema's
 * own value wins, then the first member that sets it.
 */
function normalize(spec: OpenAPISpec, schema: Schema | Reference): Schema {
  const resolved = isReference(schema) ? resolve<Schema>(spec, schema) : schema;
  if (!resolved.allOf) return resolved;

  const { allOf, ...own } = resolved;
  const merged: Record<string, unknown> & Schema = {};
  const add = (part: Schema, override: boolean) => {
    for (const [key, value] of Object.entries(part)) {
      if (key === "properties") {
        merged.properties = { ...merged.properties, ...part.properties };
      } else if (key === "required") {
        merged.required = [...(merged.required ?? []), ...part.required!];
      } else if (override || merged[key] === undefined) {
        merged[key] = value;
      }
    }
  };
  for (const member of allOf) add(normalize(spec, member), false);
  add(own, true);
  return merged;
}

/** Whether a schema is a map: `additionalProperties` and no fixed properties. */
function isMap(schema: Schema): boolean {
  return (
    !schema.properties &&
    schema.additionalProperties !== undefined &&
    schema.additionalProperties !== false
  );
}

/** Whether a schema describes an object whose properties can be listed. */
function isObjectLike(schema: Schema): boolean {
  return typeOf(schema) === "object" || !!schema.properties;
}

/** The types a schema's `type` keyword lists: one in OpenAPI 3.0, any number in 3.1. */
function typesOf(schema: Schema): string[] {
  if (schema.type === undefined) return [];
  return Array.isArray(schema.type) ? schema.type : [schema.type];
}

/** The types a schema's `type` keyword lists, apart from "null". */
function nonNullTypes(schema: Schema): string[] {
  return typesOf(schema).filter((t) => t !== "null");
}

/**
 * The one type a schema allows apart from null, such as "string" for
 * `type: ["string", "null"]`, or undefined when it lists none or several.
 */
function typeOf(schema: Schema): string | undefined {
  const types = nonNullTypes(schema);
  return types.length === 1 ? types[0] : undefined;
}

/**
 * Whether a schema allows null as well as the types it lists: OpenAPI 3.0's
 * `nullable: true`, or a 3.1 type array such as `["string", "null"]`.
 */
function isNullable(schema: Schema): boolean {
  if (schema.nullable === true) return true;
  const types = typesOf(schema);
  return types.includes("null") && types.length > 1;
}

/**
 * The alternatives of a schema that is only a choice, an `anyOf` or `oneOf`
 * with no `type` of its own, or undefined for any other schema.
 */
function alternativesOf(schema: Schema): (Schema | Reference)[] | undefined {
  return schema.type === undefined ? (schema.anyOf ?? schema.oneOf) : undefined;
}

/**
 * Render each alternative of an `anyOf`/`oneOf` in turn, then say once whether
 * `null` is also allowed: by the choice itself, a null member, or a nullable
 * array, map or object member. A nullable primitive member says it in its own
 * label.
 */
function renderAlternatives(
  spec: OpenAPISpec,
  members: (Schema | Reference)[],
  nullable: boolean,
  lines: string[],
): string[] {
  const alternatives = members.filter((m) => !isNullMarker(m));
  let orNull = nullable || alternatives.length < members.length;
  alternatives.forEach((member, i) => {
    if (i > 0) lines.push("", "Or:", "");
    const value = unwrapNullable(spec, member);
    const block = isStructured(value.schema);
    lines.push(...renderValue(spec, value.schema, value.nullable && !block));
    if (value.nullable && block) orNull = true;
  });
  if (orNull) lines.push("", "Or `null`.");
  return lines;
}

/**
 * A schema with a nullable `anyOf`/`oneOf` wrapper such as
 * `anyOf: [{ $ref }, { type: "null" }]` taken off, and whether it allows null
 * in any of the ways a schema can say so. A wrapper stays on when it allows no
 * null, or when what it wraps is itself a choice of several schemas.
 */
function unwrapNullable(
  spec: OpenAPISpec,
  schema: Schema | Reference,
): { schema: Schema; nullable: boolean } {
  const s = normalize(spec, schema);
  const members = alternativesOf(s) ?? [];
  const rest = members.filter((m) => !isNullMarker(m));
  const allowsNull = s.nullable === true || rest.length < members.length;
  if (rest.length !== 1 || !allowsNull) {
    return { schema: s, nullable: isNullable(s) };
  }

  const inner = unwrapNullable(spec, rest[0]);
  if (alternativesOf(inner.schema)) return { schema: s, nullable: true };
  return {
    schema: s.description
      ? { ...inner.schema, description: s.description }
      : inner.schema,
    nullable: true,
  };
}

function renderArray(
  spec: OpenAPISpec,
  schema: Schema,
  lines: string[],
): string[] {
  if (!schema.items) {
    lines.push("Array");
    return lines;
  }

  const items = unwrapNullable(spec, schema.items);
  if (alternativesOf(items.schema)) {
    lines.push("Array of:", "");
    lines.push(...renderValue(spec, items.schema, items.nullable));
    return lines;
  }
  return renderElements(spec, "Array of", "objects", items, lines);
}

function renderMap(
  spec: OpenAPISpec,
  schema: Schema,
  lines: string[],
): string[] {
  const ap = schema.additionalProperties!;
  if (typeof ap === "boolean") {
    if (ap === true) {
      lines.push("Map of string to any");
    }
    return lines;
  }
  return renderElements(
    spec,
    "Map of string to",
    "object",
    unwrapNullable(spec, ap),
    lines,
  );
}

/**
 * The array items or map values after a heading such as "Array of": a table
 * under "objects:" or "objects or `null`:", or else one type label.
 */
function renderElements(
  spec: OpenAPISpec,
  heading: string,
  objects: string,
  element: { schema: Schema; nullable: boolean },
  lines: string[],
): string[] {
  const { schema, nullable } = element;
  if (isObjectLike(schema)) {
    lines.push(`${heading} ${objects}${nullable ? " or `null`" : ""}:`, "");
    lines.push(...renderValue(spec, schema));
  } else {
    lines.push(`${heading} ${formatTypeString(spec, schema, false, nullable)}`);
  }
  return lines;
}

function renderObject(
  spec: OpenAPISpec,
  schema: Schema,
  lines: string[],
): string[] {
  if (!schema.properties) {
    lines.push("Object");
    return lines;
  }

  const rows = flattenProperties(spec, schema.properties, schema.required);
  lines.push(...fieldTable(rows));
  return lines;
}

/**
 * Flatten object properties into rows, recursing into nested objects
 * with dotted path names.
 */
function flattenProperties(
  spec: OpenAPISpec,
  properties: Record<string, Schema | Reference>,
  required?: string[],
  prefix: string = "",
  depth: number = 0,
): FieldRow[] {
  const rows: FieldRow[] = [];
  const requiredSet = new Set(required || []);

  for (const [name, prop] of Object.entries(properties)) {
    const schema = normalize(spec, prop);
    const path = prefix ? `${prefix}.${name}` : name;
    rows.push({
      name: path,
      depth,
      type: formatTypeString(spec, schema),
      description: schema.description ?? "",
      attributes: attributesOf(schema, requiredSet.has(name)),
    });

    const nested = nestedFields(spec, schema);
    if (nested?.fields.properties) {
      rows.push(
        ...flattenProperties(
          spec,
          nested.fields.properties,
          nested.fields.required,
          path + nested.suffix,
          depth + 1,
        ),
      );
    }
  }

  return rows;
}

/**
 * The object whose properties a field's child rows list, and the suffix its
 * child names take after the field's name: `[]` steps into array items, `{}`
 * into map values. A nullable object (`anyOf: [{ $ref }, { type: "null" }]`,
 * or `{ nullable: true }` in OpenAPI 3.0) lists the object's properties.
 */
function nestedFields(
  spec: OpenAPISpec,
  schema: Schema,
): { fields: Schema; suffix: string } | undefined {
  if (schema.properties) return { fields: schema, suffix: "" };

  const inner =
    typeOf(schema) === "array" && schema.items
      ? { schema: schema.items, suffix: "[]" }
      : isMap(schema) && typeof schema.additionalProperties === "object"
        ? { schema: schema.additionalProperties, suffix: "{}" }
        : undefined;
  if (inner) {
    const found = nestedFields(spec, normalize(spec, inner.schema));
    return found && { ...found, suffix: inner.suffix + found.suffix };
  }

  const alternative = soleAlternative(spec, schema);
  return alternative && nestedFields(spec, alternative);
}

/**
 * The attribute sentences shown after a field's description, such as
 * "Required. Example: `x`.", or "" when the field has none.
 */
export function attributesOf(schema: Schema, isRequired: boolean): string {
  const attrs: string[] = [];
  if (isRequired) attrs.push("Required");
  if (schema.readOnly) attrs.push("Read-only");
  if (schema.writeOnly) attrs.push("Write-only");
  if (schema.default !== undefined)
    attrs.push(`Default: \`${formatValue(schema.default)}\``);
  if (schema.minimum !== undefined) attrs.push(`Minimum: \`${schema.minimum}\``);
  if (schema.maximum !== undefined) attrs.push(`Maximum: \`${schema.maximum}\``);
  if (schema.enum)
    attrs.push(
      `Enum: ${schema.enum.map((v) => `\`${formatValue(v)}\``).join(", ")}`,
    );
  if (schema.example !== undefined)
    attrs.push(`Example: \`${formatValue(schema.example)}\``);

  return attrs.length > 0 ? attrs.join(". ") + "." : "";
}

const semanticFormats = new Set(["date-time", "date", "time", "duration", "uuid", "uri", "uri-reference", "email", "hostname", "ipv4", "ipv6", "byte", "binary", "password"]);

/**
 * Whether a schema allows only null, like the second member of
 * `anyOf: [{ $ref }, { type: "null" }]`, or only marks its parent as nullable,
 * like OpenAPI 3.0's `anyOf: [{ $ref }, { nullable: true }]`.
 */
function isNullMarker(schema: Schema | Reference): boolean {
  if (isReference(schema)) return false;
  const types = typesOf(schema);
  if (types.length > 0) return types.every((t) => t === "null");
  return (
    schema.nullable === true &&
    Object.keys(schema).every((k) => k === "nullable" || k === "description")
  );
}

/**
 * The one schema an `anyOf` or `oneOf` allows besides null, or undefined when
 * there is no such composition or it has more than one alternative.
 */
function soleAlternative(spec: OpenAPISpec, schema: Schema): Schema | undefined {
  const members = schema.anyOf ?? schema.oneOf;
  if (!members) return undefined;
  const alternatives = members.filter((m) => !isNullMarker(m));
  return alternatives.length === 1
    ? normalize(spec, alternatives[0])
    : undefined;
}

/** The last segment of a `$ref`, which names the schema it points to. */
function refName(ref: string): string {
  return ref.split("/").pop() || "object";
}

/**
 * The types a schema allows, which its label joins with `|`: its `type` apart
 * from null, or `null` when that is all it allows; `[item]` for an array;
 * `map[string, value]` for a map; each alternative's types for `anyOf`/`oneOf`;
 * the schema's name where a `$ref` would recurse; and `any` for a schema that
 * does not constrain the type.
 */
function typeParts(spec: OpenAPISpec, schema: Schema | Reference): string[] {
  const s = normalize(spec, schema);
  if (s["x-circular-ref"]) return [refName(s["x-circular-ref"])];
  const all = typesOf(s);
  const types = all.filter((t) => t !== "null");
  if (typeOf(s) === "array" || (all.length === 0 && s.items)) {
    return [`[${s.items ? elementLabel(spec, s.items) : "any"}]`];
  }
  if (isMap(s)) {
    const ap = s.additionalProperties!;
    const value =
      ap === true
        ? "any"
        : isReference(ap)
          ? refName(ap.$ref)
          : elementLabel(spec, ap as Schema);
    return [`map[string, ${value}]`];
  }
  if (types.length > 0) return types;
  if (all.length > 0) return ["null"];
  const members = alternativesOf(s);
  if (members) {
    const parts = members.flatMap((m) =>
      isNullMarker(m) ? ["null"] : labelParts(spec, normalize(spec, m), true),
    );
    return [...new Set(parts)];
  }
  if (s.properties) return ["object"];
  return ["any"];
}

/**
 * A schema's type parts, with its format on the last part when `format` asks
 * for it (`true` for formats that say something about the value, `"any"` for
 * every format), and `null` added when the schema or `nullable` allows it.
 */
function labelParts(
  spec: OpenAPISpec,
  schema: Schema,
  format: boolean | "any",
  nullable = false,
): string[] {
  const parts = typeParts(spec, schema);
  if (
    format &&
    schema.format &&
    (format === "any" || semanticFormats.has(schema.format))
  ) {
    parts[parts.length - 1] += ` (${schema.format})`;
  }
  if ((nullable || isNullable(schema)) && !parts.includes("null")) {
    parts.push("null");
  }
  return parts;
}

/** The label for an array's items or a map's values, without a format. */
function elementLabel(spec: OpenAPISpec, schema: Schema | Reference): string {
  return labelParts(spec, normalize(spec, schema), false).join("|");
}

/**
 * The type label for a field: the type, its format when the format says
 * something about the value (or any format, with `anyFormat`), and `|null`
 * when the schema or `nullable` allows null.
 */
export function formatTypeString(
  spec: OpenAPISpec,
  schema: Schema,
  anyFormat = false,
  nullable = false,
): string {
  return labelParts(spec, schema, anyFormat ? "any" : true, nullable).join("|");
}

function formatValue(value: unknown): string {
  if (value === null) return "null";
  // Quoted, because an empty code span renders as nothing at all.
  if (typeof value === "string") return value === "" ? '""' : value;
  return JSON.stringify(value);
}
