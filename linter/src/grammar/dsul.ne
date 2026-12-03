# Copy of the runtime expression grammar (prisme.ai services/runtime/deps/condition-eval/grammar.ne
# @ d2209dc4b, first released in v27.7.2). Only the interpreter requires are stubbed: the linter checks
# syntax, it never evaluates. Rebuild with `npm run build:grammar` after syncing.

@{%
	// Moo lexer documention is here:
	// https://github.com/no-context/moo

	const moo = require("moo");

	// Keywords are resolved from whole words so that `android`, `index` or `origin` stay plain words.
	const keywords = new Set(["matches", "equals", "exists", "in", "and", "or", "null", "undefined", "true", "false"]);
	// `in` is a reserved word in the generated parser code
	const keywordType = (word) => keywords.has(word) ? (word === "in" ? "inOperator" : word) : undefined;
	const caseInsensitive = (word) => word.replace(/[a-z]/g, (c) => `[${c.toUpperCase()}${c}]`);
	const notOperator = (word) => ({
		match: new RegExp(`${caseInsensitive("not")}[ \\t\\r\\n]+${caseInsensitive(word)}(?![a-zA-Z0-9_])`),
		lineBreaks: true,
		// ConditionalExpression expects exactly "not <operator>"
		value: (text) => text.replace(/[ \t\r\n]+/, " "),
	});

	const lexer = moo.states({
		main: {
			dot: ".",
			openingBracket: "[",
			closingBracket: "]",
			comma: ",",
			openP: "(",
			closingP: ")",
			openCondBrackets: /\{\%/,
			closingCondBrackets: /\%\}/,
			ws: { match: /[ \t\r\n]+/, lineBreaks: true },
			// The lookahead keeps identifiers like `64b7f0c2a1` in one word instead of the number 64.
			number: /[0-9]+(?:\.[0-9]+)?(?:[eE][+-]?[0-9]+)?(?![a-zA-Z0-9_])/,
			// moo compiles rules with the `m` flag, so `^` would also match after a line break.
			regex: /(?:(?<![\s\S])|(?<=["'(]))\/(?:\\\/|[^\/\n])+\/[dgimsuy]*/,
			notMatches: notOperator("matches"),
			notEquals: [notOperator("equals"), /!==|!=/],
			notInOperator: notOperator("in"),
			notExists: notOperator("exists"),
			equals: /===|==|=/,
			relationalOperator: /<=|>=|>|</,
			bang: "!",
			and: "&&",
			or: "||",
			word: { match: /[a-zA-Z0-9_]+/, type: (word) => keywordType(word.toLowerCase()) },
			sqstr: /'.*?'/,
			dqstr: /".*?"/,
			dcbl: { match: "{{", push: "variable" },
			plus: "+",
			minus: "-",
			multiply: "*",
			power: "^",
			divide: "/",
			modulo: "%",
		},
		variable: {
			dcbl: { match: "{{", push: "variable" },
			openingBracket: "[",
			dot: ".",
			word: /[a-zA-Z0-9_$]+/,
			sqstr: /'.*?'/,
			dqstr: /".*?"/,
			closingBracket: "]",
			dcbr: { match: "}}", pop: true },
		},
	});
%}

# Pass your lexer with @lexer:
@lexer lexer

@{%
const Variable = class {};
const ConditionalExpression = class {};
const NegationExpression = class {};
const FunctionCall = class {};
const BooleanConstant = class {};
const NullConstant = class {};
const NumberConstant = class {};
const StringConstant = class {};
const MathematicalExpression = class {};

const arrayify = item => Array.isArray(item) ? item : [item];

const retrieveActualString = (seperator = "'") => ([value]) =>  { const [,group] = new RegExp(`${seperator}(.*)${seperator}`).exec(value); return group; }

const toConditionalExpression = (items) => new ConditionalExpression(items[0], items[4], items[2]);
const toMathematicalExpression = (data) => new MathematicalExpression({ leftTerm: data[0], op: data[2].value, rightTerm: data[4] });
%}

# Every construct is reachable through a single path so that each expression has exactly one parse.
# Whitespace (`_`) only appears between tokens, never at the edges of a rule.

main -> expression {% id %}

expression -> booleanExpression {% id %}

# `and` / `or` share one precedence level and are right-associative.
booleanExpression ->
        equalityExpression {% id %}
        | equalityExpression %ws booleanOperator %ws booleanExpression {% toConditionalExpression %}
booleanOperator -> %and {% id %} | %or {% id %}

equalityExpression ->
        relationalExpression {% id %}
        | relationalExpression %ws equalityOperator %ws equalityExpression {% toConditionalExpression %}
        | relationalExpression %ws suffixOperator {% toConditionalExpression %}
equalityOperator -> %equals {% id %} | %notEquals {% id %} | %matches {% id %} | %notMatches {% id %} | %inOperator {% id %} | %notInOperator {% id %}
suffixOperator -> %exists {% id %} | %notExists {% id %}

relationalExpression ->
        unaryExpression {% id %}
        | unaryExpression %ws %relationalOperator %ws relationalExpression {% toConditionalExpression %}

unaryExpression ->
        %bang _ unaryExpression {% ([,,node]) => new NegationExpression(node) %}
        | AdditionSubstraction {% id %}
        | boolean {% ([value]) => new BooleanConstant(value) %}
        | nullLiteral {% ([value]) => new NullConstant(value) %}
        | undefinedLiteral {% ([value]) => new Variable(value) %}
        | string {% ([value]) => new StringConstant(value) %}
        | regexLiteral {% id %}

# Math: `^` shares the `*` precedence level, all operators are left-associative.
AdditionSubstraction ->
        AdditionSubstraction _ %plus _ ModuloMultiplyDivide {% toMathematicalExpression %}
        | AdditionSubstraction _ %minus _ ModuloMultiplyDivide {% toMathematicalExpression %}
        | ModuloMultiplyDivide {% id %}

ModuloMultiplyDivide ->
        ModuloMultiplyDivide _ %modulo _ Term {% toMathematicalExpression %}
        | ModuloMultiplyDivide _ %multiply _ Term {% toMathematicalExpression %}
        | ModuloMultiplyDivide _ %divide _ Term {% toMathematicalExpression %}
        | ModuloMultiplyDivide _ %power _ Term {% toMathematicalExpression %}
        | Term {% id %}

Term ->
        number {% ([value]) => new NumberConstant(value) %}
        | variable {% id %}
        | functionCall {% id %}
        | %openP _ expression _ %closingP {% d => d[2] %}
        | %openCondBrackets _ expression _ %closingCondBrackets {% d => d[2] %}

variable -> %dcbl variablePath %dcbr {% ([,path]) => new Variable(path) %}

variablePath ->
        %word {% id %}
        | variablePath %openingBracket expression %closingBracket {% d => [...arrayify(d[0]), d[2]] %}
        | variablePath %dot %word {% d => [...arrayify(d[0]), d[2]] %}

string ->
        %dqstr {% retrieveActualString(`"`) %}
        | %sqstr {% retrieveActualString(`'`) %}
        | %word {% ([value]) => `${value}`  %}

number -> %minus:? %number {% ([minus, value]) => parseFloat(`${minus ? "-" : ""}${value}`) %}
boolean -> %true {% () => true %} | %false {% () => false %}
nullLiteral -> %null {% () => null %}
undefinedLiteral -> %undefined {% () => undefined %}
regexLiteral -> %regex {% ([token]) => token.value %}

# Functions
functionParams ->
        _ {% () => [] %}
        | functionArgs {% id %}

functionArgs ->
        _ unaryExpression _ {% d => [d[1]] %}
        | functionArgs %comma _ unaryExpression _ {% d => [...d[0], d[3]] %}

optionalResultSubkey ->
        null {% () => null %}
        | %dot %word {% d => d[1].value %}

functionCall ->
        %word %openP functionParams %closingP optionalResultSubkey
        {%
            d => new FunctionCall({
                functionName: d[0].value,
                arguments: d[2],
                resultKey: d[4]
            })
        %}

# Misc
_ -> %ws:? {% () => null %}
