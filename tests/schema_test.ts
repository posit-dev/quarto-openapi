import { test } from "node:test";
import {
  assert,
  assertFalse,
  assertEquals,
  assertStringIncludes,
} from "./assert.ts";
import { renderSchema } from "../_extensions/quarto-openapi/lib/schema.ts";
import type { OpenAPISpec, Schema } from "../_extensions/quarto-openapi/lib/types.ts";

function specWithSchemas(
  schemas: Record<string, Schema> = {},
): OpenAPISpec {
  return {
    openapi: "3.0.3",
    info: { title: "Test", version: "1.0.0" },
    paths: {},
    components: { schemas },
  };
}

function rendered(spec: OpenAPISpec, schema: Schema): string {
  return renderSchema(spec, schema).join("\n");
}

/** A `$ref` to a schema in `components.schemas`. */
function ref(name: string): Schema {
  return { $ref: `#/components/schemas/${name}` } as unknown as Schema;
}

/** How many times `text` appears in `output`. */
function countOf(output: string, text: string): number {
  return output.split(text).length - 1;
}

test("renderSchema: simple object produces a table with properties", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      name: { type: "string", description: "The name" },
      age: { type: "integer", description: "Age in years" },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`name`");
  assertStringIncludes(output, "`string`");
  assertStringIncludes(output, "The name");
  assertStringIncludes(output, "`age`");
  assertStringIncludes(output, "`integer`");
  assertStringIncludes(output, "Age in years");
  // List table markers
  assertStringIncludes(output, '::: {.list-table header-rows="1"');
});

test("renderSchema: nested object flattens with dotted names", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      owner: {
        type: "object",
        description: "The owner",
        properties: {
          name: { type: "string" },
        },
      },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`owner`");
  assertStringIncludes(output, "`owner.name`");
});

test("renderSchema: array of objects expands item properties", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "array",
    items: {
      type: "object",
      properties: {
        id: { type: "string" },
      },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "Array of objects");
  assertStringIncludes(output, "`id`");
});

test("renderSchema: allOf merges properties from multiple schemas", () => {
  const spec = specWithSchemas({
    Base: {
      type: "object",
      properties: {
        guid: { type: "string" },
      },
    },
  });

  const schema: Schema = {
    allOf: [
      { $ref: "#/components/schemas/Base" } as unknown as Schema,
      {
        type: "object",
        properties: {
          name: { type: "string" },
        },
      },
    ],
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`guid`");
  assertStringIncludes(output, "`name`");
});

test("renderSchema: property attributes rendered in description", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    required: ["id"],
    properties: {
      id: {
        type: "string",
        readOnly: true,
        description: "Unique identifier",
      },
      score: {
        type: "integer",
        minimum: 0,
        maximum: 100,
        default: 50,
      },
      status: {
        type: "string",
        enum: ["active", "inactive"],
      },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "Required");
  assertStringIncludes(output, "Read-only");
  assertStringIncludes(output, "Minimum: `0`");
  assertStringIncludes(output, "Maximum: `100`");
  assertStringIncludes(output, "Default: `50`");
  assertStringIncludes(output, "`active`");
  assertStringIncludes(output, "`inactive`");
});

test("renderSchema: $ref in properties resolves correctly", () => {
  const spec = specWithSchemas({
    Tag: {
      type: "object",
      properties: {
        label: { type: "string" },
      },
    },
  });

  const schema: Schema = {
    type: "object",
    properties: {
      tag: { $ref: "#/components/schemas/Tag" } as unknown as Schema,
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`tag`");
  assertStringIncludes(output, "`tag.label`");
});

test("renderSchema: nested field uses CSS class instead of leading spaces", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      owner: {
        type: "object",
        description: "The owner",
        properties: {
          name: { type: "string" },
        },
      },
    },
  };

  const output = rendered(spec, schema);

  // Nested field should use span class for indentation, not leading spaces
  assertStringIncludes(output, "[`owner.name`]{.schema-nest-1}");
  // Should NOT have leading-space indentation before the backtick
  assert(!output.includes("  `owner.name`"), "should not use space indentation");
});

