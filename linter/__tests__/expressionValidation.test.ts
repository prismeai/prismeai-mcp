import { validateExpressions } from '../src/expressionValidation';

describe('expression validation', () => {
  describe('delimiter validation', () => {
    it('should detect unclosed {{ variable references', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{myVar' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unclosedVariable');
    });

    it('should detect unclosed {% expression blocks', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} + 1' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unclosedExpression');
    });

    it('should pass balanced delimiters', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} + {{b}} %}' } }],
      };
      const errors = validateExpressions(automation);
      // Should not have delimiter errors (may have other errors)
      const delimiterErrors = errors.filter(
        (e) =>
          e.params?.expressionType === 'unclosedVariable' ||
          e.params?.expressionType === 'unclosedExpression'
      );
      expect(delimiterErrors.length).toBe(0);
    });
  });

  describe('function validation', () => {
    it('should detect unknown functions', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% now() %}' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unknownFunction');
      expect(errors[0].params?.function).toBe('now');
    });

    it('should allow known functions', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% date() %}' } }],
      };
      const errors = validateExpressions(automation);
      const functionErrors = errors.filter(
        (e) => e.params?.expressionType === 'unknownFunction'
      );
      expect(functionErrors.length).toBe(0);
    });

    it('should handle nested function calls', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% json({{myObj}}) %}' } }],
      };
      const errors = validateExpressions(automation);
      const functionErrors = errors.filter(
        (e) => e.params?.expressionType === 'unknownFunction'
      );
      expect(functionErrors.length).toBe(0);
    });

    it('should detect unknown functions with arguments', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% unknownFunc({{a}}, {{b}}) %}' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unknownFunction');
    });
  });

  describe('raw variable detection', () => {
    it('should warn about missing {{}} around variables in {% %}', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} == myVar %}' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('missingBrackets');
      expect(errors[0].keyword).toBe('warning');
    });

    it('should not flag JS keywords as missing brackets', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} > 0 ? true : false %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });

    it('should not flag function names as missing brackets', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% date() %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });

    it('should not flag numeric literals as missing brackets', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} + 1 %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });

    it('should not flag property access after function calls', () => {
      const automation = {
        name: 'test',
        do: [
          { set: { name: 'x', value: '{% date({{now}}).ts + 300 %}' } },
          { set: { name: 'y', value: '{% date({{tokenExpiration}}).iso %}' } },
        ],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });

    it('should not flag string literals as missing brackets', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% "hello" + {{name}} %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });
  });

  describe('known function names used as bare variables', () => {
    it('should flag known function names when not used as function calls', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% date = {{a}} and round = {{b}} %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      // Both 'date' and 'round' are bare words (strings) here, not calls
      expect(bracketErrors.length).toBe(2);
    });

    it('should flag a || b when a and b are bare variables', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% a || b %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(2);
    });

    it('should still allow known function names when used as function calls', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% length({{errors}}) > 0 %}' } }],
      };
      const errors = validateExpressions(automation);
      const bracketErrors = errors.filter(
        (e) => e.params?.expressionType === 'missingBrackets'
      );
      expect(bracketErrors.length).toBe(0);
    });
  });

  describe('JS syntax validation', () => {
    it('should detect invalid operators', () => {
      // Note: +++ is actually valid JS (parsed as ++ +), so we use @@@ which is invalid
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} @@@ {{b}} %}' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('invalidSyntax');
    });

    it('should allow valid expressions', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} + {{b}} * 2 %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });

    it('should allow comparison operators', () => {
      const automation = {
        name: 'test',
        do: [
          { set: { name: 'x', value: '{% {{a}} > {{b}} && {{c}} == {{d}} %}' } },
        ],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });

    it.each([
      ['ternary', '{% {{a}} ? {{b}} : {{c}} %}'],
      ['indexing a call result', '{% split({{x}}, ".")[0] %}'],
      ['array literal', '{% {{x}} || [] %}'],
      ['method call on a call result', '{% date({{d}}).format("YYYY") %}'],
      ['operator inside a nested variable', '{% {{a || 20}} + 1 %}'],
      ['escaped quote in a string', '{% replace({{x}}, "\\"", "") %}'],
    ])('should reject %s, which the runtime grammar does not parse', (_label, value) => {
      const errors = validateExpressions({ name: 'test', do: [{ set: { name: 'x', value } }] });
      expect(errors.map((e) => e.params?.expressionType)).toEqual(['invalidSyntax']);
    });

    it.each([
      ['and / or', '{% {{a}} > 1 and ({{b}} < 5 or {{c}}) %}'],
      ['keywords in any case', '{% {{a}} AND {{b}} %}'],
      ['matches, in, not in, exists', '{% {{a}} matches "x" and {{b}} in {{l}} and {{c}} not in {{l}} and {{d}} exists %}'],
      ['single = comparison', '{% {{a}} = 1 %}'],
      ['nested expression', '{% date({% {{a}} + 1 %}).iso %}'],
      ['regex literal as an argument', '{% regex(/^x/i) %}'],
      ['dynamic variable name', '{% {{map[{{key}}].count}} + 1 %}'],
      ['multi-line expression', '{% {{a}} +\n  {{b}} %}'],
    ])('should accept %s', (_label, value) => {
      expect(validateExpressions({ name: 'test', do: [{ set: { name: 'x', value } }] })).toEqual([]);
    });
  });

  describe('comment instructions', () => {
    const invalidText = 'Not evaluated: {% {{a}} ? 1 : 2 %}, {% %} and {{unclosed';

    it('should skip the text of a comment instruction, at any depth', () => {
      const automation = {
        name: 'test',
        do: [
          { comment: invalidText },
          { repeat: { on: '{{items}}', do: [{ comment: invalidText }] } },
          { conditions: { '{{a}}': [{ comment: invalidText }], default: [] } },
        ],
      };
      expect(validateExpressions(automation)).toEqual([]);
    });

    it('should still validate a comment key that is data, not an instruction', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: [{ comment: '{% now() %}' }] } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.map((e) => e.params?.expressionType)).toEqual(['unknownFunction']);
      expect(errors[0].instancePath).toBe('/do[0]/set/value[0]/comment');
    });

    it('should still validate a comment under try.finally, interpolated with the try', () => {
      const automation = {
        name: 'test',
        do: [{ try: { do: [], finally: [{ comment: '{{unclosed' }] } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.map((e) => e.params?.expressionType)).toEqual(['unclosedVariable']);
      expect(errors[0].instancePath).toBe('/do[0]/try/finally[0]/comment');
    });
  });

  describe('condition keys', () => {
    const conditionsOf = (key: string) => ({
      name: 'test',
      do: [{ conditions: { [key]: [], default: [] } }],
    });

    it('should report a syntax error on the condition key, with the key in the path', () => {
      const errors = validateExpressions(conditionsOf('{{x}} in ["a", "b"]'));
      expect(errors).toHaveLength(1);
      expect(errors[0].params?.expressionType).toBe('invalidSyntax');
      expect(errors[0].instancePath).toBe('/do[0].conditions.{{x}} in ["a", "b"]');
    });

    it('should reject a composed bracket key, which works as a value but not as a raw key', () => {
      const errors = validateExpressions(conditionsOf('{{map[{{x}}.txt]}}'));
      expect(errors.map((e) => e.params?.expressionType)).toEqual(['invalidSyntax']);
    });

    it('should report unknown functions and bare words in condition keys', () => {
      const errors = validateExpressions(conditionsOf('isArray(history) and now({{a}})'));
      expect(errors.map((e) => e.params?.expressionType).sort()).toEqual(['missingBrackets', 'unknownFunction']);
    });

    it('should accept valid keys and skip default', () => {
      expect(validateExpressions(conditionsOf('{{a}} matches "x" and {{b}} not in {{l}}'))).toEqual([]);
      expect(validateExpressions(conditionsOf('!{{a}}'))).toEqual([]);
    });

    it('should validate condition keys nested in try and repeat blocks', () => {
      const automation = {
        name: 'test',
        do: [{
          try: {
            do: [{ repeat: { on: '{{items}}', do: [{ conditions: { '{{a}} ? 1 : 2': [] } }] } }],
            catch: [],
          },
        }],
      };
      const errors = validateExpressions(automation);
      expect(errors.map((e) => e.params?.expressionType)).toEqual(['invalidSyntax']);
      expect(errors[0].instancePath).toBe('/do[0].try.do[0].repeat.do[0].conditions.{{a}} ? 1 : 2');
    });
  });

  describe('nested instruction traversal', () => {
    it('should validate expressions in conditions blocks', () => {
      const automation = {
        name: 'test',
        do: [
          {
            conditions: {
              '{% true %}': [
                { set: { name: 'x', value: '{% unknownFunc() %}' } },
              ],
              default: [],
            },
          },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unknownFunction');
    });

    it('should validate expressions in repeat blocks', () => {
      const automation = {
        name: 'test',
        do: [
          {
            repeat: {
              on: '{{items}}',
              do: [{ set: { name: 'x', value: '{{myVar' } }],
            },
          },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unclosedVariable');
    });

    it('should validate expressions in try/catch blocks', () => {
      const automation = {
        name: 'test',
        do: [
          {
            try: {
              do: [{ set: { name: 'x', value: '{% badFunc() %}' } }],
              catch: [{ set: { name: 'err', value: '{{error}}' } }],
            },
          },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('should validate expressions in all (parallel) blocks', () => {
      const automation = {
        name: 'test',
        do: [
          {
            all: [
              { set: { name: 'x', value: '{% now() %}' } },
              { set: { name: 'y', value: '{{valid}}' } },
            ],
          },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].params?.expressionType).toBe('unknownFunction');
    });
  });

  describe('error object format', () => {
    it('should return Ajv-compatible ErrorObject shape', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{myVar' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);

      const error = errors[0];
      expect(error).toHaveProperty('keyword', 'expression');
      expect(error).toHaveProperty('instancePath');
      expect(error).toHaveProperty('schemaPath');
      expect(error).toHaveProperty('params');
      expect(error).toHaveProperty('message');
    });

    it('should include correct instancePath for nested errors', () => {
      const automation = {
        name: 'test',
        do: [
          { set: { name: 'a', value: 'valid' } },
          { set: { name: 'b', value: '{{unclosed' } },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
      expect(errors[0].instancePath).toContain('/do');
    });
  });

  describe('operator in variable detection', () => {
    it('should detect arithmetic operators inside {{}}', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{user.groups.length - 1}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(1);
    });

    it('should detect addition operator inside {{}}', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{a + b}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(1);
    });

    it('should detect comparison operators inside {{}}', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{a >= b}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(1);
    });

    it('should not flag simple variable references', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{user.email}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(0);
    });

    it('should not flag bracket access with numeric index', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{items[0]}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(0);
    });

    it('should not flag bracket access with string key', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{{obj["key"]}}' } }],
      };
      const errors = validateExpressions(automation);
      const opErrors = errors.filter(
        (e) => e.params?.expressionType === 'operatorInVariable'
      );
      expect(opErrors.length).toBe(0);
    });
  });

  describe('object literals', () => {
    it('should reject object literal with fallback pattern', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{sort}} || {"createdAt": -1} %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(1);
    });

    it('should reject standalone object literal', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {"key": "value"} %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(1);
    });

    it('should reject empty object literal', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} || {} %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(1);
    });

    it('should allow simple numeric fallback', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{sort}} || 20 %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });

    it('should allow arithmetic expressions', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% {{a}} + {{b}} %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });

    it('should allow function calls with property access', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% date({{now}}).ts %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });

    it('should not flag braces inside string literals', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% "text with {braces}" %}' } }],
      };
      const errors = validateExpressions(automation);
      const syntaxErrors = errors.filter(
        (e) => e.params?.expressionType === 'invalidSyntax'
      );
      expect(syntaxErrors.length).toBe(0);
    });
  });

  describe('edge cases', () => {
    it('should skip empty string values', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBe(0);
    });

    it('should skip strings without expressions', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: 'plain text' } }],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBe(0);
    });

    it('should handle multiple errors in same value', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: '{% now() = myVar %}' } }],
      };
      const errors = validateExpressions(automation);
      // Should detect both: unknownFunction for now() AND missingBrackets for myVar
      expect(errors.length).toBeGreaterThanOrEqual(2);
    });

    it('should validate expressions in non-do fields (output, arguments)', () => {
      const automation = {
        name: 'test',
        do: [{ set: { name: 'x', value: 1 } }],
        output: '{% unknownFunc() %}',
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
    });

    it('should handle deeply nested objects', () => {
      const automation = {
        name: 'test',
        do: [
          {
            fetch: {
              url: 'http://example.com',
              body: {
                nested: {
                  deep: {
                    value: '{{unclosed',
                  },
                },
              },
            },
          },
        ],
      };
      const errors = validateExpressions(automation);
      expect(errors.length).toBeGreaterThan(0);
    });
  });
});
