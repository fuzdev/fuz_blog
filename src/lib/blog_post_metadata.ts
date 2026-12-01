/**
 * Reads a post's metadata out of its `+page.svelte` text as data, for `create_blog_gen`.
 * Free of node, gro, and Svelte imports.
 *
 * The grammar is small so that a post is either read exactly or refused: the `<script module>`
 * comes before any markup, `export const post` is its first statement after the imports, and the
 * value is a literal. Nothing is ever evaluated or imported. The value is the literal as written,
 * which catches mistakes but says nothing about what the page does with `post` at runtime:
 * a later statement or a preprocessor that changes it isn't seen.
 *
 * @module
 */

/**
 * Parses the `export const post` literal of a post's `<script module>`, unvalidated -
 * `create_blog_gen_outputs` parses it as `BlogPostMetadata`.
 * A literal is a string, a template literal without `${}`, a number, a boolean, `null`,
 * or an array or object of literals, with comments and trailing commas. Types are skipped when
 * they're names like `BlogPostMetadata` or `a.B`: an annotation on `post`, and any `as` and
 * `satisfies` after the whole value. The declaration ends in `;`, or the script ends with it.
 * @param text - the post's `+page.svelte` source
 * @returns the value of `post` as plain data
 * @throws Error naming what isn't a literal, or what else couldn't be read, and its line
 */
export const parse_blog_post_metadata = (text: string): unknown => {
	const { start, end } = find_module_script(text);
	const reader = new Reader(text.slice(0, end), start);
	skip_imports(reader);
	const declared_at = reader.index;
	for (const word of ['export', 'const', 'post']) {
		reader.skip_trivia();
		if (reader.take_word(word)) continue;
		reader.index = declared_at;
		reader.fail(
			'expected `export const post` as the first statement of the `<script module>` after its imports'
		);
	}
	reader.skip_trivia();
	const annotated = !!reader.take(/:/y);
	if (annotated) skip_type_name(reader);
	reader.skip_trivia();
	if (!reader.take(/=(?![=>])/y)) {
		reader.fail(annotated ? `expected \`=\` after ${TYPE_OF_POST}` : 'expected a value for `post`');
	}
	const value = read_value(reader, 'post');
	const cast = skip_casts(reader);
	// the literal must be the whole value, and only a `;` or the end leaves nothing to continue it
	if (reader.done || reader.take(/;/y)) return value;
	return reader.fail(`expected \`;\` after ${cast ? TYPE_OF_POST : 'the value of `post`'}`);
};

const TYPE_OF_POST = 'the type of `post`, which must be a name like `BlogPostMetadata`';

const IDENTIFIER = /[\p{ID_Start}$_][\p{ID_Continue}$]*/uy;

const TRIVIA = /(?:\s+|\/\/[^\n\r\u2028\u2029]*|\/\*[\s\S]*?\*\/)*/y;

