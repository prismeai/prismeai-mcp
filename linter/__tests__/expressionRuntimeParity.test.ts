import { lintAutomation } from '../index';

/**
 * Expressions the runtime evaluates must validate, and the ones it refuses must not.
 * Each case below was checked against the runtime evaluator
 * (prisme.ai services/runtime/deps/condition-eval).
 */

const lint = (...instructions: unknown[]) =>
  lintAutomation({
    name: 'doSomething',
    slug: 'doSomething',
    description: 'Does something',
    arguments: {},
    do: instructions,
  });
const messages = (result: { errors: { message?: string }[] }) => result.errors.map((error) => error.message);

describe('expressions the runtime evaluates', () => {
  it.each([
    ['number()', '{% number({{params.limit}}) || 25 %}'],
    ['base64()', '{% base64({{credentials}}) %}'],
    ['regexp()', '{% regexp("^v[0-9]+$", {{version}}) %}'],
    ['and', '{% {{state.expired}} === true and {{state.source}} == "structured" %}'],
    ['or', '{% {{delegationDepth}} or 0 %}'],
    ['and with or', '{% {{a}} and {{b}} or {{c}} %}'],
    ['a nested variable key', '{% {{message.id}} || {{lastIds[{{message.name}}]}} %}'],
    ['a hyphenated key in brackets', '{% {{response.headers["x-api-key"]}} == "k" %}'],
  ])('accepts %s', (_label, value) => {
    const result = lint({ set: { name: 'result', value } });
    expect(result.errors).toEqual([]);
    // No bare-word warning either: `and` / `or` are operators
    expect(result.warnings.filter((warning) => warning.keyword === 'warning')).toEqual([]);
  });

  it('accepts a hyphenated path outside {% %}, where plain interpolation reads it', () => {
    const result = lint({ set: { name: 'key', value: '{{response.headers.x-api-key}}' } });
    expect(result.errors).toEqual([]);
  });
});

describe('expressions the runtime refuses', () => {
  const hyphenMessage =
    "Invalid expression syntax: '-' in the path segment 'Ocp-Apim-Subscription-Key' of " +
    '{{_x.headers.Ocp-Apim-Subscription-Key}} cannot be read in {% %} or a condition. Use brackets ' +
    '({{_x.headers["Ocp-Apim-Subscription-Key"]}}) or copy the value into a variable with set first';

  it('flags a hyphenated path segment in {% %}', () => {
    const result = lint({
      set: { name: 'matches', value: '{% {{_x.headers.Ocp-Apim-Subscription-Key}} == "k" %}' },
    });
    expect(result.valid).toBe(false);
    expect(result.errors[0]).toMatchObject({ keyword: 'expression', instancePath: '/do[0]/set/value' });
    expect(messages(result)).toEqual([hyphenMessage]);
  });

  it('flags a hyphenated path segment in a condition', () => {
    const result = lint({
      conditions: { '{{_x.headers.Ocp-Apim-Subscription-Key}} == "k"': [], default: [] },
    });
    expect(result.valid).toBe(false);
    expect(messages(result)).toEqual([hyphenMessage]);
  });

  it('flags a hyphenated variable name in {% %}', () => {
    const result = lint({ set: { name: 'matches', value: '{% {{api-key}} == "k" %}' } });
    expect(result.valid).toBe(false);
    expect(messages(result)).toEqual([
      "Invalid expression syntax: '-' in the variable name of {{api-key}} cannot be read in {% %} or a condition: copy the value into a variable with set first",
    ]);
  });
});
