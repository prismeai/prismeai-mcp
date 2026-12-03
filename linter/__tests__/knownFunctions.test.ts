import {
  KNOWN_FUNCTIONS,
  isKnownFunction,
  DSUL_KEYWORDS,
  isDsulKeyword,
} from '../src/knownFunctions';

describe('knownFunctions', () => {
  describe('KNOWN_FUNCTIONS', () => {
    it('should be a Set', () => {
      expect(KNOWN_FUNCTIONS).toBeInstanceOf(Set);
    });

    it('should contain exactly the functions of the runtime', () => {
      expect([...KNOWN_FUNCTIONS].sort()).toEqual(
        [
          'URL', 'URLSearchParams', 'base64', 'ceil', 'date', 'deepmerge', 'floor', 'isArray',
          'isNumber', 'isObject', 'isString', 'join', 'json', 'jsonmatch', 'lower', 'max',
          'min', 'number', 'rand', 'regex', 'regexp', 'replace', 'round', 'sanitize',
          'slice', 'split', 'trim', 'truncate', 'unsafejson', 'upper', 'uuid',
        ].sort()
      );
    });

    it('should not contain JavaScript functions the runtime rejects', () => {
      for (const name of ['abs', 'includes', 'keys', 'filter', 'map', 'length', 'Number', 'JSON', 'parseInt', 'typeof']) {
        expect(KNOWN_FUNCTIONS.has(name)).toBe(false);
      }
    });
  });

  describe('isKnownFunction', () => {
    it('should return true for known functions', () => {
      expect(isKnownFunction('date')).toBe(true);
      expect(isKnownFunction('uuid')).toBe(true);
      expect(isKnownFunction('json')).toBe(true);
      expect(isKnownFunction('lower')).toBe(true);
      expect(isKnownFunction('URLSearchParams')).toBe(true);
    });

    it('should return false for unknown functions', () => {
      expect(isKnownFunction('now')).toBe(false);
      expect(isKnownFunction('unknownFunc')).toBe(false);
      expect(isKnownFunction('myCustomFunction')).toBe(false);
      expect(isKnownFunction('')).toBe(false);
    });

    it('should be case-sensitive like the runtime', () => {
      expect(isKnownFunction('Date')).toBe(false);
      expect(isKnownFunction('url')).toBe(false);
    });
  });

  describe('DSUL_KEYWORDS', () => {
    it('should contain the grammar keywords', () => {
      for (const keyword of ['and', 'or', 'not', 'in', 'matches', 'equals', 'exists', 'true', 'false', 'null', 'undefined']) {
        expect(DSUL_KEYWORDS.has(keyword)).toBe(true);
      }
    });
  });

  describe('isDsulKeyword', () => {
    it('should match keywords case-insensitively like the runtime lexer', () => {
      expect(isDsulKeyword('and')).toBe(true);
      expect(isDsulKeyword('AND')).toBe(true);
      expect(isDsulKeyword('Matches')).toBe(true);
      expect(isDsulKeyword('TRUE')).toBe(true);
    });

    it('should return false for non-keywords', () => {
      expect(isDsulKeyword('myVar')).toBe(false);
      expect(isDsulKeyword('date')).toBe(false);
      expect(isDsulKeyword('android')).toBe(false);
      expect(isDsulKeyword('this')).toBe(false);
      expect(isDsulKeyword('')).toBe(false);
    });
  });
});
