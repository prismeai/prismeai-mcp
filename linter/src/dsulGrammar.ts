import nearley from 'nearley';
import grammar from './grammar/dsul.cjs';

const compiledGrammar = nearley.Grammar.fromCompiled(grammar);

/**
 * Parse an expression ({% %} content or a raw `conditions` key) with the runtime grammar.
 * @returns null when it parses, otherwise the parse error message
 */
export function parseDsulExpression(expression: string): string | null {
  // The runtime trims before parsing and the grammar has no edge whitespace.
  const source = expression.trim();
  if (!source) {
    return 'Empty expression';
  }

  const parser = new nearley.Parser(compiledGrammar);
  try {
    parser.feed(source);
  } catch (err) {
    // Keep the position and the offending token, drop nearley's list of expected tokens.
    const lines = (err as Error).message.split('\n');
    const unexpected = lines.find((line) => line.startsWith('Unexpected'))?.split('. Instead')[0];
    return unexpected ? `${lines[0]} ${unexpected}` : lines[0];
  }

  // Several parses are fine (the runtime takes the first one); none means truncated input.
  return parser.results.length > 0 ? null : 'Unexpected end of expression';
}
