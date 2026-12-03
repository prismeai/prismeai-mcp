import type { ErrorObject } from 'ajv';
import type { ExpressionErrorType, ExpressionErrorParams } from './types.js';
import {
  traverseStringValues,
  hasExpressions,
  validateDelimiters,
  extractExpressions,
  extractFunctionCalls,
  extractIdentifiers,
} from './expressionParser.js';
import type { ExpressionToken } from './expressionParser.js';
import { isKnownFunction, isDsulKeyword } from './knownFunctions.js';
import { parseDsulExpression } from './dsulGrammar.js';
import { traverseInstructions } from './instructionTraversal.js';

/**
 * Create an expression validation error in Ajv ErrorObject format.
 */
function createError(
  path: string,
  expressionType: ExpressionErrorType,
  message: string,
  value: string,
  functionName?: string
): ErrorObject {
  const params: ExpressionErrorParams = {
    expressionType,
    value,
  };
  if (functionName) {
    params.function = functionName;
  }

  return {
    keyword: 'expression',
    instancePath: path,
    schemaPath: `#/expression/${expressionType}`,
    params,
    message,
  } as ErrorObject;
}

/**
 * Validate delimiter balance in a string value.
 */
function checkDelimiters(
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  const result = validateDelimiters(value);

  if (result.unclosedVariables > 0) {
    errors.push(
      createError(
        path,
        'unclosedVariable',
        `Unclosed variable reference: missing }}`,
        value
      )
    );
  }

  if (result.unclosedExpressions > 0) {
    errors.push(
      createError(
        path,
        'unclosedExpression',
        `Unclosed expression block: missing %}`,
        value
      )
    );
  }
}

/**
 * Validate function calls in expression blocks.
 */
function checkFunctionCalls(
  exprContent: string,
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  const calls = extractFunctionCalls(exprContent);

  for (const call of calls) {
    if (!isKnownFunction(call.name)) {
      errors.push(
        createError(
          path,
          'unknownFunction',
          `Unknown function '${call.name}' - not a recognized Prisme.ai expression function`,
          value,
          call.name
        )
      );
    }
  }
}

/**
 * Warn about bare words: the runtime reads them as strings, so they run, but they often
 * are a variable missing its {{}}.
 */
function checkRawVariables(
  exprContent: string,
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  const identifiers = extractIdentifiers(exprContent);
  const functionCalls = extractFunctionCalls(exprContent);
  const functionNames = new Set(functionCalls.map(f => f.name));

  for (const id of identifiers) {
    // Skip grammar keywords (and, or, in, matches, true, null…)
    if (isDsulKeyword(id.name)) {
      continue;
    }

    // Skip if it's being used as a function call in this expression
    if (functionNames.has(id.name)) {
      continue;
    }

    // Skip if it looks like a number (shouldn't happen with regex but be safe)
    if (/^\d+$/.test(id.name)) {
      continue;
    }

    errors.push({
      ...createError(
        path,
        'missingBrackets',
        `Bare word '${id.name}' is read as the string "${id.name}": wrap a variable in {{}}, quote a literal`,
        value
      ),
      keyword: 'warning',
    });
  }
}

/**
 * Explain the most common syntax error: a `-` in a dot path, e.g. {{res.headers.x-api-key}}.
 * Plain interpolation reads it, but the expression grammar has no `-` inside a variable.
 */
function explainHyphenatedPath(exprContent: string): string | null {
  for (const [variable, content] of exprContent.matchAll(/\{\{([^{}]*)\}\}/g)) {
    // Bracket keys and quoted strings may hold a `-`
    const dotPath = content.replace(/\[[^\[\]]*\]|"[^"]*"|'[^']*'/g, '');
    const [root, ...segments] = dotPath.split('.');
    const segment = segments.find((part) => part.includes('-'))?.trim();
    const copy = 'copy the value into a variable with set first';
    if (segment) {
      const bracketed = variable.replace(`.${segment}`, `["${segment}"]`);
      return `'-' in the path segment '${segment}' of ${variable} cannot be read in {% %} or a condition. Use brackets (${bracketed}) or ${copy}`;
    }
    if (root.includes('-')) {
      return `'-' in the variable name of ${variable} cannot be read in {% %} or a condition: ${copy}`;
    }
  }
  return null;
}

/**
 * Report a syntax error; returns true when the expression parses.
 */