test("renderSchema: top-level fields have no span wrapper", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      name: { type: "string" },
    },
  };

  const output = rendered(spec, schema);

  // Top-level field should be plain backtick-quoted, not wrapped in a span
  assertStringIncludes(output, "* * `name`");
  assert(!output.includes("{.schema-nest"), "top-level fields should not have nesting class");
});

test("renderSchema: deeper nesting increments class number", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      a: {
        type: "object",
        properties: {
          b: {
            type: "object",
            properties: {
              c: { type: "string" },
            },
          },
        },
      },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "[`a.b`]{.schema-nest-1}");
  assertStringIncludes(output, "[`a.b.c`]{.schema-nest-2}");
});

test("renderSchema: nullable type shows type|null", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      email: { type: "string", nullable: true },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "string|null");
});

test("renderSchema: numeric formats like int32 and double are suppressed", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      count: { type: "integer", format: "int32" },
      bigCount: { type: "integer", format: "int64" },
      score: { type: "number", format: "double" },
      ratio: { type: "number", format: "float" },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`integer`");
  assertStringIncludes(output, "`number`");
  assert(!output.includes("int32"), "int32 should be suppressed");
  assert(!output.includes("int64"), "int64 should be suppressed");
  assert(!output.includes("double"), "double should be suppressed");
  assert(!output.includes("float"), "float should be suppressed");
});

test("renderSchema: semantic formats like date-time and uuid are shown", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      created: { type: "string", format: "date-time" },
      id: { type: "string", format: "uuid" },
      website: { type: "string", format: "uri" },
      contact: { type: "string", format: "email" },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "string (date-time)");
  assertStringIncludes(output, "string (uuid)");
  assertStringIncludes(output, "string (uri)");
  assertStringIncludes(output, "string (email)");
});

test("renderSchema: nullable with suppressed format renders type|null without parens", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      count: { type: "integer", format: "int64", nullable: true },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`integer|null`");
  assert(!output.includes("int64"), "int64 should be suppressed even when nullable");
});

test("flattenProperties: $ref-valued map renders map row and recurses into value", () => {
  const spec = specWithSchemas({
    WindowCounts: {
      type: "object",
      properties: { total: { type: "integer", description: "Total" } },
    },
  });
  const schema: Schema = {
    type: "object",
    properties: {
      windows: {
        type: "object",
        description: "Counts by window",
        additionalProperties: { $ref: "#/components/schemas/WindowCounts" },
      },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`windows`");
  assertStringIncludes(output, "map[string, WindowCounts]");
  assertStringIncludes(output, "Counts by window");
  // recurses into the value schema's properties
  assertStringIncludes(output, "windows{}.total");
  assertStringIncludes(output, "Total");
});

test("flattenProperties: primitive-valued map renders typed map row", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      flags: { type: "object", additionalProperties: { type: "boolean" } },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`flags`");
  assertStringIncludes(output, "map[string, boolean]");
});

test("flattenProperties: any-valued map renders map[string, any]", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: {
      config: { type: "object", additionalProperties: true },
    },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "`config`");
  assertStringIncludes(output, "map[string, any]");
});

test("renderSchema: top-level $ref map renders 'Map of' and the value table", () => {
  const spec = specWithSchemas({
    WindowCounts: {
      type: "object",
      properties: { total: { type: "integer", description: "Total" } },
    },
  });
  const schema: Schema = {
    type: "object",
    additionalProperties: { $ref: "#/components/schemas/WindowCounts" },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "Map of string to object");
  assertStringIncludes(output, "`total`");
  assertStringIncludes(output, "Total");
});

test("renderSchema: top-level primitive map renders 'Map of string to <type>'", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    additionalProperties: { type: "string" },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "Map of string to string");
});

test("renderSchema: top-level any map renders 'Map of string to any'", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    additionalProperties: true,
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, "Map of string to any");
});

test("renderSchema: an empty-string default renders as a visible empty string", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: { prefix: { type: "string", default: "" } },
  };

  const output = rendered(spec, schema);

  // An empty code span would render as nothing at all
  assertStringIncludes(output, 'Default: `""`');
});

