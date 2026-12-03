import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import ts from 'typescript';

/**
 * The specifiers of a module's runtime imports, of any form, with `import type` erased.
 * A dynamic import is `'import()'` and any `process` identifier or string is `'process'`.
 */
export const to_runtime_imports = (path: string): Array<string> => {
	const source = ts.createSourceFile(
		path,
		readFileSync(path, 'utf8'),
		ts.ScriptTarget.Latest,
		true
	);
	const specifiers: Array<string> = [];
	const visit = (node: ts.Node): void => {
		if (
			ts.isImportDeclaration(node) &&
			node.importClause?.phaseModifier !== ts.SyntaxKind.TypeKeyword
		) {
			specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
		} else if (ts.isExportDeclaration(node) && node.moduleSpecifier && !node.isTypeOnly) {
			specifiers.push((node.moduleSpecifier as ts.StringLiteral).text);
		} else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
			specifiers.push('import()');
		} else if ((ts.isIdentifier(node) || ts.isStringLiteralLike(node)) && node.text === 'process') {
			// a property too, like `globalThis.process`
			specifiers.push(node.text);
		}
		ts.forEachChild(node, visit);
	};
	visit(source);
	return specifiers;
};

export interface ModuleGraph {
	/** Every module visited, by absolute path. */
	seen: Set<string>;
	/** Each refused import as `<path>: <specifier>`. */
	refused: Array<string>;
}

/**
 * Walks a module's static runtime import graph through relative imports and the
 * `@fuzdev/fuz_util` and `@fuzdev/fuz_schema` modules, refusing any `.svelte` module and
 * every other specifier (`node:` ones, `process`, a dynamic import, other packages) unless
 * `allowed` lists it, which is then not walked.
 * @param entry - the module to start from, relative to the working directory
 * @param allowed - bare specifiers allowed without walking them
 */
export const walk_module_graph = (
	entry: string,
	allowed: ReadonlySet<string> = new Set()
): ModuleGraph => {
	const seen: Set<string> = new Set();
	const refused: Array<string> = [];
	const visit = (path: string): void => {
		if (seen.has(path)) return;
		seen.add(path);
		for (const specifier of to_runtime_imports(path)) {
			if (specifier.endsWith('.svelte')) {
				// gro's own runtime loads no `.svelte` module
				refused.push(`${path}: ${specifier}`);
			} else if (specifier.startsWith('./') || specifier.startsWith('../')) {
				visit(resolve(dirname(path), specifier));
			} else if (/^@fuzdev\/fuz_(?:util|schema)\//.test(specifier)) {
				visit(createRequire(path).resolve(specifier));
			} else if (!allowed.has(specifier)) {
				refused.push(`${path}: ${specifier}`);
			}
		}
	};
	visit(resolve(entry));
	return { seen, refused };
};
