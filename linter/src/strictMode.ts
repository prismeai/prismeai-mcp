import AjvDefault from 'ajv';
import type { ValidateFunction, ErrorObject } from 'ajv';
import { traverseInstructions } from './instructionTraversal.js';
import { INSTRUCTION_SCHEMAS } from './instructionSchemas.js';
import type { JsonSchema } from './instructionSchemas.js';

// Handle ESM/CJS interop - Ajv exports default as CommonJS
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const Ajv = (AjvDefault as any).default || AjvDefault;
// `verbose` gives each error the schema it comes from, used to word the messages
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const ajv = new Ajv({ allErrors: true, strict: false, verbose: true }) as any;

/**
 * Validators of the arguments of each instruction, compiled once at module load.
 */
const instructionValidators: Record<string, ValidateFunction> = {};
for (const [name, schema] of Object.entries(INSTRUCTION_SCHEMAS)) {
  instructionValidators[name] = ajv.compile(schema);
}

type VerboseError = ErrorObject & { schema?: unknown; parentSchema?: JsonSchema };

const isInside = (error: ErrorObject, parent: ErrorObject) =>
  error.schemaPath.startsWith(`${parent.schemaPath}/`);

/** `/oneOf/0/event` under `wait` -> `wait.oneOf[0].event` */
function label(instruction: string, instancePath: string): string {
  return instancePath
    .split('/')
    .slice(1)
    .reduce((path, segment) => (/^\d+$/.test(segment) ? `${path}[${segment}]` : `${path}.${segment}`), instruction);
}

/**
 * Reduce the errors of a `oneOf` / `anyOf` to the ones worth reading: Ajv reports one error
 * per variant plus one for the keyword itself.
 */
function collapseVariants(errors: VerboseError[]): VerboseError[] {
  let result = errors;
  for (const error of errors) {
    if (error.keyword !== 'oneOf' && error.keyword !== 'anyOf') continue;
    const variants = (error.schema as JsonSchema[]) ?? [];
    const inside = result.filter((other) => isInside(other, error));
    const deeper = inside.filter((other) => other.instancePath !== error.instancePath);

    if (variants.every((variant) => Object.keys(variant).join() === 'required')) {
      // "one of these arguments is needed"
      const names = variants.flatMap((variant) => variant.required as string[]);
      error.message = `needs at least one of: ${names.join(', ')}`;
      result = result.filter((other) => !inside.includes(other));
    } else if (deeper.length > 0) {
      // One variant matched the shape and failed further down: that is the error to show
      result = result.filter((other) => other !== error && (!inside.includes(other) || deeper.includes(other)));
    } else {
      const types = variants.map((variant) => variant.type).filter(Boolean);
      if (types.length === variants.length) error.message = `must be ${types.join(' or ')}`;
      result = result.filter((other) => !inside.includes(other));
    }
  }
  return result;
}

/** A message that names the instruction and the argument, since callers often only show the message. */
function describe(error: VerboseError, instruction: string): string {
  const where = `'${label(instruction, error.instancePath)}'`;
  switch (error.keyword) {
    case 'additionalProperties': {
      const known = Object.keys(error.parentSchema?.properties ?? {});
      return `Unknown argument '${error.params.additionalProperty}' on ${where}. Known arguments: ${known.join(', ')}.`;
    }
    case 'required':
      return `Missing required argument '${error.params.missingProperty}' on ${where}.`;
    case 'enum':
      return `${where} must be one of: ${error.params.allowedValues.join(', ')}.`;
    case 'pattern':
      if (error.parentSchema?.['x-expected']) {
        return `${where} must be ${error.parentSchema['x-expected']}.`;
      }
      break;
    case 'type':
      return `${where} must be ${[error.params.type].flat().join(' or ')}.`;
  }
  return `${where} ${error.message}.`;
}

function toStrictErrors(errors: VerboseError[], instruction: string, path: string): ErrorObject[] {
  // `if` only reports that the value is not interpolated: the `else` errors say what is wrong
  const relevant = collapseVariants(errors.filter((error) => error.keyword !== 'if'));
  const seen = new Set<string>();
  const result: ErrorObject[] = [];

  for (const error of relevant) {
    const strictError = {
      keyword: error.keyword,
      instancePath: `${path}/${instruction}${error.instancePath}`,
      schemaPath: error.schemaPath,
      params: error.params,
      message: describe(error, instruction),
    } as ErrorObject;
    const key = `${strictError.instancePath} ${strictError.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(strictError);
    }
  }
  return result;
}

/**
 * Validates instruction arguments in strict mode using JSON Schema validation.
 * Checks nested properties, types, required fields, and enum values.
 * Returns errors in AJV ErrorObject format, with messages naming the offending argument.
 */
export function validateStrictMode(automation: unknown): ErrorObject[] {
  const errors: ErrorObject[] = [];

  if (!automation || typeof automation !== 'object') {
    return errors;
  }

  traverseInstructions(automation as { do?: unknown[] }, (instruction, path) => {
    // Any other key calls an automation or an app instruction (e.g. "Collection.find"):
    // their arguments are not validated by strict mode
    const instructionType = Object.keys(instruction).find((key) => key in instructionValidators);
    if (!instructionType) {
      return;
    }

    const validator = instructionValidators[instructionType];
    if (!validator(instruction[instructionType]) && validator.errors) {
      errors.push(...toStrictErrors(validator.errors, instructionType, path));
    }
  });

  return errors;
}