test("renderSchema: enum values go through the same formatter as defaults", () => {
  const spec = specWithSchemas();
  const schema: Schema = {
    type: "object",
    properties: { mode: { type: "string", enum: ["", "fast", null] } },
  };

  const output = rendered(spec, schema);

  assertStringIncludes(output, 'Enum: `""`, `fast`, `null`');
});

test("renderSchema: a nullable reference is typed and expanded", () => {
  const spec = specWithSchemas({
    Source: {
      type: "object",
      required: ["choice"],
      properties: {
        choice: { type: "string", enum: ["git", "none"] },
        gitUrl: { type: "string" },
      },
    },
    Values: {
      type: "object",
      required: ["source"],
      properties: {
        source: {
          description: "Where the source lives.",
          anyOf: [
            { $ref: "#/components/schemas/Source" } as unknown as Schema,
            { nullable: true },
          ],
        },
      },
    },
  });
  // Through a $ref, as request and response bodies usually are: every
  // nested $ref is expanded before the table is built.
  const output = rendered(
    spec,
    { $ref: "#/components/schemas/Values" } as unknown as Schema,
  );

  assertStringIncludes(
    output,
    "* * `source`\n\n  * `object|null`\n\n  * Where the source lives.\n\n    Required.",
  );
  assertStringIncludes(output, "* * [`source.choice`]{.schema-nest-1}");
  assertStringIncludes(output, "* * [`source.gitUrl`]{.schema-nest-1}");
  assertFalse(output.includes("unknown"), output);
});

test("renderSchema: alternatives are joined with |", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      id: { anyOf: [{ type: "string" }, { type: "integer" }] },
      label: { oneOf: [{ type: "string" }, { nullable: true }] },
      pet: {
        oneOf: [
          { type: "object", properties: { purrs: { type: "boolean" } } },
          { type: "object", properties: { barks: { type: "boolean" } } },
        ],
      },
    },
  });

  assertStringIncludes(output, "* * `id`\n  * `string|integer`");
  assertStringIncludes(output, "* * `label`\n  * `string|null`");
  assertStringIncludes(output, "* * `pet`\n  * `object`");
  // Neither alternative is listed as if it were the only one.
  assertFalse(output.includes("pet.purrs"), output);
});

test("renderSchema: a schema with no type constraint is any", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: { value: { description: "Any JSON value." } },
  });
  assertStringIncludes(output, "* * `value`\n  * `any`");
});

test("renderSchema: a recursive nullable reference ends at the cycle", () => {
  const spec = specWithSchemas({
    Expr: {
      type: "object",
      properties: {
        operator: { type: "string" },
        operands: {
          type: "array",
          items: { $ref: "#/components/schemas/Expr" } as unknown as Schema,
        },
      },
    },
    Field: {
      type: "object",
      properties: {
        visible: {
          anyOf: [
            { $ref: "#/components/schemas/Expr" } as unknown as Schema,
            { nullable: true },
          ],
        },
      },
    },
  });
  const output = rendered(
    spec,
    { $ref: "#/components/schemas/Field" } as unknown as Schema,
  );

  assertStringIncludes(output, "* * `visible`\n  * `object|null`");
  assertStringIncludes(output, "[`visible.operator`]{.schema-nest-1}");
  // The cycle ends where the reference repeats, named by the schema.
  assertStringIncludes(
    output,
    "* * [`visible.operands`]{.schema-nest-1}\n  * `[Expr]`",
  );
});

test("renderSchema: allOf around a primitive keeps its type and enum", () => {
  const spec = specWithSchemas({
    Status: { type: "string", enum: ["on", "off"] },
  });
  const output = rendered(spec, {
    type: "object",
    required: ["status"],
    properties: {
      status: {
        description: "Current status.",
        allOf: [{ $ref: "#/components/schemas/Status" } as unknown as Schema],
      },
    },
  });

  assertStringIncludes(output, "* * `status`\n\n  * `string`");
  assertStringIncludes(output, "Current status.\n\n    Required. Enum: `on`, `off`.");
});

