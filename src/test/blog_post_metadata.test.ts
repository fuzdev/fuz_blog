import { assert, describe, test } from 'vitest';
import { format_file } from '@fuzdev/gro/format_file.ts';

import { parse_blog_post_metadata } from '#lib/blog_post_metadata.ts';
import { scaffold_blog_post } from '#lib/blog_helpers.ts';

const to_svelte = (script: string): string =>
	`<script lang="ts" module>\n${script}\n</script>\n\n<p>hi</p>\n`;

const parse_script = (script: string): unknown => parse_blog_post_metadata(to_svelte(script));

const parse_literal = (literal: string): unknown => parse_script(`export const post = ${literal};`);

// asserts the message up to what was found, then that text and its line
const assert_refuses = (text: string, message: string, found?: string, line?: number): void => {
	let error: unknown;
	try {
		parse_blog_post_metadata(text);
	} catch (err) {
		error = err;
	}
	assert(error instanceof Error, 'expected a refusal');
	assert.ok(
		error.message.startsWith(message + ', found '),
		`expected ${JSON.stringify(error.message)} to start with ${JSON.stringify(message)}`
	);
	if (found !== undefined) assert.include(error.message, `, found ${found} on line `);
	if (line !== undefined) assert.match(error.message, new RegExp(` on line ${line}$`));
};

const NOT_FIRST =
	'expected `export const post` as the first statement of the `<script module>` after its imports';
const NO_MODULE = 'expected a `<script module>` before the markup';
const NOT_ENDED = 'expected `;` after the value of `post`';
const NO_TYPE = 'expected the type of `post`, which must be a name like `BlogPostMetadata`';
const TYPE_NOT_ENDED =
	'expected `;` after the type of `post`, which must be a name like `BlogPostMetadata`';
const NO_EQUALS =
	'expected `=` after the type of `post`, which must be a name like `BlogPostMetadata`';
const not_literal = (label: string): string =>
	`expected \`${label}\` to be a literal - a string, number, boolean, \`null\`, array, or object`;

describe('parse_blog_post_metadata', () => {
	test('reads the post task scaffold, formatted or not', () => {
		const title = 'A "title" with \'quotes\', `ticks`, ${x}, \\ and 🖊️';
		const scaffold = scaffold_blog_post({
			title,
			blog_post_id: 1,
			slug: 'a',
			date: '2024-07-15T00:00:00.000Z',
			fuz_blog_import_path: '@fuzdev/fuz_blog'
		});
		const expected = {
			title,
			date_published: '2024-07-15T00:00:00.000Z',
			date_modified: '2024-07-15T00:00:00.000Z',
			summary: 'todo',
			tags: ['todo']
		};
		assert.deepEqual(parse_blog_post_metadata(scaffold), expected);
		assert.deepEqual(parse_blog_post_metadata(format_file(scaffold, { lang: 'svelte' })), expected);
	});
});

