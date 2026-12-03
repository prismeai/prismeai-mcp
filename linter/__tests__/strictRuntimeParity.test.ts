import { lintAutomation } from '../index';
import { INSTRUCTION_SCHEMAS, INSTRUCTIONS_SOURCE } from '../src/instructionSchemas';

/**
 * Strict mode must accept the instruction arguments that the runtime accepts.
 * Each case below was checked against the runtime (prisme.ai services/runtime).
 */

const automation = (...instructions: unknown[]) => ({
  name: 'doSomething',
  slug: 'doSomething',
  description: 'Does something',
  arguments: {},
  do: instructions,
});

const strict = (...instructions: unknown[]) => lintAutomation(automation(...instructions), { strict: true });
/** What create_automation and update_automation run before writing: no option. */
const beforeWrite = (...instructions: unknown[]) => lintAutomation(automation(...instructions));
const messages = (result: { errors: { message?: string }[] }) => result.errors.map((error) => error.message);

describe('strict mode accepts what the runtime accepts', () => {
  describe('run', () => {
    it.each(['secrets', 'crypto'])('accepts output on module %s', (module) => {
      const result = strict({
        run: { module, function: 'get', parameters: { name: 'apiKey' }, output: 'result' },
      });
      expect(result.errors).toEqual([]);
      expect(result.valid).toBe(true);
    });

    it('accepts assumeRole', () => {
      const result = strict({
        run: { module: 'secrets', function: 'get', parameters: { name: 'apiKey' }, assumeRole: 'reader' },
      });
      expect(result.errors).toEqual([]);
    });

    it('accepts onError', () => {
      const result = strict({
        run: { module: 'secrets', function: 'get', parameters: {}, onError: 'continue', output: 'result' },
      });
      expect(result.errors).toEqual([]);
    });

    it('still refuses an unknown onError value', () => {
      const result = strict({ run: { module: 'secrets', function: 'get', onError: 'ignore' } });
      expect(result.valid).toBe(false);
      expect(messages(result)).toEqual(["'run.onError' must be one of: break, emit, continue."]);
    });
  });

  describe('fetch', () => {
    it('accepts timeout', () => {
      expect(strict({ fetch: { url: 'https://example.com', timeout: 30000, output: 'res' } }).errors).toEqual([]);
    });

    it('accepts maxRetries, literal or interpolated', () => {
      expect(strict({ fetch: { url: 'https://example.com', maxRetries: 0 } }).errors).toEqual([]);
      expect(strict({ fetch: { url: 'https://example.com', maxRetries: '{{item}}' } }).errors).toEqual([]);
    });

    it('accepts the other arguments of the current spec', () => {
      const result = strict({
        fetch: {
          url: 'https://example.com',
          redirect: 'manual',
          maxResponseSize: 1024,
          outputMode: 'pipe',
          output: 'res',
        },
      });
      expect(result.errors).toEqual([]);
    });

    it('accepts a method given by interpolation', () => {
      expect(strict({ fetch: { url: 'https://example.com', method: '{{effectiveMethod}}' } }).errors).toEqual([]);
      expect(strict({ fetch: { url: 'https://example.com', method: '{% upper({{method}}) %}' } }).errors).toEqual([]);
    });

    it.each(['get', 'POST', 'Patch', 'HEAD', 'MKCOL'])('accepts method %s', (method) => {
      expect(strict({ fetch: { url: 'https://example.com', method } }).errors).toEqual([]);
    });

    it('accepts headers given by interpolation', () => {
      expect(strict({ fetch: { url: 'https://example.com', headers: '{{fetchHeaders}}' } }).errors).toEqual([]);
    });

    it('accepts a query given by interpolation, and non-string query values', () => {
      expect(strict({ fetch: { url: 'https://example.com', query: '{{params}}' } }).errors).toEqual([]);
      expect(strict({ fetch: { url: 'https://example.com', query: { limit: 10, tags: ['a', 'b'] } } }).errors).toEqual([]);
    });

    it('accepts stream without an event', () => {
      const result = strict({
        fetch: { url: 'https://example.com', stream: { target: { currentSocket: true } }, output: 'res' },
      });
      expect(result.errors).toEqual([]);
    });
  });

  describe('wait', () => {
    it('accepts an interpolated timeout', () => {
      expect(strict({ wait: { oneOf: [{ event: 'done' }], timeout: '{{_retry_wait}}' } }).errors).toEqual([]);
    });

    it('accepts a wait with only a timeout, used as a delay', () => {
      expect(strict({ wait: { timeout: '{{_retry_wait}}' } }).errors).toEqual([]);
      expect(strict({ wait: { timeout: 2 } }).errors).toEqual([]);
    });

    it('accepts operator filters', () => {
      const result = strict({
        wait: { oneOf: [{ event: 'done', filters: { 'payload.count': { $gt: 0 } } }], output: 'event' },
      });
      expect(result.errors).toEqual([]);
    });

    it('still refuses a timeout that is neither a number nor interpolated', () => {
      const result = strict({ wait: { oneOf: [{ event: 'done' }], timeout: 'soon' } });
      expect(result.valid).toBe(false);
      expect(messages(result)).toEqual(["'wait.timeout' must be number."]);
    });
  });

  describe('any value may be interpolated', () => {
    it.each([
      ['a number', { rateLimit: { name: 'calls', consumer: '{{user.id}}', window: '{{window}}', limit: '{{limit}}' } }],
      ['a boolean', { set: { name: 'copy', value: '{{source}}', clone: '{{shouldClone}}' } }],
      ['an enum', { set: { name: 'list', value: 1, type: '{{setType}}' } }],
      ['an object', { emit: { event: 'done', target: '{{target}}' } }],
      ['a list', { joinUserTopic: { topic: 'room', userIds: '{{userIds}}' } }],
      ['all the arguments', { fetch: '{{request}}' }],
      ['repeat.until', { repeat: { until: '{{count}}', do: [] } }],
    ])('accepts %s given by interpolation', (_label, instruction) => {
      expect(strict(instruction).errors).toEqual([]);
    });

    it('does not accept an interpolated string in place of nested instructions', () => {
      expect(strict({ repeat: { on: '{{items}}', do: '{{instructions}}' } }).valid).toBe(false);
      expect(strict({ all: '{{instructions}}' }).valid).toBe(false);
    });
  });

  describe('other instructions', () => {
    it.each([
      ['emit with output', { emit: { event: 'done', payload: {}, output: 'emitted' } }],
      ['joinUserTopic with create', { joinUserTopic: { topic: 'room', create: false } }],
      ['repeat on a literal list', { repeat: { on: [1, 2, 3], do: [] } }],
      ['repeat on a literal object', { repeat: { on: { a: 1 }, do: [] } }],
      ['repeat with on and until', { repeat: { on: '{{items}}', until: 3, do: [] } }],
      ['conditions without default', { conditions: { '{{enabled}}': [{ set: { name: 'x', value: 1 } }] } }],
      ['a structured comment', { comment: { why: 'kept for the audit' } }],
    ])('accepts %s', (_label, instruction) => {
      expect(strict(instruction).errors).toEqual([]);
    });

    it('accepts every instruction of the runtime dispatcher', () => {
      expect(Object.keys(INSTRUCTION_SCHEMAS).sort()).toEqual(
        [
          'all', 'auth', 'break', 'comment', 'conditions', 'createUserTopic', 'delete', 'emit',
          'fetch', 'joinUserTopic', 'rateLimit', 'repeat', 'run', 'set', 'try', 'wait',
        ]
      );
    });

    it('records the spec revision the schemas were generated from', () => {
      expect(INSTRUCTIONS_SOURCE).toMatch(/specifications\/swagger\.yml @ \w+/);
    });
  });
});