test("renderSchema: object rows carry attributes and nullability", () => {
  const spec = specWithSchemas({
    Owner: { type: "object", properties: { guid: { type: "string" } } },
  });
  const owner = { $ref: "#/components/schemas/Owner" } as unknown as Schema;
  const output = rendered(spec, {
    type: "object",
    required: ["owner"],
    properties: {
      owner,
      backup: { allOf: [owner], nullable: true },
    },
  });

  assertStringIncludes(output, "* * `owner`\n  * `object`\n  * Required.");
  assertStringIncludes(output, "* * `backup`\n  * `object|null`");
  assertStringIncludes(output, "[`backup.guid`]{.schema-nest-1}");
});

test("renderSchema: alternative members contribute their own null", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      id: { anyOf: [{ type: "string", nullable: true }, { type: "integer" }] },
      tags: {
        anyOf: [{ type: "array", items: { type: "string" } }, { nullable: true }],
      },
      counts: {
        type: "object",
        additionalProperties: { anyOf: [{ type: "string" }, { type: "integer" }] },
      },
    },
  });

  assertStringIncludes(output, "* * `id`\n  * `string|null|integer`");
  assertStringIncludes(output, "* * `tags`\n  * `[string]|null`");
  assertStringIncludes(output, "* * `counts`\n  * `map[string, string|integer]`");
});

test("renderSchema: a nullable array of references lists the item fields", () => {
  const spec = specWithSchemas({
    Tag: { type: "object", properties: { label: { type: "string" } } },
  });
  const output = rendered(spec, {
    type: "object",
    properties: {
      tags: {
        anyOf: [
          {
            type: "array",
            items: { $ref: "#/components/schemas/Tag" } as unknown as Schema,
          },
          { nullable: true },
        ],
      },
    },
  });

  assertStringIncludes(output, "* * `tags`\n  * `[object]|null`");
  assertStringIncludes(output, "[`tags[].label`]{.schema-nest-1}");
});

test("renderSchema: a top-level oneOf renders each alternative", () => {
  const spec = specWithSchemas({
    Cat: { type: "object", properties: { purrs: { type: "boolean" } } },
    Dog: { type: "object", properties: { barks: { type: "boolean" } } },
  });
  const output = rendered(spec, {
    oneOf: [
      { $ref: "#/components/schemas/Cat" } as unknown as Schema,
      { $ref: "#/components/schemas/Dog" } as unknown as Schema,
      { nullable: true },
    ],
  });

  const purrs = output.indexOf("`purrs`");
  const or = output.indexOf("\nOr:\n");
  const barks = output.indexOf("`barks`");
  assert(purrs > 0 && or > purrs && barks > or, output);
  assertStringIncludes(output, "Or `null`.");
});

test("renderSchema: an OpenAPI 3.1 type array with null shows type|null", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      email: { type: ["string", "null"] },
      id: { type: ["string", "integer", "null"] },
      tags: { type: ["array", "null"], items: { type: "string" } },
    },
  });

  assertStringIncludes(output, "* * `email`\n  * `string|null`");
  assertStringIncludes(output, "* * `id`\n  * `string|integer|null`");
  assertStringIncludes(output, "* * `tags`\n  * `[string]|null`");
});

test("renderSchema: an OpenAPI 3.1 type array keeps its format before |null", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      created: { type: ["string", "null"], format: "date-time" },
      count: { type: ["integer", "null"], format: "int64" },
    },
  });

  assertStringIncludes(output, "* * `created`\n  * `string (date-time)|null`");
  assertStringIncludes(output, "* * `count`\n  * `integer|null`");
  assertFalse(output.includes("int64"), output);
});

test("renderSchema: an OpenAPI 3.1 nullable object type lists its properties", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      owner: {
        type: ["object", "null"],
        properties: { guid: { type: "string" } },
      },
    },
  });

  assertStringIncludes(output, "* * `owner`\n  * `object|null`");
  assertStringIncludes(output, "[`owner.guid`]{.schema-nest-1}");
});