describe('literals', () => {
	// each is compared with what JS makes of it
	const literals: Array<[label: string, literal: string]> = [
		['an empty object', '{}'],
		['an empty array', '[]'],
		['strings', `{a: 'a', b: "b", c: \`c\`, d: '', e: \`\`}`],
		['other quotes in strings', `{a: '"\`', b: "'\`", c: \`'"\`}`],
		['comment and tag openers in strings', `{a: '// a', b: "/* b */", c: \`<!-- c -->\`}`],
		['a template literal with line breaks', '{a: `one\n\ttwo\n`}'],
		['a template literal with CRLF and CR line breaks', '{a: `one\r\ntwo\rthree`}'],
		['template literals nested in arrays and objects', '{a: [`a`, {b: `b`}], c: {d: [`d`]}}'],
		['dollars and braces', "{a: `$`, b: `{x}$`, c: `\\${x}`, d: `$\\{x}`, e: '${x}', f: `$$`}"],
		['simple escapes', String.raw`['\b\f\n\r\t\v\0', '\\ \' \" \` \a \$ \/']`],
		['hex and unicode escapes', String.raw`['\x41\u0041\u{41}\u{00041}\u{1f58a}', '\ud83d\udd8a']`],
		['a lone surrogate escape', String.raw`['\ud83d']`],
		['an escaped astral character', "['\\🖊']"],
		['line continuations', "['a\\\nb\\\r\nc\\\rd\\\u2028e\\\u2029f']"],
		['line separators in strings', "['\u2028\u2029', `\u2028`]"],
		['integers', '[0, 1, 10, 9007199254740991, -1, -0]'],
		['fractions and exponents', '[1.5, 5., .5, -.5, 1e3, 1E-3, 1.5e+3, 0.1, -1.5]'],
		['radix numbers', '[0xfF, 0o17, 0b101, -0x10]'],
		['booleans and null', '{a: true, b: false, c: null}'],
		['nested arrays and objects', '{a: [[], [1, [2]], {}], b: {c: {d: null}}}'],
		['trailing commas', "{a: ['a',], b: {c: 1,}, d: [[],],}"],
		['quoted keys', `{'a b': 1, "c": 2, '': 3, 'é\\n': 4}`],
		['identifier keys', '{$a: 1, _b: 2, é: 3, true: 4, constructor: 5, as: 6, satisfies: 7}'],
		['inherited keys', '{toString: 1, hasOwnProperty: 2, valueOf: 3}'],
		['comments', '/* a */ { // b\n a /* c */ : /* d */ 1 /* e */ , // f\n /* , */ } // g\n'],
		['a comment with the declaration', "{a: 1, /* export const post = {a: 2}; */ b: ['c' // ]\n]}"],
		['odd whitespace', '\ufeff\u00a0{\u2003a\u2028:\t1\r\n}'],
		['a bare string', "'a'"],
		['a bare number', '1']
	];
	test.each(literals)('%s', (_label, literal) => {
		// eslint-disable-next-line no-eval
		const expected: unknown = (0, eval)(`(${literal}\n)`);
		assert.deepStrictEqual(parse_literal(literal), expected);
	});

	test('is plain data', () => {
		const post = parse_literal('{a: {}}') as object;
		assert.strictEqual(Object.getPrototypeOf(post), Object.prototype);
	});

	const refused: Array<[label: string, literal: string, message: string, found?: string]> = [
		['a call', '{a: f()}', not_literal('post.a'), '"f()};"'],
		['`new`', '{a: new Date()}', not_literal('post.a')],
		['an identifier', '{a: b}', not_literal('post.a')],
		['`undefined`', '{a: undefined}', not_literal('post.a')],
		['`NaN`', '{a: NaN}', not_literal('post.a')],
		['a word that starts like a literal', '{a: trueish}', not_literal('post.a')],
		['an arrow function', '{a: () => 1}', not_literal('post.a')],
		['a regular expression', '{a: /b/}', not_literal('post.a')],
		['a parenthesized value', '({a: 1})', not_literal('post')],
		['a unary plus', '{a: +1}', not_literal('post.a')],
		['a negated non-number', "{a: -'1'}", not_literal('post.a')],
		['a logical not', '{a: !1}', not_literal('post.a')],
		['a bigint', '{a: 1n}', not_literal('post.a')],
		['a numeric separator', '{a: 1_000}', not_literal('post.a')],
		['a legacy octal', '{a: 010}', not_literal('post.a')],
		['a number followed by a word', '{a: 1e}', not_literal('post.a')],
		['a path in arrays', '{a: [1, {b: c}]}', not_literal('post.a[1].b')],
		['a path with a quoted key', "{'a b': c}", not_literal('post["a b"]')],
		['a missing value', '{a: }', not_literal('post.a'), '"};"'],
		['a substitution', '{a: `b${c}`}', 'expected a template literal without `${}`', '"${c}`};"'],
		[
			'a nested template',
			'{a: `b${`c`}`}',
			'expected a template literal without `${}`',
			'"${`c`}`};"'
		],
		['a tagged template', '{a: String.raw`b`}', not_literal('post.a')],
		['concatenation', "{a: 'b' + 'c'}", 'expected `,` or `}` after a literal in `post`'],
		['a method on a value', "{a: 'b'.trim()}", 'expected `,` or `}` after a literal in `post`'],
		['an index on a value', "{a: ['b'][0]}", 'expected `,` or `}` after a literal in `post`'],
		['a non-null assertion', "{a: 'b'!}", 'expected `,` or `}` after a literal in `post`'],
		['a conditional', '{a: true ? 1 : 2}', 'expected `,` or `}` after a literal in `post`'],
		['a division', '{a: 1 / 2}', 'expected `,` or `}` after a literal in `post`'],
		['arithmetic in an array', '{a: [1 + 2]}', 'expected `,` or `]` after a literal in `post.a`'],
		['a missing comma', '{a: 1 b: 2}', 'expected `,` or `}` after a literal in `post`', '"b: 2};"'],
		['an array hole', '{a: [1,,2]}', not_literal('post.a[1]')],
		['a spread element', '{a: [...b]}', not_literal('post.a[0]')],
		['a spread property', '{...a}', 'expected a plain `key: value` property in `post`'],
		['a shorthand', '{a}', 'expected a plain `key: value` property in `post`', '"a};"'],
		['a method', '{a() {}}', 'expected a plain `key: value` property in `post`'],
		['a getter', '{get a() { return 1; }}', 'expected a plain `key: value` property in `post`'],
		['a computed key', "{['a']: 1}", 'expected a plain `key: value` property in `post`'],
		['a template key', '{`a`: 1}', 'expected a plain `key: value` property in `post`'],
		['a numeric key', '{1: 1}', 'expected a plain `key: value` property in `post`'],
		['an escaped key', '{\\u0061: 1}', 'expected a plain `key: value` property in `post`'],
		['a nested object', '{a: {b}}', 'expected a plain `key: value` property in `post.a`'],
		['two commas', '{a: 1,,}', 'expected a plain `key: value` property in `post`'],
		['a duplicate key', "{a: 1, 'a': 2}", 'duplicate key `post["a"]`'],
		['`__proto__`', '{__proto__: {a: 1}}', 'unsupported key `post.__proto__`'],
		['a quoted `__proto__`', "{'__proto__': null}", 'unsupported key `post["__proto__"]`'],
		['an escaped `__proto__`', "{'__pro\\x74o__': null}", 'unsupported key `post["__proto__"]`'],
		['a line break in a string', "{a: 'b\nc'}", 'unterminated string'],
		['a carriage return in a string', "{a: 'b\rc'}", 'unterminated string'],
		['an unterminated string', "{a: 'b};", 'unterminated string'],
		['an unterminated template', '{a: `b};', 'unterminated string'],
		['an octal escape', String.raw`{a: '\1'}`, 'unsupported escape'],
		['a nul escape before a digit', String.raw`{a: '\01'}`, 'unsupported escape'],
		['a digit escape', String.raw`{a: '\8'}`, 'unsupported escape'],
		['a short hex escape', String.raw`{a: '\x4'}`, 'unsupported escape'],
		['a short unicode escape', String.raw`{a: '\u004'}`, 'unsupported escape'],
		['an escape beyond unicode', String.raw`{a: '\u{110000}'}`, 'unsupported escape'],
		['an unclosed object', '{a: 1', 'expected `,` or `}` after a literal in `post`'],
		['an unclosed array', '[1,', not_literal('post[1]')],
		['an unclosed comment', '{a: 1 /* }', 'expected `,` or `}` after a literal in `post`']
	];
	test.each(refused)('refuses %s', (_label, literal, message, found) => {
		assert_refuses(to_svelte(`export const post = ${literal};`), message, found, 2);
	});

	test('names the end of the script', () => {
		assert_refuses(
			'<script module>export const post = [1,</script>',
			not_literal('post[1]'),
			'the end',
			1
		);
	});

	test('counts lines of every kind in the file', () => {
		assert_refuses(
			'<!-- a\r\n-->\r<script module>\n\texport const post = {\r\n\t\ta: b\n};</script>',
			not_literal('post.a'),
			'"b"',
			5
		);
	});

	test('evaluates nothing', () => {
		const key = '__fuz_blog_test_evaluated';
		for (const literal of [
			`{a: globalThis.${key} = 1}`,
			`{get a() { return (globalThis.${key} = 1); }}`,
			`{[(globalThis.${key} = 1)]: 1}`,
			`{a: \`\${(globalThis.${key} = 1)}\`}`,
			`(() => (globalThis.${key} = 1))()`
		]) {
			assert.throws(() => parse_literal(literal));
		}
		assert.deepEqual(parse_script(`export const post = {a: 1};\nglobalThis.${key} = 1;`), { a: 1 });
		assert.ok(!(key in globalThis));
	});
});

