import { afterEach, assert, beforeEach, describe, test } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { assert_rejects } from '@fuzdev/fuz_util/testing.ts';
import * as s from '@fuzdev/fuz_schema/schema.ts';
import { TaskError, type TaskContext } from '@fuzdev/gro';
import { fs, type FsDir } from '@fuzdev/gro/fs.ts';

import {
	BlogPostTaskArgs,
	UpdateBlogPostTaskArgs,
	create_blog_post_task,
	create_update_blog_post_task
} from '#lib/blog_tasks.ts';
import type { BlogConfig } from '#lib/blog_config.ts';
import { create_blog_config } from './blog_test_helpers.ts';
import { walk_module_graph } from './module_graph_helpers.ts';

const DATE = '2024-07-15T00:00:00.000Z';

describe('module graph', () => {
	// the grant-free gro modules a package may import on gro's own runtime
	const GRO_ALLOWED: ReadonlySet<string> = new Set(['@fuzdev/gro', '@fuzdev/gro/format_file.ts']);

	test('the task factories link no node, process, or other gro module', () => {
		const { seen, refused } = walk_module_graph('src/lib/blog_tasks.ts', GRO_ALLOWED);
		assert.deepEqual(refused, []);
		assert.ok(seen.has(resolve('src/lib/blog_helpers.ts')));
		assert.ok(!seen.has(resolve('src/lib/blog_init_helpers.ts')));
		assert.ok([...seen].some((path) => path.includes('/fuz_schema/')));
	});

	test("refuses init's helpers, which import the registry by path", () => {
		const { refused } = walk_module_graph('src/lib/blog_init_helpers.ts', GRO_ALLOWED);
		assert.ok(refused.some((r) => r.endsWith(': import()')));
	});

	test('refuses a node import', () => {
		const { refused } = walk_module_graph('src/lib/init.task.ts', GRO_ALLOWED);
		assert.ok(refused.some((r) => r.endsWith(': node:path')));
	});
});