test("renderSchema: a { type: \"null\" } alternative makes a reference nullable", () => {
  const spec = specWithSchemas({
    Source: {
      type: "object",
      properties: { gitUrl: { type: "string" } },
    },
  });
  const output = rendered(spec, {
    type: "object",
    properties: {
      source: {
        anyOf: [
          ref("Source"),
          { type: "null" },
        ],
      },
      label: { oneOf: [{ type: "string" }, { type: "null" }] },
    },
  });

  assertStringIncludes(output, "* * `source`\n  * `object|null`");
  assertStringIncludes(output, "[`source.gitUrl`]{.schema-nest-1}");
  assertStringIncludes(output, "* * `label`\n  * `string|null`");
});

test("renderSchema: a top-level { type: \"null\" } alternative reads Or `null`", () => {
  const spec = specWithSchemas({
    Cat: { type: "object", properties: { purrs: { type: "boolean" } } },
  });
  const output = rendered(spec, {
    oneOf: [
      ref("Cat"),
      { type: "null" },
    ],
  });

  assertStringIncludes(output, "`purrs`");
  assertStringIncludes(output, "Or `null`.");
});

test("renderSchema: OpenAPI 3.0 and 3.1 null forms render the same", () => {
  const spec = specWithSchemas({
    Tag: { type: "object", properties: { label: { type: "string" } } },
  });
  const tag = ref("Tag");
  const v30: Schema = {
    type: "object",
    properties: {
      name: { type: "string", nullable: true },
      created: { type: "string", format: "date-time", nullable: true },
      tag: { anyOf: [tag, { nullable: true }] },
      tags: { anyOf: [{ type: "array", items: tag }, { nullable: true }] },
      id: { anyOf: [{ type: "string", nullable: true }, { type: "integer" }] },
    },
  };
  const v31: Schema = {
    type: "object",
    properties: {
      name: { type: ["string", "null"] },
      created: { type: ["string", "null"], format: "date-time" },
      tag: { anyOf: [tag, { type: "null" }] },
      tags: { anyOf: [{ type: "array", items: tag }, { type: "null" }] },
      id: { anyOf: [{ type: ["string", "null"] }, { type: "integer" }] },
    },
  };

  const output = rendered(spec, v30);
  assertEquals(rendered(spec, v31), output);
  assertStringIncludes(output, "* * `name`\n  * `string|null`");
  assertStringIncludes(output, "* * `created`\n  * `string (date-time)|null`");
  assertStringIncludes(output, "* * `tag`\n  * `object|null`");
  assertStringIncludes(output, "* * `tags`\n  * `[object]|null`");
  assertStringIncludes(output, "* * `id`\n  * `string|null|integer`");
});

test("renderSchema: nullable array items and map values keep their null", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      list: { type: ["array", "null"], items: { type: "string" } },
      entries: { type: "array", items: { type: ["string", "null"] } },
      both: { type: ["array", "null"], items: { type: ["string", "null"] } },
      legacy: { type: "array", items: { type: "string", nullable: true } },
      labels: { type: "object", additionalProperties: { type: ["string", "null"] } },
    },
  });

  assertStringIncludes(output, "* * `list`\n  * `[string]|null`");
  assertStringIncludes(output, "* * `entries`\n  * `[string|null]`");
  assertStringIncludes(output, "* * `both`\n  * `[string|null]|null`");
  assertStringIncludes(output, "* * `legacy`\n  * `[string|null]`");
  assertStringIncludes(output, "* * `labels`\n  * `map[string, string|null]`");
});

test("renderSchema: a nullable body says it can be null", () => {
  const spec = specWithSchemas();
  assertEquals(rendered(spec, { type: ["string", "null"] }), "string|null");
  assertEquals(rendered(spec, { type: "string", nullable: true }), "string|null");
  assertEquals(
    rendered(spec, { type: ["array", "null"], items: { type: "string" } }),
    "Array of string\n\nOr `null`.",
  );
  assertEquals(
    rendered(spec, { type: "array", items: { type: ["string", "null"] } }),
    "Array of string|null",
  );
  assertEquals(
    rendered(spec, { type: "object", additionalProperties: { type: ["integer", "null"] } }),
    "Map of string to integer|null",
  );

  const object = rendered(spec, {
    type: ["object", "null"],
    properties: { guid: { type: "string" } },
  });
  assertStringIncludes(object, "`guid`");
  assert(object.endsWith("\n\nOr `null`."), object);
});

