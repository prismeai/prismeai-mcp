// Generated automatically by nearley, version 2.20.1
// http://github.com/Hardmath123/nearley
(function () {
function id(x) { return x[0]; }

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
var grammar = {
    Lexer: lexer,
    ParserRules: [
    {"name": "main", "symbols": ["expression"], "postprocess": id},
    {"name": "expression", "symbols": ["booleanExpression"], "postprocess": id},
    {"name": "booleanExpression", "symbols": ["equalityExpression"], "postprocess": id},
    {"name": "booleanExpression", "symbols": ["equalityExpression", (lexer.has("ws") ? {type: "ws"} : ws), "booleanOperator", (lexer.has("ws") ? {type: "ws"} : ws), "booleanExpression"], "postprocess": toConditionalExpression},
    {"name": "booleanOperator", "symbols": [(lexer.has("and") ? {type: "and"} : and)], "postprocess": id},
    {"name": "booleanOperator", "symbols": [(lexer.has("or") ? {type: "or"} : or)], "postprocess": id},
    {"name": "equalityExpression", "symbols": ["relationalExpression"], "postprocess": id},
    {"name": "equalityExpression", "symbols": ["relationalExpression", (lexer.has("ws") ? {type: "ws"} : ws), "equalityOperator", (lexer.has("ws") ? {type: "ws"} : ws), "equalityExpression"], "postprocess": toConditionalExpression},
    {"name": "equalityExpression", "symbols": ["relationalExpression", (lexer.has("ws") ? {type: "ws"} : ws), "suffixOperator"], "postprocess": toConditionalExpression},
    {"name": "equalityOperator", "symbols": [(lexer.has("equals") ? {type: "equals"} : equals)], "postprocess": id},
    {"name": "equalityOperator", "symbols": [(lexer.has("notEquals") ? {type: "notEquals"} : notEquals)], "postprocess": id},
    {"name": "equalityOperator", "symbols": [(lexer.has("matches") ? {type: "matches"} : matches)], "postprocess": id},
    {"name": "equalityOperator", "symbols": [(lexer.has("notMatches") ? {type: "notMatches"} : notMatches)], "postprocess": id},
    {"name": "equalityOperator", "symbols": [(lexer.has("inOperator") ? {type: "inOperator"} : inOperator)], "postprocess": id},
    {"name": "equalityOperator", "symbols": [(lexer.has("notInOperator") ? {type: "notInOperator"} : notInOperator)], "postprocess": id},
    {"name": "suffixOperator", "symbols": [(lexer.has("exists") ? {type: "exists"} : exists)], "postprocess": id},
    {"name": "suffixOperator", "symbols": [(lexer.has("notExists") ? {type: "notExists"} : notExists)], "postprocess": id},
    {"name": "relationalExpression", "symbols": ["unaryExpression"], "postprocess": id},
    {"name": "relationalExpression", "symbols": ["unaryExpression", (lexer.has("ws") ? {type: "ws"} : ws), (lexer.has("relationalOperator") ? {type: "relationalOperator"} : relationalOperator), (lexer.has("ws") ? {type: "ws"} : ws), "relationalExpression"], "postprocess": toConditionalExpression},
    {"name": "unaryExpression", "symbols": [(lexer.has("bang") ? {type: "bang"} : bang), "_", "unaryExpression"], "postprocess": ([,,node]) => new NegationExpression(node)},
    {"name": "unaryExpression", "symbols": ["AdditionSubstraction"], "postprocess": id},
    {"name": "unaryExpression", "symbols": ["boolean"], "postprocess": ([value]) => new BooleanConstant(value)},
    {"name": "unaryExpression", "symbols": ["nullLiteral"], "postprocess": ([value]) => new NullConstant(value)},
    {"name": "unaryExpression", "symbols": ["undefinedLiteral"], "postprocess": ([value]) => new Variable(value)},
    {"name": "unaryExpression", "symbols": ["string"], "postprocess": ([value]) => new StringConstant(value)},
    {"name": "unaryExpression", "symbols": ["regexLiteral"], "postprocess": id},
    {"name": "AdditionSubstraction", "symbols": ["AdditionSubstraction", "_", (lexer.has("plus") ? {type: "plus"} : plus), "_", "ModuloMultiplyDivide"], "postprocess": toMathematicalExpression},
    {"name": "AdditionSubstraction", "symbols": ["AdditionSubstraction", "_", (lexer.has("minus") ? {type: "minus"} : minus), "_", "ModuloMultiplyDivide"], "postprocess": toMathematicalExpression},
    {"name": "AdditionSubstraction", "symbols": ["ModuloMultiplyDivide"], "postprocess": id},
    {"name": "ModuloMultiplyDivide", "symbols": ["ModuloMultiplyDivide", "_", (lexer.has("modulo") ? {type: "modulo"} : modulo), "_", "Term"], "postprocess": toMathematicalExpression},
    {"name": "ModuloMultiplyDivide", "symbols": ["ModuloMultiplyDivide", "_", (lexer.has("multiply") ? {type: "multiply"} : multiply), "_", "Term"], "postprocess": toMathematicalExpression},
    {"name": "ModuloMultiplyDivide", "symbols": ["ModuloMultiplyDivide", "_", (lexer.has("divide") ? {type: "divide"} : divide), "_", "Term"], "postprocess": toMathematicalExpression},
    {"name": "ModuloMultiplyDivide", "symbols": ["ModuloMultiplyDivide", "_", (lexer.has("power") ? {type: "power"} : power), "_", "Term"], "postprocess": toMathematicalExpression},
    {"name": "ModuloMultiplyDivide", "symbols": ["Term"], "postprocess": id},
    {"name": "Term", "symbols": ["number"], "postprocess": ([value]) => new NumberConstant(value)},
    {"name": "Term", "symbols": ["variable"], "postprocess": id},
    {"name": "Term", "symbols": ["functionCall"], "postprocess": id},
    {"name": "Term", "symbols": [(lexer.has("openP") ? {type: "openP"} : openP), "_", "expression", "_", (lexer.has("closingP") ? {type: "closingP"} : closingP)], "postprocess": d => d[2]},
    {"name": "Term", "symbols": [(lexer.has("openCondBrackets") ? {type: "openCondBrackets"} : openCondBrackets), "_", "expression", "_", (lexer.has("closingCondBrackets") ? {type: "closingCondBrackets"} : closingCondBrackets)], "postprocess": d => d[2]},
    {"name": "variable", "symbols": [(lexer.has("dcbl") ? {type: "dcbl"} : dcbl), "variablePath", (lexer.has("dcbr") ? {type: "dcbr"} : dcbr)], "postprocess": ([,path]) => new Variable(path)},
    {"name": "variablePath", "symbols": [(lexer.has("word") ? {type: "word"} : word)], "postprocess": id},
    {"name": "variablePath", "symbols": ["variablePath", (lexer.has("openingBracket") ? {type: "openingBracket"} : openingBracket), "expression", (lexer.has("closingBracket") ? {type: "closingBracket"} : closingBracket)], "postprocess": d => [...arrayify(d[0]), d[2]]},
    {"name": "variablePath", "symbols": ["variablePath", (lexer.has("dot") ? {type: "dot"} : dot), (lexer.has("word") ? {type: "word"} : word)], "postprocess": d => [...arrayify(d[0]), d[2]]},
    {"name": "string", "symbols": [(lexer.has("dqstr") ? {type: "dqstr"} : dqstr)], "postprocess": retrieveActualString(`"`)},
    {"name": "string", "symbols": [(lexer.has("sqstr") ? {type: "sqstr"} : sqstr)], "postprocess": retrieveActualString(`'`)},
    {"name": "string", "symbols": [(lexer.has("word") ? {type: "word"} : word)], "postprocess": ([value]) => `${value}`},
    {"name": "number$ebnf$1", "symbols": [(lexer.has("minus") ? {type: "minus"} : minus)], "postprocess": id},
    {"name": "number$ebnf$1", "symbols": [], "postprocess": function(d) {return null;}},
    {"name": "number", "symbols": ["number$ebnf$1", (lexer.has("number") ? {type: "number"} : number)], "postprocess": ([minus, value]) => parseFloat(`${minus ? "-" : ""}${value}`)},
    {"name": "boolean", "symbols": [(lexer.has("true") ? {type: "true"} : true)], "postprocess": () => true},
    {"name": "boolean", "symbols": [(lexer.has("false") ? {type: "false"} : false)], "postprocess": () => false},
    {"name": "nullLiteral", "symbols": [(lexer.has("null") ? {type: "null"} : null)], "postprocess": () => null},
    {"name": "undefinedLiteral", "symbols": [(lexer.has("undefined") ? {type: "undefined"} : undefined)], "postprocess": () => undefined},
    {"name": "regexLiteral", "symbols": [(lexer.has("regex") ? {type: "regex"} : regex)], "postprocess": ([token]) => token.value},
    {"name": "functionParams", "symbols": ["_"], "postprocess": () => []},
    {"name": "functionParams", "symbols": ["functionArgs"], "postprocess": id},
    {"name": "functionArgs", "symbols": ["_", "unaryExpression", "_"], "postprocess": d => [d[1]]},
    {"name": "functionArgs", "symbols": ["functionArgs", (lexer.has("comma") ? {type: "comma"} : comma), "_", "unaryExpression", "_"], "postprocess": d => [...d[0], d[3]]},
    {"name": "optionalResultSubkey", "symbols": [], "postprocess": () => null},
    {"name": "optionalResultSubkey", "symbols": [(lexer.has("dot") ? {type: "dot"} : dot), (lexer.has("word") ? {type: "word"} : word)], "postprocess": d => d[1].value},
    {"name": "functionCall", "symbols": [(lexer.has("word") ? {type: "word"} : word), (lexer.has("openP") ? {type: "openP"} : openP), "functionParams", (lexer.has("closingP") ? {type: "closingP"} : closingP), "optionalResultSubkey"], "postprocess": 
        d => new FunctionCall({
            functionName: d[0].value,
            arguments: d[2],
            resultKey: d[4]
        })
                },
    {"name": "_$ebnf$1", "symbols": [(lexer.has("ws") ? {type: "ws"} : ws)], "postprocess": id},
    {"name": "_$ebnf$1", "symbols": [], "postprocess": function(d) {return null;}},
    {"name": "_", "symbols": ["_$ebnf$1"], "postprocess": () => null}
]
  , ParserStart: "main"
}
if (typeof module !== 'undefined'&& typeof module.exports !== 'undefined') {
   module.exports = grammar;
} else {
   window.grammar = grammar;
}
})();