function checkSyntax(
  exprContent: string,
  value: string,
  path: string,
  errors: ErrorObject[]
): boolean {
  const syntaxError = parseDsulExpression(exprContent);
  if (syntaxError) {
    const reason = explainHyphenatedPath(exprContent) ?? syntaxError;
    errors.push(createError(path, 'invalidSyntax', `Invalid expression syntax: ${reason}`, value));
  }
  return !syntaxError;
}

/**
 * Validate an expression: the content of a {% %} block or a raw `conditions` key,
 * both parsed by the same runtime grammar.
 */
function validateExpression(
  exprContent: string,
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  // A syntax error makes the heuristics below noise
  if (!checkSyntax(exprContent, value, path, errors)) {
    return;
  }
  checkFunctionCalls(exprContent, value, path, errors);
  checkRawVariables(exprContent, value, path, errors);
}

/**
 * Detect operators inside {{}} variable references.
 * Arithmetic/comparison operations must use {% %} expression blocks.
 */
function checkVariableContent(
  token: ExpressionToken,
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  const content = token.innerContent.trim();
  if (!content) return;

  // Strip matched bracket expressions to avoid false positives from bracket access
  let stripped = content;
  let prev = '';
  while (stripped !== prev) {
    prev = stripped;
    stripped = stripped.replace(/\[[^\[\]]*\]/g, '');
  }

  // Strip everything after an unmatched '['
  // (can happen when nested {{}} inside brackets breaks the regex match)
  const unmatchedBracket = stripped.lastIndexOf('[');
  if (unmatchedBracket >= 0 && stripped.indexOf(']', unmatchedBracket) === -1) {
    stripped = stripped.substring(0, unmatchedBracket);
  }

  // Check for arithmetic/comparison operators with surrounding whitespace
  const operatorPattern = /\s[-+*/%<>]\s|\s?[<>!=]=\s?|\s&&\s|\s\|\|\s/;

  if (operatorPattern.test(stripped)) {
    errors.push(
      createError(
        path,
        'operatorInVariable',
        `Operators are not supported inside {{}}. Use an expression block instead: {% ... %}`,
        value
      )
    );
  }
}

/**
 * Validate a single string value for expression errors.
 */
function validateStringValue(
  value: string,
  path: string,
  errors: ErrorObject[]
): void {
  // Skip empty strings or strings without expressions
  if (!value || !hasExpressions(value)) {
    return;
  }

  // Check delimiter balance first
  checkDelimiters(value, path, errors);

  // If delimiters are unbalanced, skip further validation
  // (would produce confusing errors)
  const delimResult = validateDelimiters(value);
  if (!delimResult.valid) {
    return;
  }

  // Extract and validate expression blocks
  const tokens = extractExpressions(value);

  for (const token of tokens) {
    if (token.type === 'expression') {
      validateExpression(token.innerContent, value, path, errors);
    }
    if (token.type === 'variable') {
      // Check for operators that should use {% %} instead
      checkVariableContent(token, value, path, errors);
    }
  }
}

/**
 * Validate all expressions in an automation.
 *
 * Traverses all string values in the automation and checks for:
 * - Unclosed variable references {{
 * - Unclosed expression blocks {%
 * - Unknown function calls
 * - Bare words in expressions, returned with keyword `warning`
 * - Expression syntax, in {% %} blocks and `conditions` keys
 *
 * @param automation - The automation object to validate
 * @returns Errors found, and the bare-word warnings (empty if valid)
 */
export function validateExpressions(automation: unknown): ErrorObject[] {
  const errors: ErrorObject[] = [];

  if (!automation || typeof automation !== 'object') {
    return errors;
  }

  // The runtime never interpolates a comment instruction
  const withoutComments = JSON.parse(JSON.stringify(automation));
  traverseInstructions(withoutComments, (instruction) => {
    if (Object.keys(instruction)[0] === 'comment') delete instruction.comment;
  });
  traverseStringValues(withoutComments, (value, path) => {
    validateStringValue(value, path, errors);
  });

  // Condition keys are parsed raw by the runtime, without interpolation
  traverseInstructions(automation as { do?: unknown[] }, (instruction, path) => {
    const conditions = instruction.conditions;
    if (!conditions || typeof conditions !== 'object') return;
    for (const key of Object.keys(conditions)) {
      if (key !== 'default') {
        validateExpression(key, key, `${path}.conditions.${key}`, errors);
      }
    }
  });

  return errors;
}
