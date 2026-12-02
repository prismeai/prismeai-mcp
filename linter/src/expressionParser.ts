import { isDsulKeyword } from './knownFunctions.js';

/**
 * Represents a parsed expression block from a string value
 */
export type ExpressionToken = {
  type: 'variable' | 'expression';
  content: string;      // The full match including delimiters
  innerContent: string; // Content inside delimiters
  start: number;        // Start position in original string
  end: number;          // End position in original string
};

/**
 * Represents a function call found in an expression
 */
export type FunctionCall = {
  name: string;
  start: number;
  end: number;
};

/**
 * Represents a bare identifier (potential raw variable)
 */
export type Identifier = {
  name: string;
  start: number;
  end: number;
};

/**
 * Result of delimiter validation
 */
export type DelimiterCheckResult = {
  valid: boolean;
  unclosedVariables: number;  // Count of unclosed {{
  unclosedExpressions: number; // Count of unclosed {%
};

/**
 * Extract the outermost {{variable}} and {% expression %} tokens of a string value,
 * the way the runtime scans them (services/runtime/src/utils/interpolate/findExpressions.ts):
 * a nested {% %} stays inside its outer expression, {{a[{{b}}]}} is one variable,
 * and {{}} inside {% %} blocks are NOT returned as separate tokens.
 *
 * @param value - The string value to parse
 * @returns Array of expression tokens found, in order
 */
export function extractExpressions(value: string): ExpressionToken[] {
  const tokens: ExpressionToken[] = [];
  const push = (type: ExpressionToken['type'], start: number, end: number) =>
    tokens.push({
      type,
      content: value.slice(start, end),
      innerContent: value.slice(start + 2, end - 2),
      start,
      end,
    });

  let expressionStart = -1;
  let expressionDepth = 0;
  let variableStart = -1;
  let variableDepth = 0;
  const delimiterRegex = /\{%|%\}|\{\{|\}\}/g;
  let match;

  while ((match = delimiterRegex.exec(value)) !== null) {
    const delimiter = match[0];
    const end = match.index + delimiter.length;

    if (delimiter === '{{' || delimiter === '}}') {
      if (expressionDepth > 0) continue;
      if (delimiter === '{{') {
        if (variableDepth++ === 0) variableStart = match.index;
      } else if (variableDepth > 0 && --variableDepth === 0) {
        push('variable', variableStart, end);
      }
      continue;
    }

    // {% and %} are literal text inside a {{ }} variable name
    if (variableDepth > 0) continue;

    if (delimiter === '{%') {
      if (expressionDepth++ === 0) expressionStart = match.index;
    } else if (expressionDepth > 0 && --expressionDepth === 0) {
      push('expression', expressionStart, end);
    }
  }

  return tokens;
}

/**
 * Check if delimiters are balanced in a string value.
 *
 * @param value - The string value to check
 * @returns Result indicating if delimiters are balanced
 */
export function validateDelimiters(value: string): DelimiterCheckResult {
  // Count opening and closing delimiters
  const openVars = (value.match(/\{\{/g) || []).length;
  const closeVars = (value.match(/\}\}/g) || []).length;
  const openExprs = (value.match(/\{%/g) || []).length;
  const closeExprs = (value.match(/%\}/g) || []).length;

  return {
    valid: openVars === closeVars && openExprs === closeExprs,
    unclosedVariables: openVars - closeVars,
    unclosedExpressions: openExprs - closeExprs,
  };
}

/**
 * Blank out {{variables}} (nested ones included), regex literals and string literals,
 * keeping positions, so that only the expression's own words remain.
 */
function blankLiterals(exprContent: string): string {
  const blank = (match: string) => ' '.repeat(match.length);
  let blanked = exprContent;
  let previous;
  do {
    previous = blanked;
    blanked = blanked.replace(/\{\{[^{}]*\}\}/g, blank);
  } while (blanked !== previous);

  // A regex literal is only recognised at the start or after `(`, like the runtime lexer
  return blanked
    .replace(/(?<=^\s*|\()\/(?:\\\/|[^/\n])+\/[dgimsuy]*/g, blank)
    .replace(/"[^"]*"/g, blank)
    .replace(/'[^']*'/g, blank);
}

/**
 * Extract function calls from expression content.
 * The grammar only reads a word directly followed by `(` as a call, and keywords are never calls.
 *
 * @param exprContent - The inner content of a {% %} block, or a condition key
 * @returns Array of function calls found
 */
export function extractFunctionCalls(exprContent: string): FunctionCall[] {
  const calls: FunctionCall[] = [];
  const functionRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\(/g;
  const blanked = blankLiterals(exprContent);
  let match;

  while ((match = functionRegex.exec(blanked)) !== null) {
    if (isDsulKeyword(match[1])) continue;
    calls.push({
      name: match[1],
      start: match.index,
      end: match.index + match[1].length,
    });
  }

  return calls;
}

/**
 * Extract bare identifiers from expression content.
 * Used to detect potential raw variables missing {{}}.
 *
 * @param exprContent - The inner content of a {% %} block, or a condition key
 * @returns Array of identifiers found
 */
export function extractIdentifiers(exprContent: string): Identifier[] {
  const identifiers: Identifier[] = [];
  const withoutLiterals = blankLiterals(exprContent);

  // Find all identifiers
  const identifierRegex = /\b([a-zA-Z_][a-zA-Z0-9_]*)\b/g;
  let match;

  while ((match = identifierRegex.exec(withoutLiterals)) !== null) {
    // Check if it's followed by ( (function call) - skip those
    const afterMatch = withoutLiterals.slice(match.index + match[0].length);
    if (/^\(/.test(afterMatch)) {
      continue;
    }

    // Check if it's preceded by ). (property access on function result) - skip those
    // e.g., date({{now}}).ts - the .ts is valid property access on function result
    if (match.index > 1 && withoutLiterals[match.index - 1] === '.') {
      // Find the non-whitespace character before the dot
      let i = match.index - 2;
      while (i >= 0 && /\s/.test(withoutLiterals[i])) {
        i--;
      }
      // Only skip if it's a closing paren (function call result)
      if (i >= 0 && withoutLiterals[i] === ')') {
        continue;
      }
    }

    identifiers.push({
      name: match[1],
      start: match.index,
      end: match.index + match[1].length,
    });
  }

  return identifiers;
}

/**
 * Visitor function type for string value traversal
 */
export type StringValueVisitor = (value: string, path: string) => void;

/**
 * Traverse all string values in an automation object.
 * Calls visitor for each string value found, with its JSON path.
 *
 * @param automation - The automation object to traverse
 * @param visitor - Function to call for each string value
 */
export function traverseStringValues(
  automation: unknown,
  visitor: StringValueVisitor
): void {
  function traverse(obj: unknown, path: string): void {
    if (obj === null || obj === undefined) {
      return;
    }

    if (typeof obj === 'string') {
      visitor(obj, path);
      return;
    }

    if (Array.isArray(obj)) {
      obj.forEach((item, index) => {
        traverse(item, `${path}[${index}]`);
      });
      return;
    }

    if (typeof obj === 'object') {
      Object.entries(obj).forEach(([key, value]) => {
        traverse(value, `${path}/${key}`);
      });
    }
  }

  traverse(automation, '');
}

/**
 * Check if a string contains any expression syntax.
 *
 * @param value - The string to check
 * @returns true if the string contains {{}} or {% %}
 */
export function hasExpressions(value: string): boolean {
  return /\{\{|\{%/.test(value);
}