test("renderSchema: a nullable object in an array or map is not read as a nullable body", () => {
  const spec = specWithSchemas();
  const item: Schema = { type: ["object", "null"], properties: { guid: { type: "string" } } };

  const array = rendered(spec, { type: "array", items: item });
  assert(array.startsWith("Array of objects or `null`:"), array);
  assertFalse(array.includes("Or `null`."), array);

  const map = rendered(spec, { type: "object", additionalProperties: item });
  assert(map.startsWith("Map of string to object or `null`:"), map);
  assertFalse(map.includes("Or `null`."), map);
});

test("renderSchema: an explicit null type is not overridden by its alternatives", () => {
  const spec = specWithSchemas();
  const onlyNull: Schema = {
    type: "null",
    anyOf: [{ type: ["string", "null"] }, { type: "integer" }],
  };

  assertEquals(rendered(spec, onlyNull), "null");
  assertEquals(rendered(spec, { type: "array", items: onlyNull }), "Array of null");
});

test("renderSchema: a nullable reference to a nullable object says Or `null` once", () => {
  const spec = specWithSchemas({
    Obj30: { type: "object", nullable: true, properties: { a: { type: "string" } } },
    Obj31: { type: ["object", "null"], properties: { a: { type: "string" } } },
  });

  const v30 = rendered(spec, { anyOf: [ref("Obj30"), { nullable: true }] });
  const v31 = rendered(spec, { anyOf: [ref("Obj31"), { type: "null" }] });

  assertEquals(v31, v30);
  assertStringIncludes(v30, "`a`");
  assertEquals(countOf(v30, "Or `null`."), 1, v30);
});

test("renderSchema: items written as anyOf with null read like nullable items", () => {
  const spec = specWithSchemas({
    Obj: { type: "object", properties: { a: { type: "string" } } },
  });
  const nullableObj = {
    anyOf: [
      ref("Obj"),
      { type: "null" },
    ],
  } as Schema;

  const array = rendered(spec, { type: "array", items: nullableObj });
  assertStringIncludes(array, "Array of objects or `null`:");
  assertStringIncludes(array, "`a`");
  assertFalse(array.includes("Or `null`."), array);

  const nullableArray = rendered(spec, { type: ["array", "null"], items: nullableObj });
  assertStringIncludes(nullableArray, "Array of objects or `null`:");
  assertEquals(countOf(nullableArray, "Or `null`."), 1, nullableArray);

  const map = rendered(spec, { type: "object", additionalProperties: nullableObj });
  assertStringIncludes(map, "Map of string to object or `null`:");
  assertStringIncludes(map, "`a`");
  assertFalse(map.includes("Or `null`."), map);

  const strings = rendered(spec, {
    type: "array",
    items: { anyOf: [{ type: "string" }, { type: "null" }] },
  });
  assertEquals(strings, "Array of string|null");
});

test("renderSchema: a nullable reference in anyOf keeps its null in the label", () => {
  const spec = specWithSchemas({
    NStr30: { type: "string", nullable: true },
    NStr31: { type: ["string", "null"] },
  });

  const output = rendered(spec, {
    type: "object",
    properties: {
      v30: { anyOf: [ref("NStr30"), { type: "integer" }] },
      v31: { anyOf: [ref("NStr31"), { type: "integer" }] },
    },
  });

  assertStringIncludes(output, "* * `v30`\n  * `string|null|integer`");
  assertStringIncludes(output, "* * `v31`\n  * `string|null|integer`");
});

test("renderSchema: nested nullable alternatives name null once", () => {
  const spec = specWithSchemas({
    Obj: { type: "object", properties: { a: { type: "string" } } },
    MaybeObj: {
      anyOf: [
        ref("Obj"),
        { type: "null" },
      ],
    },
  });
  const maybe = ref("MaybeObj");
  const twice: Schema = { anyOf: [maybe, { type: "null" }] };

  const output = rendered(spec, {
    type: "object",
    properties: {
      ref: twice,
      inline: {
        anyOf: [{ anyOf: [{ type: "string" }, { type: "null" }] }, { type: "null" }],
      },
    },
  });
  assertStringIncludes(output, "* * `ref`\n  * `object|null`");
  assertStringIncludes(output, "* * `inline`\n  * `string|null`");

  const body = rendered(spec, twice);
  assertEquals(countOf(body, "Or `null`."), 1, body);
});