describe('the post tasks', () => {
	let dir: string;
	let project: FsDir;
	const invoked: Array<string> = [];
	const logged: Array<string> = [];

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'fuz_blog_tasks_test_'));
		await mkdir(join(dir, 'src/routes/blog/1-one'), { recursive: true });
		await writeFile(
			join(dir, 'src/routes/blog/1-one/+page.svelte'),
			`<script lang="ts" module>\n\texport const post = {\n\t\tdate_published: '${DATE}',\n\t\tdate_modified: '${DATE}',\n\t};\n</script>\n`,
			'utf8'
		);
		project = await fs.open_dir(dir);
		invoked.length = 0;
		logged.length = 0;
	});

	afterEach(async () => {
		await rm(dir, { recursive: true, force: true });
	});

	// the context fields the post tasks read
	const to_context = <T>(task_args: T): TaskContext<T> =>
		({
			task_args,
			log: { info: (message: string) => logged.push(message) },
			invoke_task: async (name: string) => {
				invoked.push(name);
			}
		}) as unknown as TaskContext<T>;

	const blogs: Array<BlogConfig> = [create_blog_config(), create_blog_config('devlog')];

	test('create a post in the named blog, then run gen', async () => {
		const task = create_blog_post_task({ project, blogs });
		assert.equal(task.Args, BlogPostTaskArgs);
		const args = s.parse_or_throw(BlogPostTaskArgs, { _: [' Hello World '], date: DATE });
		await task.run(to_context(args));
		const path = join(project.path, 'src/routes/blog/2-hello-world/+page.svelte');
		const content = await readFile(path, 'utf8');
		assert.include(content, "from '@fuzdev/fuz_blog/blog.ts'");
		assert.include(content, `date_published: '${DATE}'`);
		assert.deepEqual(invoked, ['gen']);
		assert.deepEqual(logged, [`created blog post 2 (hello-world) at ${path}`]);

		await create_blog_post_task({ project, blogs, fuz_blog_import_path: '#lib' }).run(
			to_context(s.parse_or_throw(BlogPostTaskArgs, { _: ['Hi'], blog: 'devlog', slug: 'custom' }))
		);
		assert.include(
			await readFile(join(dir, 'src/routes/devlog/1-custom/+page.svelte'), 'utf8'),
			"from '#lib/blog.ts'"
		);
	});

	test("takes a blog's scaffold from its config", async () => {
		const task = create_blog_post_task({
			project,
			blogs: [{ ...create_blog_config(), scaffold: ({ slug }) => `<p>${slug}</p>` }]
		});
		await task.run(to_context(s.parse_or_throw(BlogPostTaskArgs, { _: ['Hi'] })));
		assert.include(
			await readFile(join(dir, 'src/routes/blog/2-hi/+page.svelte'), 'utf8'),
			'<p>hi</p>'
		);
	});

	test('update a post, then run gen', async () => {
		const task = create_update_blog_post_task({ project, blogs });
		assert.equal(task.Args, UpdateBlogPostTaskArgs);
		const date = '2024-07-16T00:00:00.000Z';
		await task.run(to_context(s.parse_or_throw(UpdateBlogPostTaskArgs, { _: ['one'], date })));
		const path = join(project.path, 'src/routes/blog/1-one/+page.svelte');
		assert.include(await readFile(path, 'utf8'), `date_modified: '${date}'`);
		assert.deepEqual(invoked, ['gen']);
		assert.deepEqual(logged, [`updated the date_modified of blog post 1 (one) at ${path}`]);
	});

	// a user error, which gro prints without a stack
	const assert_task_error = async (fn: () => Promise<unknown>, pattern: RegExp): Promise<void> => {
		assert.instanceOf(await assert_rejects(fn, pattern), TaskError);
	};

	test('refuse a missing argument, an invalid registry, and an unknown blog without writing', async () => {
		const post = create_blog_post_task({ project, blogs });
		const update = create_update_blog_post_task({ project, blogs });
		await assert_task_error(
			async () => post.run(to_context(s.parse_or_throw(BlogPostTaskArgs, {}))),
			/^post title is required, e\.g\. `gro task src\/routes\/post\.task\.ts "Hello world"`$/
		);
		await assert_task_error(
			async () => update.run(to_context(s.parse_or_throw(UpdateBlogPostTaskArgs, {}))),
			/^the post id, directory name, or slug is required/
		);
		for (const [bad_blogs, pattern] of [
			[[], /^expected the post tasks to be given a non-empty `blogs` array/],
			[[{ ...create_blog_config(), dirname: '../blog' }], /^invalid blog dirname "\.\.\/blog"/]
		] as const) {
			await assert_task_error(
				async () =>
					create_blog_post_task({ project, blogs: [...bad_blogs] }).run(
						to_context(s.parse_or_throw(BlogPostTaskArgs, { _: ['Hi'] }))
					),
				pattern
			);
			await assert_task_error(
				async () =>
					create_update_blog_post_task({ project, blogs: [...bad_blogs] }).run(
						to_context(s.parse_or_throw(UpdateBlogPostTaskArgs, { _: ['1'] }))
					),
				pattern
			);
		}
		await assert_task_error(
			async () =>
				post.run(to_context(s.parse_or_throw(BlogPostTaskArgs, { _: ['Hi'], blog: 'nope' }))),
			/^unknown blog "nope", expected one of: blog, devlog$/
		);
		assert.deepEqual(invoked, []);
		assert.equal(
			await readFile(join(dir, 'src/routes/blog/1-one/+page.svelte'), 'utf8'),
			`<script lang="ts" module>\n\texport const post = {\n\t\tdate_published: '${DATE}',\n\t\tdate_modified: '${DATE}',\n\t};\n</script>\n`
		);
	});

	test('reject a date that is not a UTC ISO datetime', () => {
		assert.ok(!s.parse(BlogPostTaskArgs, { _: ['Hi'], date: '2024-07-15' }).ok);
		assert.ok(!s.parse(UpdateBlogPostTaskArgs, { _: ['1'], date: 'tomorrow' }).ok);
	});
});
