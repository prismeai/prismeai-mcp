/**
 * Whitelist of known Prisme.ai expression functions.
 * Functions not in this list will trigger an 'unknownFunction' error.
 *
 * Categories:
 * - Date: date manipulation and formatting
 * - UUID: unique identifier generation
 * - Math: mathematical operations
 * - String: string manipulation
 * - JSON: JSON parsing and stringification
 * - Object: object manipulation
 * - URL: URL handling
 * - Type checking: type validation helpers
 * - Pattern matching: regex and JSON matching
 */
export const KNOWN_FUNCTIONS = new Set([
  // Date
  'date',

  // UUID
  'uuid',

  // Math
  'rand',
  'round',
  'ceil',
  'floor',
  'abs',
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
  'startsWith',
  'endsWith',
  'includes',
  'indexOf',
  'slice',
  'substring',
  'padStart',
  'padEnd',
  'repeat',
  'match',

  // JSON
  'json',
  'unsafejson',

  // Object
  'deepmerge',
  'keys',
  'values',
  'entries',
  'fromEntries',
  'assign',

  // URL
  'URLSearchParams',
  'URL',
  'encodeURIComponent',
  'decodeURIComponent',
  'encodeURI',
  'decodeURI',

  // Type checking
  'isArray',
  'isObject',
  'isString',
  'isNumber',
  'isBoolean',
  'isNull',
  'isUndefined',
  'typeof',

  // Pattern matching
  'regex',
  'jsonmatch',

  // Array
  'filter',
  'map',
  'reduce',
  'find',
  'findIndex',
  'some',
  'every',
  'flat',
  'flatMap',
  'sort',
  'reverse',
  'concat',
  'length',

  // Conversion
  'Number',
  'String',
  'Boolean',
  'parseInt',
  'parseFloat',

  // Object/Array utilities
  'Array',
  'Object',
  'JSON',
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