const NUMBER =
	/-?(?:0[xX][\da-fA-F]+|0[oO][0-7]+|0[bB][01]+|(?:(?:0|[1-9]\d*)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)(?![\p{ID_Continue}$.\\])/uy;

// A cursor over the source, its patterns sticky.
class Reader {
	readonly text: string;
	index: number;

	constructor(text: string, index: number) {
		this.text = text;
		this.index = index;
	}

	get done(): boolean {
		return this.index >= this.text.length;
	}

	get rest(): string {
		return this.text.slice(this.index);
	}

	peek(): string | undefined {
		return this.text[this.index];
	}

	take(pattern: RegExp): RegExpExecArray | null {
		pattern.lastIndex = this.index;
		const matched = pattern.exec(this.text);
		if (matched) this.index += matched[0].length;
		return matched;
	}

	take_word(word: string): boolean {
		const { index } = this;
		if (this.take(IDENTIFIER)?.[0] === word) return true;
		this.index = index;
		return false;
	}

	// skips whitespace and comments
	skip_trivia(): void {
		this.take(TRIVIA);
	}

	fail(message: string): never {
		const line = this.text.slice(0, this.index).split(/\r\n|[\n\r]/).length;
		const found = /^[^\n\r]{0,40}/.exec(this.rest)![0].trim();
		throw new Error(
			`${message}, found ${found ? JSON.stringify(found) : this.done ? 'the end' : 'a line break'} on line ${line}`
		);
	}
}

// Finds the `<script module>` among what Svelte takes before the markup: comments, scripts,
// styles, and `<svelte:options>`. Stopping at the markup means a script tag that's only text
// in it, like a code sample, is never taken for one.
const find_module_script = (text: string): { start: number; end: number } => {
	const reader = new Reader(text, 0);
	for (;;) {
		reader.take(/(?:\s+|<!--[\s\S]*?-->)*/y);
		const tag = reader.take(/<(script|style|svelte:options)(?=[\s/>])/y)?.[1];
		if (!tag) return reader.fail('expected a `<script module>` before the markup');
		let is_module = false;
		for (;;) {
			reader.take(/\s*/y);
			if (reader.take(/>/y)) break;
			if (tag === 'svelte:options' && reader.take(/\/(?=>)/y)) continue;
			const attribute = reader.take(
				/([^\s=>/"'{}]+)(?:\s*=\s*("[^"]*"|'[^']*'|\{[^{}]*\}|[^\s=>"'{}]+))?/y
			);
			if (!attribute) return reader.fail(`expected an attribute of \`<${tag}>\``);
			const [, name, value] = attribute;
			if (name === 'module' || (name === 'context' && /^["']?module["']?$/.test(value ?? ''))) {
				is_module = true;
			}
		}
		if (tag === 'svelte:options') {
			reader.take(/\s*<\/svelte:options\s*>/y);
			continue;
		}
		// as in Svelte, the first closing tag ends it, wherever it is
		const close = new RegExp(`</${tag}\\s*>`, 'g');
		close.lastIndex = reader.index;
		const closed = close.exec(text);
		if (!closed) return reader.fail(`expected a closing \`</${tag}>\``);
		if (tag === 'script' && is_module) return { start: reader.index, end: closed.index };
		reader.index = closed.index + closed[0].length;
	}
};

const skip_imports = (reader: Reader): void => {
	for (;;) {
		reader.skip_trivia();
		if (reader.take(/;/y)) continue;
		const { index } = reader;
		if (!reader.take_word('import')) return;
		for (;;) {
			reader.skip_trivia();
			if (reader.peek() === '{') {
				skip_braces(reader);
			} else if (is_quote(reader.peek())) {
				// outside of braces, the module specifier
				read_string(reader);
				break;
			} else if (!reader.take(IDENTIFIER) && !reader.take(/[,*]/y)) {
				reader.index = index;
				reader.fail('expected an import with a module specifier');
			}
		}
		reader.skip_trivia();
		if (reader.take_word('with')) {
			reader.skip_trivia();
			if (reader.peek() !== '{') reader.fail('expected import attributes');
			skip_braces(reader);
		}
	}
};

// Skips an import's braces, which hold no others.
const skip_braces = (reader: Reader): void => {
	reader.index++;
	for (;;) {
		reader.skip_trivia();
		if (reader.take(/\}/y)) return;
		if (is_quote(reader.peek())) read_string(reader);
		else if (!reader.take(/[^{}/]/y)) reader.fail('expected `}`');
	}
};

// Skips any `as` and `satisfies` and their types, returning whether there were any.
// The `const` of `as const` is read as a name.
const skip_casts = (reader: Reader): boolean => {
	for (let cast = false; ; cast = true) {
		reader.skip_trivia();
		if (!reader.take_word('as') && !reader.take_word('satisfies')) return cast;
		skip_type_name(reader);
	}
};

const skip_type_name = (reader: Reader): void => {
	reader.skip_trivia();
	if (!reader.take(IDENTIFIER)) reader.fail(`expected ${TYPE_OF_POST}`);
	while (reader.take(/\.(?=[\p{ID_Start}$_])/uy)) reader.take(IDENTIFIER);
};

// `label` names the value in errors
const read_value = (reader: Reader, label: string): unknown => {
	reader.skip_trivia();
	const c = reader.peek();
	return is_quote(c)
		? read_string(reader)
		: c === '['
			? read_array(reader, label)
			: c === '{'
				? read_object(reader, label)
				: read_primitive(reader, label);
};

const read_primitive = (reader: Reader, label: string): number | boolean | null => {
	const number = reader.take(NUMBER)?.[0];
	if (number !== undefined) {
		return number.startsWith('-') ? -Number(number.slice(1)) : Number(number);
	}
	if (reader.take_word('true')) return true;
	if (reader.take_word('false')) return false;
	if (reader.take_word('null')) return null;
	return reader.fail(
		`expected \`${label}\` to be a literal - a string, number, boolean, \`null\`, array, or object`
	);
};

const read_array = (reader: Reader, label: string): Array<unknown> => {
	const array: Array<unknown> = [];
	reader.index++;
	for (;;) {
		reader.skip_trivia();
		if (reader.take(/\]/y)) return array;
		array.push(read_value(reader, `${label}[${array.length}]`));
		read_separator(reader, ']', label);
	}
};