describe('the declaration', () => {
	const accepted: Array<[label: string, script: string]> = [
		['a semicolon', 'export const post = {a: 1};'],
		['no semicolon at the end', 'export const post = {a: 1}'],
		['a semicolon after a comment', 'export const post = {a: 1} // b\n;'],
		['a satisfied type', 'export const post = {a: 1} satisfies A;'],
		['a satisfied type at the end', 'export const post = {a: 1} satisfies A'],
		['an asserted type', 'export const post = {a: 1} as A;'],
		['const', 'export const post = {a: 1} as const;'],
		['const and a satisfied type', 'export const post = {a: 1} as const satisfies A;'],
		['several types', 'export const post = {a: 1} as const satisfies A.B as unknown as C;'],
		['types over lines', 'export const post = {a: 1}\n\tsatisfies\n\tA\n;'],
		['a namespaced type', 'export const post = {a: 1} satisfies a.b.C;'],
		['a name that starts like an operator', 'export const post = {a: 1} as readonlyA;'],
		['comments around a type', 'export const post = {a: 1} /* b */ satisfies /* c */ A /* d */;'],
		['an annotation that could be an operator', 'export const post: abstract = {a: 1};'],
		['an annotation', 'export const post: A = {a: 1};'],
		['an annotation and a satisfied type', 'export const post: A = {a: 1} satisfies B;'],
		['an annotation of a namespaced type', 'export const post: a.b.C = {a: 1};'],
		['an annotation with a commented `=`', 'export const post: A /* = {a: 2} */ = {a: 1};'],
		['an annotation over lines', 'export const post:\n\tA\n\t= {a: 1};'],
		['comments between its words', 'export /* a */ const // b\npost /* = */ = /* c */ {a: 1};'],
		['no whitespace', 'export const post={a:1};'],
		['a line comment with it first', '// export const post = {a: 2};\nexport const post = {a: 1};'],
		[
			'a block comment with it first',
			'/*\nexport const post = {a: 2};\n*/\nexport const post = {a: 1};'
		],
		['it commented after', 'export const post = {a: 1};\n// export const post = {a: 2};'],
		['unreadable code after', 'export const post = {a: 1};\nconst b = `${/`/}`;'],
		['a stray semicolon first', ';export const post = {a: 1};'],
		['a side-effect import', "import './a.css';\nexport const post = {a: 1};"],
		['imports without semicolons', "import a from 'a'\nimport 'b'\nexport const post = {a: 1}"],
		[
			'every import form',
			`import a, {b, type c as d, 'e;}f' as g} from "h";
			import type {i} from 'i';
			import type j from 'j'; // from 'x'
			import * as k from 'k';
			import l, * as m from 'l';
			import {} from 'n';
			import {
				o, // }
			} from 'o';
			import from from 'p';
			import q from 'q.json' with {type: 'json'};
			export const post = {a: 1};`
		]
	];
	test.each(accepted)('takes %s', (_label, script) => {
		assert.deepEqual(parse_script(script), { a: 1 });
	});

	const refused: Array<[label: string, script: string, message: string]> = [
		['nothing', '', NOT_FIRST],
		['only imports', "import 'a';", NOT_FIRST],
		['a commented declaration', '/* export const post = {a: 1}; */', NOT_FIRST],
		['a declaration in a string', "const a = 'export const post = {a: 1};';", NOT_FIRST],
		['another statement first', 'const a = 1;\nexport const post = {a: 1};', NOT_FIRST],
		['a type first', 'type A = 1;\nexport const post = {a: 1};', NOT_FIRST],
		['another export first', 'export const a = 1;\nexport const post = {a: 1};', NOT_FIRST],
		['a longer name', 'export const posts = {a: 1};', NOT_FIRST],
		['`let`', 'export let post = {a: 1};', NOT_FIRST],
		['no export', 'const post = {a: 1};', NOT_FIRST],
		['an export list', 'export {post};', NOT_FIRST],
		['a re-export', "export {post} from './post.ts';", NOT_FIRST],
		['a pattern', 'export const {post} = {post: {a: 1}};', NOT_FIRST],
		['a dynamic import first', "import('a');", 'expected an import with a module specifier'],
		['`import.meta` first', 'import.meta;', 'expected an import with a module specifier'],
		['a TS import', "import a = require('a');", 'expected an import with a module specifier'],
		['an import without attributes', "import a from 'a' with b;", 'expected import attributes'],
		['an unclosed import', "import {a from 'a';", 'expected `}`'],
		['nested braces in an import', "import {a, {b}} from 'a';", 'expected `}`'],
		['an unclosed comment in an import', "import {a /* } from 'a';", 'expected `}`'],
		['no value', 'export const post;', 'expected a value for `post`'],
		['an annotation without a value', 'export const post: A;', NO_EQUALS],
		['an annotation to the end', 'export const post: A', NO_EQUALS],
		['an annotation before a statement', 'export const post: A\nconst a = {a: 1};', NO_EQUALS],
		[
			'an annotation with a commented value',
			'export const post: A // = {a: 2}\nconst b = {a: 1};',
			NO_EQUALS
		],
		['an annotation with an arrow after a name', 'export const post: A => B = {a: 1};', NO_EQUALS],
		['an annotation with type arguments', 'export const post: A<B> = {a: 1};', NO_EQUALS],
		['an annotation of a union', 'export const post: A | B = {a: 1};', NO_EQUALS],
		['an annotation of an intersection', 'export const post: A & B = {a: 1};', NO_EQUALS],
		['an annotation of an array', 'export const post: A[] = {a: 1};', NO_EQUALS],
		['an annotation with a spaced dot', 'export const post: A . B = {a: 1};', NO_EQUALS],
		['an annotation with a space after a dot', 'export const post: A. B = {a: 1};', NO_EQUALS],
		['an annotation that ends in a dot', 'export const post: A. = {a: 1};', NO_EQUALS],
		['an annotation of an object', 'export const post: {a: 1} = {a: 1};', NO_TYPE],
		['an annotation of a function', 'export const post: () => void = {a: 1};', NO_TYPE],
		['an annotation of a string', "export const post: 'A' = {a: 1};", NO_TYPE],
		['an annotation of a leading union', 'export const post: | A = {a: 1};', NO_TYPE],
		['an annotation without a type', 'export const post:  = {a: 1};', NO_TYPE],
		['an annotation of an operator', 'export const post: keyof A = {a: 1};', NO_EQUALS],
		[
			'an annotation of a constructor',
			'export const post: abstract\nnew () => A = {a: 1};',
			NO_EQUALS
		],
		['`==`', 'export const post == {a: 1};', 'expected a value for `post`'],
		['a member', 'export const post = {a: {b: 1}}.a;', NOT_ENDED],
		['an index on a new line', 'export const post = {a: 1}\n[0];', NOT_ENDED],
		['a call on a new line', 'export const post = {a: 1}\n(b);', NOT_ENDED],
		['a template on a new line', 'export const post = {a: 1}\n`b`;', NOT_ENDED],
		['an operator', 'export const post = {a: 1} || b;', NOT_ENDED],
		['an operator on a new line', 'export const post = {a: 1}\n&& b;', NOT_ENDED],
		['an operator word', 'export const post = {a: 1} in b;', NOT_ENDED],
		['an operator word on a new line', 'export const post = {a: 1}\ninstanceof b;', NOT_ENDED],
		['`in` on a new line', 'export const post = {a: 1}\nin b;', NOT_ENDED],
		['a second declarator', 'export const post = {a: 1}, b = 2;', NOT_ENDED],
		['an operator after a type', 'export const post = {a: 1} satisfies A && b;', TYPE_NOT_ENDED],
		['an or after a type', 'export const post = {a: 1} as A || b;', TYPE_NOT_ENDED],
		[
			'a conditional after a type',
			'export const post = {a: 1} satisfies A ? b : c;',
			TYPE_NOT_ENDED
		],
		['type arguments', 'export const post = {a: 1} satisfies A<B>;', TYPE_NOT_ENDED],
		['a union', 'export const post = {a: 1} satisfies A | B;', TYPE_NOT_ENDED],
		['a union over lines', 'export const post = {a: 1} satisfies A\n| B;', TYPE_NOT_ENDED],
		['an intersection', 'export const post = {a: 1} satisfies A & B;', TYPE_NOT_ENDED],
		['an array type', 'export const post = {a: 1} as A[];', TYPE_NOT_ENDED],
		[
			'an index on a new line after a type',
			'export const post = {a: 1} as A\n[0];',
			TYPE_NOT_ENDED
		],
		['a dot on a new line after a type', 'export const post = {a: 1} as A\n.b;', TYPE_NOT_ENDED],
		['a conditional type', 'export const post = {a: 1} as A extends B ? 1 : 2;', TYPE_NOT_ENDED],
		[
			'`extends` on a new line',
			'export const post = {a: 1} as A\nextends B ? 1 : 2;',
			TYPE_NOT_ENDED
		],
		['`is` on a new line', 'export const post = {a: 1} as A\nis B;', TYPE_NOT_ENDED],
		['`in` on a new line after a type', 'export const post = {a: 1} as A\nin b;', TYPE_NOT_ENDED],
		['a second declarator after a type', 'export const post = {a: 1} as A, b = 2;', TYPE_NOT_ENDED],
		[
			'a statement on its line after a type',
			'export const post = {a: 1} as A const b = 2;',
			TYPE_NOT_ENDED
		],
		['a union after const', 'export const post = {a: 1} as const | 4;', TYPE_NOT_ENDED],
		['an intersection after const', 'export const post = {a: 1} as const & 4;', TYPE_NOT_ENDED],
		[
			'a union on a new line after const',
			'export const post = {a: 1} as const\n| 4;',
			TYPE_NOT_ENDED
		],
		['an index after const', 'export const post = {a: 1} as const[0];', TYPE_NOT_ENDED],
		['an object type', 'export const post = {a: 1} satisfies {a: 1};', NO_TYPE],
		['a function type', 'export const post = {a: 1} satisfies () => void;', NO_TYPE],
		['a parenthesized type', 'export const post = {a: 1} satisfies (A);', NO_TYPE],
		['a string type', "export const post = {a: 1} as 'b';", NO_TYPE],
		['a leading union', 'export const post = {a: 1} satisfies | A;', NO_TYPE],
		['a missing type', 'export const post = {a: 1} satisfies ;', NO_TYPE],
		[
			'a constructor type over lines',
			'export const post = {a: 1} as abstract\nnew () => B && y;',
			TYPE_NOT_ENDED
		],
		['a type operator over lines', 'export const post = {a: 1} as keyof\nA && b;', TYPE_NOT_ENDED],
		['a statement after', 'export const post = {a: 1}\nexport const b = 2;', NOT_ENDED],
		[
			'a statement after a type',
			'export const post = {a: 1} satisfies A\nconst b = 2;',
			TYPE_NOT_ENDED
		],
		[
			'a statement after const',
			'export const post = {a: 1} as const\nconst b = 2;',
			TYPE_NOT_ENDED
		],
		['a brace after', 'export const post = {a: 1}\n{}', NOT_ENDED],
		[
			'a cast in the value',
			'export const post = {a: 1 as A};',
			'expected `,` or `}` after a literal in `post`'
		],
		[
			'const in the value',
			'export const post = {a: 3 as const | 4};',
			'expected `,` or `}` after a literal in `post`'
		],
		[
			'const in an array',
			'export const post = {a: [1] as const};',
			'expected `,` or `}` after a literal in `post`'
		],
		[
			'a satisfied type in an array',
			'export const post = [1 satisfies A];',
			'expected `,` or `]` after a literal in `post`'
		]
	];
	test.each(refused)('refuses %s', (_label, script, message) => {
		assert_refuses(to_svelte(script), message);
	});

	test('points at what is not a name in a type', () => {
		assert_refuses(
			to_svelte('export const post = {a: 1} satisfies A & {b: 2};'),
			TYPE_NOT_ENDED,
			'"& {b: 2};"',
			2
		);
	});

	test('points at the statement where `post` was expected', () => {
		assert_refuses(
			to_svelte("import 'a';\n\nexport let post = 1;"),
			NOT_FIRST,
			'"export let post = 1;"',
			4
		);
	});
});