test("renderSchema: a null type with items still renders as null", () => {
  const schema: Schema = { type: "null", items: { type: "string" } };
  assertEquals(rendered(specWithSchemas(), schema), "null");
  assertStringIncludes(
    rendered(specWithSchemas(), { type: "object", properties: { f: schema } }),
    "* * `f`\n  * `null`",
  );
});

test("renderSchema: nullable items that are a union of several types say Or `null`", () => {
  const output = rendered(specWithSchemas(), {
    type: "array",
    items: {
      anyOf: [{ anyOf: [{ type: "string" }, { type: "integer" }] }, { type: "null" }],
    },
  });
  assertStringIncludes(output, "Array of:");
  assertStringIncludes(output, "integer");
  assertEquals(countOf(output, "Or `null`."), 1, output);
});

test("renderSchema: alternatives say Or `null` once, after the last alternative", () => {
  const spec = specWithSchemas({
    Obj: { type: "object", properties: { a: { type: "string" } } },
    MaybeObj: {
      anyOf: [
        ref("Obj"),
        { type: "null" },
      ],
    },
  });
  const maybe = ref("MaybeObj");

  const withNull = rendered(spec, { anyOf: [maybe, { type: "string" }, { type: "null" }] });
  const without = rendered(spec, { anyOf: [maybe, { type: "string" }] });

  assertEquals(without, withNull);
  assertEquals(countOf(withNull, "Or `null`."), 1, withNull);
  assert(withNull.endsWith("Or `null`."), withNull);
});

test("renderSchema: an outer null is kept after an array whose items may be null", () => {
  const items: Schema = {
    type: "array",
    items: { anyOf: [{ type: "string" }, { type: "integer" }, { type: "null" }] },
  };
  const spec = specWithSchemas();
  assert(
    rendered(spec, { anyOf: [{ type: "string" }, items, { type: "null" }] }) !==
      rendered(spec, { anyOf: [{ type: "string" }, items] }),
  );
});

test("renderSchema: a single-member anyOf without null is not read as nullable", () => {
  const spec = specWithSchemas({
    Obj: { type: "object", properties: { a: { type: "string" } } },
  });
  const obj = { anyOf: [ref("Obj")] };

  assertStringIncludes(rendered(spec, { type: "array", items: obj }), "Array of:");
  assertEquals(
    rendered(spec, { type: "object", additionalProperties: obj }),
    "Map of string to object",
  );
});

test("renderSchema: a nullable alternative keeps its format in the label", () => {
  const output = rendered(specWithSchemas(), {
    type: "object",
    properties: {
      at: { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] },
    },
  });
  assertStringIncludes(output, "* * `at`\n  * `string (date-time)|null`");
});

test("renderSchema: a nullable primitive renders type|null in every form", () => {
  const spec = specWithSchemas({ Str: { type: "string", format: "date-time" } });
  const forms: Schema[] = [
    { type: ["string", "null"], format: "date-time" },
    { type: "string", format: "date-time", nullable: true },
    { anyOf: [{ type: "string", format: "date-time" }, { type: "null" }] },
    { anyOf: [ref("Str"), { nullable: true }] },
  ];
  for (const form of forms) {
    assertEquals(rendered(spec, form), "string (date-time)|null");
  }
  assertEquals(
    rendered(spec, {
      anyOf: [{ anyOf: [{ type: "string" }, { type: "null" }] }, { type: "integer" }],
    }),
    "string|null\n\nOr:\n\ninteger",
  );
});

test("renderSchema: a nullable choice of several types says Or `null`", () => {
  const output = rendered(specWithSchemas(), {
    nullable: true,
    anyOf: [{ type: "string" }, { type: "integer" }],
  });
  assertEquals(output, "string\n\nOr:\n\ninteger\n\nOr `null`.");
});