const read_object = (reader: Reader, label: string): Record<string, unknown> => {
	const object: Record<string, unknown> = {};
	reader.index++;
	for (;;) {
		reader.skip_trivia();
		if (reader.take(/\}/y)) return object;
		const { index } = reader;
		const c = reader.peek();
		const identifier = reader.take(IDENTIFIER)?.[0];
		const key = identifier ?? (c === '"' || c === "'" ? read_string(reader) : undefined);
		reader.skip_trivia();
		if (key === undefined || !reader.take(/:/y)) {
			reader.index = index;
			return reader.fail(`expected a plain \`key: value\` property in \`${label}\``);
		}
		const key_label =
			identifier === undefined ? `${label}[${JSON.stringify(key)}]` : `${label}.${key}`;
		// a literal's `__proto__` sets the prototype, and a repeated key is a mistake
		if (key === '__proto__' || Object.hasOwn(object, key)) {
			reader.index = index;
			return reader.fail(
				key === '__proto__' ? `unsupported key \`${key_label}\`` : `duplicate key \`${key_label}\``
			);
		}
		object[key] = read_value(reader, key_label);
		read_separator(reader, '}', label);
	}
};

const read_separator = (reader: Reader, closer: string, label: string): void => {
	reader.skip_trivia();
	if (reader.take(/,/y) || reader.peek() === closer) return;
	reader.fail(`expected \`,\` or \`${closer}\` after a literal in \`${label}\``);
};

const is_quote = (c: string | undefined): c is '"' | "'" | '`' =>
	c === '"' || c === "'" || c === '`';

const SIMPLE_ESCAPES: Record<string, string> = {
	b: '\b',
	f: '\f',
	n: '\n',
	r: '\r',
	t: '\t',
	v: '\v'
};

// Reads a string or a template literal without substitutions, decoding its escapes.
const read_string = (reader: Reader): string => {
	const { index } = reader;
	const quote = reader.peek()!;
	reader.index++;
	let value = '';
	for (;;) {
		const chunk = reader.take(/[^"'`\\$\n\r]+/y);
		if (chunk) value += chunk[0];
		const c = reader.peek();
		if (c === undefined || (quote !== '`' && (c === '\n' || c === '\r'))) {
			reader.index = index;
			return reader.fail('unterminated string');
		}
		if (c === '\\') {
			value += read_escape(reader);
			continue;
		}
		if (quote === '`') {
			if (reader.take(/\$\{/y)) {
				reader.index -= 2;
				return reader.fail('expected a template literal without `${}`');
			}
			// a template's line breaks are `\n` however the file writes them
			if (reader.take(/\r\n?/y)) {
				value += '\n';
				continue;
			}
		}
		reader.index++;
		if (c === quote) return value;
		value += c;
	}
};

const read_escape = (reader: Reader): string => {
	// a line continuation
	if (reader.take(/\\(?:\r\n|[\n\r\u2028\u2029])/y)) return '';
	const hex = reader.take(/\\(?:x([\da-fA-F]{2})|u([\da-fA-F]{4})|u\{([\da-fA-F]+)\})/y);
	if (hex) {
		const code = parseInt((hex[1] ?? hex[2] ?? hex[3])!, 16);
		if (code <= 0x10ffff) return String.fromCodePoint(code);
		reader.index -= hex[0].length;
	}
	if (reader.take(/\\0(?!\d)/y)) return '\0';
	const c = reader.text[reader.index + 1];
	if (c === undefined || /[\dux]/.test(c)) return reader.fail('unsupported escape');
	reader.index += 2;
	return Object.hasOwn(SIMPLE_ESCAPES, c) ? SIMPLE_ESCAPES[c]! : c;
};
