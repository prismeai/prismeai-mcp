/**
 * Functions the runtime knows: the `switch` of prisme.ai
 * services/runtime/deps/condition-eval/src/interpreter/FunctionCall.ts (synced at 517033594).
 * Any other name throws "Unknown function" at runtime. Names are case-sensitive.
 */
export const KNOWN_FUNCTIONS = new Set([
  // Date
  'date',

  // UUID
  'uuid',

  // Math
  'rand',
  'number',
  'round',
  'ceil',
  'floor',
  'min',
  'max',

  // String
  'lower',
  'upper',
  'truncate',
  'split',
  'join',
  'replace',
  'sanitize',
  'trim',
  'slice',
  'base64',

  // JSON
  'json',
  'unsafejson',

  // Object
  'deepmerge',

  // URL
  'URLSearchParams',
  'URL',

  // Type checking
  'isArray',
  'isObject',
  'isString',
  'isNumber',

  // Pattern matching
  'regex',
  'regexp',
  'jsonmatch',
]);

/**
 * Check if a function name is in the known functions whitelist.
 * @param name - The function name to check
 * @returns true if the function is known, false otherwise
 */
export function isKnownFunction(name: string): boolean {
  return KNOWN_FUNCTIONS.has(name);
}

/**
 * Keywords of the expression grammar (prisme.ai condition-eval grammar.ne), plus the `not`
 * of `not in` / `not matches` / `not equals` / `not exists`. Any other bare word is a string literal.
 */
export const DSUL_KEYWORDS = new Set([
  'and',
  'or',
  'not',
  'in',
  'matches',
  'equals',
  'exists',
  'true',
  'false',
  'null',
  'undefined',
]);

/**
 * Check if an identifier is a grammar keyword. The runtime lexer matches them case-insensitively.
 * @param name - The identifier to check
 */
export function isDsulKeyword(name: string): boolean {
  return DSUL_KEYWORDS.has(name.toLowerCase());
}