describe('strict mode errors name the offending argument', () => {
  it('names an unknown argument and lists the known ones', () => {
    const result = strict({ run: { module: 'secrets', function: 'get', outptu: 'result' } });
    expect(result.valid).toBe(false);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toMatchObject({
      keyword: 'additionalProperties',
      instancePath: '/do[0]/run',
      params: { additionalProperty: 'outptu' },
      message:
        "Unknown argument 'outptu' on 'run'. Known arguments: module, function, parameters, output, assumeRole, onError.",
    });
  });

  it('names a missing argument', () => {
    const result = strict({ fetch: { method: 'get' } });
    expect(messages(result)).toEqual(["Missing required argument 'url' on 'fetch'."]);
  });

  it('names a nested argument with its path', () => {
    const result = strict({ wait: { oneOf: [{ event: 'done', cancelTriggers: 'yes' }] } });
    expect(result.errors[0].instancePath).toBe('/do[0]/wait/oneOf/0/cancelTriggers');
    expect(messages(result)).toEqual(["'wait.oneOf[0].cancelTriggers' must be boolean."]);
  });

  it('names an invalid method', () => {
    const result = strict({ fetch: { url: 'https://example.com', method: 'not a method' } });
    expect(messages(result)).toEqual([
      "'fetch.method' must be an HTTP method name (get, post, put, patch, delete…).",
    ]);
  });

  it('reports one error for a value matching no variant', () => {
    expect(messages(strict({ fetch: { url: 'https://example.com', headers: 42 } }))).toEqual([
      "'fetch.headers' must be object or string.",
    ]);
    expect(messages(strict({ fetch: { url: 'https://example.com', headers: { 'x-count': 42 } } }))).toEqual([
      "'fetch.headers.x-count' must be string.",
    ]);
  });

  it('says which arguments a repeat needs', () => {
    expect(messages(strict({ repeat: { do: [] } }))).toEqual(["'repeat' needs at least one of: on, until."]);
  });

  it('names an unknown argument inside nested instructions', () => {
    const result = strict({
      conditions: {
        '{{enabled}}': [{ repeat: { on: '{{items}}', as: 'entry', do: [] } }],
      },
    });
    expect(result.errors[0].instancePath).toBe('/do[0].conditions.{{enabled}}[0]/repeat');
    expect(messages(result)).toEqual(["Unknown argument 'as' on 'repeat'. Known arguments: on, do, until, batch."]);
  });
});

describe('create_automation and update_automation are not blocked by valid DSUL', () => {
  it('lets through the instructions and expressions that used to be refused', () => {
    const result = beforeWrite(
      { run: { module: 'secrets', function: 'get', parameters: { name: 'apiKey' }, output: 'apiKey' } },
      { fetch: { url: 'https://example.com', method: '{{method}}', headers: '{{headers}}', timeout: 5000, maxRetries: 0 } },
      { wait: { timeout: '{{_retry_wait}}' } },
      { set: { name: 'limit', value: '{% number({{params.limit}}) %}' } },
      { set: { name: 'encoded', value: '{% base64({{raw}}) %}' } },
      { set: { name: 'expired', value: '{% {{state.expired}} === true and {{state.source}} == "structured" %}' } },
      { set: { name: 'author', value: '{% {{agentId}} or {{userId}} %}' } },
      { set: { name: 'id', value: '{% {{message.id}} || {{lastIds[{{message.name}}]}} %}' } }
    );
    expect(result.errors).toEqual([]);
    expect(result.valid).toBe(true);
  });
});
