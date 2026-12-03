import { afterEach, assert, beforeEach, test } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { walk_module_graph } from './module_graph_helpers.ts';

let dir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'fuz_blog_graph_test_'));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

test('walks relative modules and refuses a relative svelte module, a node import, and process', async () => {
	await writeFile(
		join(dir, 'entry.ts'),
		"import './a.ts';\nimport X from './X.svelte';\nexport { X };\n",
		'utf8'
	);
	await writeFile(
		join(dir, 'a.ts'),
		"import { join } from 'node:path';\nexport const a = join('a', String(process));\n",
		'utf8'
	);
	await writeFile(join(dir, 'X.svelte'), '<p>x</p>\n', 'utf8');
	const entry = join(dir, 'entry.ts');
	const { seen, refused } = walk_module_graph(entry);
	assert.deepEqual([...seen], [entry, join(dir, 'a.ts')]);
	assert.deepEqual(refused, [
		`${join(dir, 'a.ts')}: node:path`,
		`${join(dir, 'a.ts')}: process`,
		`${entry}: ./X.svelte`
	]);
});

test('allows a listed specifier without walking it', async () => {
	await writeFile(join(dir, 'entry.ts'), "import '@fuzdev/gro';\n", 'utf8');
	assert.deepEqual(walk_module_graph(join(dir, 'entry.ts'), new Set(['@fuzdev/gro'])).refused, []);
});
