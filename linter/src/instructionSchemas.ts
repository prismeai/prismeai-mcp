import SPEC from '../instructions.json' with { type: 'json' };

export type JsonSchema = Record<string, unknown>;

/**
 * Schemas of the instruction arguments that strict mode checks:
 *
 * 1. instructions.json, generated from the platform spec (`npm run build:instructions`);
 * 2. RUNTIME_EXTENSIONS, what the runtime accepts beyond the spec;
 * 3. unknown arguments are refused, and any value the runtime interpolates may be a
 *    {{variable}} or a {% expression %}.
 *
 * To sync with the platform: regenerate instructions.json, then review RUNTIME_EXTENSIONS
 * against the files named in its comments. Nothing else is maintained by hand.
 */

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));

function properties(schema: JsonSchema): Record<string, JsonSchema> {
  return (schema.properties ??= {}) as Record<string, JsonSchema>;
}

/** The dispatcher stores the result of any instruction in `output` (instructions/index.ts). */
function acceptOutput(schema: JsonSchema): void {
  properties(schema).output ??= {
    type: 'string',
    description: 'Name of the variable which will hold the result',
  };
}

/**
 * What the runtime (prisme.ai services/runtime/src/services/runtime/automations) accepts
 * beyond the spec. Each entry names the code that makes it true.
 */
const RUNTIME_EXTENSIONS: Record<string, (schema: JsonSchema) => void> = {
  // instructions/index.ts: these four return a result, like the ones the spec gives an output
  emit: acceptOutput,
  auth: acceptOutput,
  createUserTopic: acceptOutput,
  joinUserTopic: acceptOutput,

  // instructions/wait.ts: `wait.oneOf || []`, a wait with only a timeout is a delay
  wait: (schema) => {
    delete schema.required;
  },

  // instructions/conditions.ts: no branch runs when nothing matches and there is no default
  conditions: (schema) => {
    delete schema.required;
    delete schema.minProperties;
  },

  // instructions/repeat.ts: `on` and `until` combine freely, and `on` is read after
  // interpolation, as a list or an object
  repeat: (schema) => {
    const variants = schema.oneOf as JsonSchema[];
    delete schema.oneOf;
    schema.properties = Object.assign({}, ...variants.map((variant) => variant.properties));
    properties(schema).on = { type: ['string', 'array', 'object'] };
    schema.required = ['do'];
    schema.anyOf = [{ required: ['on'] }, { required: ['until'] }];
  },

  // automations/index.ts: a comment is never read, whatever it holds
  comment: (schema) => {
    delete schema.type;
  },

  fetch: (schema) => {
    const { method, query, stream } = properties(schema);
    // instructions/fetch/index.ts: `(method || 'GET').toUpperCase()`, handed to the HTTP client
    // as is. Workspaces use WebDAV methods (MKCOL, MOVE…), so only the shape is checked.
    delete method.enum;
    method.pattern = '^[A-Za-z]+$';
    method['x-expected'] = 'an HTTP method name (get, post, put, patch, delete…)';
    // instructions/fetch/index.ts: each value goes through URLSearchParams.append, a list is repeated
    query.additionalProperties = true;
    // instructions/fetch/processSseStream.ts: without `stream.event`, chunks go to the output variable
    delete stream.required;
  },
};

/** A string holding a {{variable}} or a {% expression %}: its value is only known at runtime. */
const INTERPOLATED = {
  type: 'string',
  pattern: '\\{\\{[\\s\\S]*\\}\\}|\\{%[\\s\\S]*%\\}',
};

/**
 * Instructions whose arguments the runtime does not interpolate as a whole
 * (interpolateInstruction in automations/index.ts): they hold nested instructions or plain text.
 */
const NOT_INTERPOLATED = new Set(['conditions', 'all', 'comment']);

/**
 * Let every value be given by interpolation, whatever its declared type or enum.
 * Nested instruction lists are skipped: the runtime interpolates them one instruction at a time.
 */
function acceptInterpolation(schema: JsonSchema): JsonSchema {
  if (schema['x-instructionList']) return schema;
  return { if: INTERPOLATED, else: acceptInterpolationInside(schema) };
}

function acceptInterpolationInside(schema: JsonSchema): JsonSchema {
  const result: JsonSchema = { ...schema };
  if (schema.properties) {
    result.properties = Object.fromEntries(
      Object.entries(schema.properties as Record<string, JsonSchema>).map(([key, value]) => [
        key,
        acceptInterpolation(value),
      ])
    );
  }
  for (const key of ['items', 'additionalProperties']) {
    const value = schema[key];
    if (value && typeof value === 'object') result[key] = acceptInterpolation(value as JsonSchema);
  }
  // Variants describe the same value as their parent: it is already wrapped
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    if (Array.isArray(schema[key])) {
      result[key] = (schema[key] as JsonSchema[]).map(acceptInterpolationInside);
    }
  }
  return result;
}

/** Refuse unknown arguments, at the first level only: nested objects are often free-form. */
function refuseUnknownArguments(schema: JsonSchema): void {
  if (schema.properties && !('additionalProperties' in schema)) {
    schema.additionalProperties = false;
  }
}

function buildSchema(name: string, spec: JsonSchema): JsonSchema {
  const schema = clone(spec);
  RUNTIME_EXTENSIONS[name]?.(schema);
  refuseUnknownArguments(schema);
  return NOT_INTERPOLATED.has(name) ? schema : acceptInterpolation(schema);
}

/** Where the bundled spec schemas come from. */
export const INSTRUCTIONS_SOURCE: string = SPEC.$source;

/** Instruction name -> schema of its arguments. */
export const INSTRUCTION_SCHEMAS: Record<string, JsonSchema> = Object.fromEntries(
  Object.entries(SPEC.instructions as Record<string, JsonSchema>).map(([name, spec]) => [
    name,
    buildSchema(name, spec),
  ])
);