describe('the module script', () => {
	const POST = 'export const post = {a: 1};';
	const DECOY = 'export const post = {a: 2};';
	const accepted: Array<[label: string, text: string]> = [
		['alone', `<script module>${POST}</script>`],
		['after whitespace and a byte order mark', `\ufeff\n\t<script module>${POST}</script>`],
		['with its attributes in any order', `<script module lang="ts">${POST}</script>`],
		['over lines', `<script\n\tlang='ts'\n\tmodule\n>${POST}</script\n>`],
		['in the legacy form', `<script context="module" lang="ts">${POST}</script>`],
		['in the legacy form unquoted', `<script context=module>${POST}</script>`],
		['after a comment', `<!-- <script module>${DECOY}</script> --><script module>${POST}</script>`],
		[
			'after the instance script',
			`<script lang="ts" generics="T extends Array<1>">\n\tconst a = '<script module>${DECOY}';\n</script>\n<script module>${POST}</script>`
		],
		[
			'after an instance script that only looks like a module',
			`<script data-module lang="module" type='module'>${DECOY}</script><script module>${POST}</script>`
		],
		[
			'after a style',
			`<style>a::after{content: '<script module>'}</style><script module>${POST}</script>`
		],
		['after options', `<svelte:options runes={true} /><script module>${POST}</script>`],
		[
			'after options with a closing tag',
			`<svelte:options namespace="svg"></svelte:options><script module>${POST}</script>`
		],
		[
			'before code samples',
			`<script module>${POST}</script>\n{'<script module>${DECOY}<\\/script>'}`
		]
	];
	test.each(accepted)('is found %s', (_label, text) => {
		assert.deepEqual(parse_blog_post_metadata(text), { a: 1 });
	});

	test('ends at its first closing tag, as in Svelte', () => {
		assert_refuses(
			`<script module>export const post = {a: '</script>'};</script>`,
			'unterminated string'
		);
	});

	const refused: Array<[label: string, text: string, message: string, found?: string]> = [
		['an empty file', '', NO_MODULE, 'the end'],
		['only markup', '<p>hi</p>', NO_MODULE, '"<p>hi</p>"'],
		['only a style', `<style module>${POST}</style>`, NO_MODULE, 'the end'],
		['only an instance script', `<script>${POST}</script>`, NO_MODULE, 'the end'],
		['a module script after the markup', `<p>hi</p><script module>${POST}</script>`, NO_MODULE],
		['a module script in text', `hi <script module>${POST}</script>`, NO_MODULE],
		['a tag that starts with script', `<scripts module>${POST}</scripts>`, NO_MODULE],
		['another case', `<SCRIPT module>${POST}</SCRIPT>`, NO_MODULE],
		['a commented script', `<!-- <script module>${POST}</script> -->`, NO_MODULE],
		['an unclosed comment', `<!-- <script module>${POST}</script>`, NO_MODULE],
		['an unclosed script', `<script module>${POST}`, 'expected a closing `</script>`'],
		[
			'an unclosed style',
			`<style><script module>${POST}</script>`,
			'expected a closing `</style>`'
		],
		['a self-closed script', '<script module />', 'expected an attribute of `<script>`'],
		['an unclosed tag', '<script module', 'expected an attribute of `<script>`'],
		[
			'a spread attribute',
			`<script {...a} module>${POST}</script>`,
			'expected an attribute of `<script>`'
		]
	];
	test.each(refused)('is not found in %s', (_label, text, message, found) => {
		assert_refuses(text, message, found);
	});
});
