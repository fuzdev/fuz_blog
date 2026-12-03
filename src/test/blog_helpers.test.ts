import { afterEach, assert, beforeEach, describe, test } from 'vitest';
import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assert_rejects } from '@fuzdev/fuz_util/testing.ts';
import { fs, type FsDir } from '@fuzdev/gro/fs.ts';

import {
	collect_blog_post_dirs,
	create_blog_post,
	to_blog_post_slug,
	update_blog_post
} from '#lib/blog_helpers.ts';
import { create_blog_config } from './blog_test_helpers.ts';

const config = create_blog_config();

const DATE = '2024-07-15T00:00:00.000Z';

let dir: string;
let blog_dir: string;
let project: FsDir;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), 'fuz_blog_test_'));
	await mkdir(join(dir, 'src/routes/blog'), { recursive: true });
	project = await fs.open_dir(dir);
	// the handle's real path, which the helpers report
	blog_dir = join(project.path, 'src/routes/blog');
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

const write_route = async (name: string, content = '<p>post</p>\n'): Promise<void> => {
	await mkdir(join(blog_dir, name), { recursive: true });
	await writeFile(join(blog_dir, name, '+page.svelte'), content, 'utf8');
};

describe('collect_blog_post_dirs', () => {
	test('returns an empty array for a missing blog directory', async () => {
		assert.deepEqual(await collect_blog_post_dirs(project, 'nope'), []);
	});

	test('finds post directories with gaps, sorted by id, ignoring other routes and files', async () => {
		await write_route('3-three');
		await write_route('1-one');
		await write_route('about');
		await mkdir(join(blog_dir, '[post=blog_post_id]'));
		await writeFile(join(blog_dir, 'feed.ts'), '', 'utf8');
		assert.deepEqual(await collect_blog_post_dirs(project, 'blog'), [
			{ blog_post_id: 1, slug: 'one' },
			{ blog_post_id: 3, slug: 'three' }
		]);
	});

	test('throws on a post directory without a +page.svelte', async () => {
		await mkdir(join(blog_dir, '1-one'));
		await assert_rejects(
			() => collect_blog_post_dirs(project, 'blog'),
			/blog\/1-one has no \+page\.svelte/
		);
	});

	test('throws on a bare id directory', async () => {
		await write_route('1');
		await assert_rejects(
			() => collect_blog_post_dirs(project, 'blog'),
			/invalid post directory name blog\/1 - expected `<id>-<slug>`/
		);
	});

	test('ignores a post directory that is a symlink', async () => {
		await write_route('1-one');
		await symlink('1-one', join(blog_dir, '2-linked'));
		assert.deepEqual(await collect_blog_post_dirs(project, 'blog'), [
			{ blog_post_id: 1, slug: 'one' }
		]);
		assert.deepEqual((await readdir(blog_dir)).sort(), ['1-one', '2-linked']);
	});

	test('follows a blog directory linked inside the project', async () => {
		await write_route('1-one');
		await symlink('blog', join(dir, 'src/routes/linked'));
		assert.deepEqual(await collect_blog_post_dirs(project, 'linked'), [
			{ blog_post_id: 1, slug: 'one' }
		]);
	});

	test('refuses a blog directory linked outside the project', async () => {
		const outside = await mkdtemp(join(tmpdir(), 'fuz_blog_outside_test_'));
		try {
			await mkdir(join(outside, '1-one'));
			await writeFile(join(outside, '1-one/+page.svelte'), '<p>post</p>\n', 'utf8');
			await symlink(outside, join(dir, 'src/routes/elsewhere'));
			await assert_rejects(() => collect_blog_post_dirs(project, 'elsewhere'), /outside/);
			await assert_rejects(
				() =>
					create_blog_post({
						project,
						config: create_blog_config('elsewhere'),
						title: 'Hi',
						date: DATE,
						fuz_blog_import_path: '#lib'
					}),
				/outside/
			);
			assert.deepEqual(await readdir(outside), ['1-one']);
		} finally {
			await rm(outside, { recursive: true, force: true });
		}
	});
});

describe('to_blog_post_slug', () => {
	test('slugifies a title', () => {
		assert.equal(to_blog_post_slug('Hello World'), 'hello-world');
	});

	test('normalizes underscores to hyphens', () => {
		assert.equal(to_blog_post_slug('Hello fuz_blog'), 'hello-fuz-blog');
		assert.equal(to_blog_post_slug('_a__b_'), 'a-b');
	});

	test('is empty for a title without slug characters', () => {
		assert.equal(to_blog_post_slug('!!!'), '');
	});
});

describe('create_blog_post', () => {
	test('writes the next post at <id>-<slug> after the highest id', async () => {
		await write_route('1-one');
		await write_route('4-four');
		const created = await create_blog_post({
			project,
			config,
			title: 'Hello World',
			date: DATE,
			fuz_blog_import_path: '#lib'
		});
		assert.equal(created.blog_post_id, 5);
		assert.equal(created.slug, 'hello-world');
		assert.equal(created.path, join(blog_dir, '5-hello-world', '+page.svelte'));
		const content = await readFile(created.path, 'utf8');
		assert.include(content, `date_modified: '${DATE}'`);
		assert.notInclude(content, 'slug');
	});

	test('reports the real path of a project opened through a link', async () => {
		const link = dir + '_link';
		await symlink(dir, link);
		try {
			const created = await create_blog_post({
				project: await fs.open_dir(link),
				config,
				title: 'Hi',
				date: DATE,
				fuz_blog_import_path: '#lib'
			});
			assert.equal(created.path, join(blog_dir, '1-hi', '+page.svelte'));
			assert.ok(!created.path.startsWith(link));
		} finally {
			await rm(link);
		}
	});

	test('refuses a post file that appeared since its id was chosen', async () => {
		await write_route('1-one');
		// a post file written between the listing and the write, as by a second run
		const racing = {
			path: project.path,
			exists: (path: string) => project.exists(path),
			list: (path?: string) => project.list(path),
			mkdir: async (path: string, options?: { recursive?: boolean }) => {
				await project.mkdir(path, options);
				await project.write(path + '/+page.svelte', '<p>theirs</p>\n');
			},
			write: (path: string, data: string, options?: { create_new?: boolean }) =>
				project.write(path, data, options)
		} as unknown as FsDir;
		await assert_rejects(
			() =>
				create_blog_post({
					project: racing,
					config,
					title: 'Hi',
					date: DATE,
					fuz_blog_import_path: '#lib'
				}),
			/^src\/routes\/blog\/2-hi\/\+page\.svelte was created since its id was chosen - run the task again$/
		);
		assert.equal(await readFile(join(blog_dir, '2-hi/+page.svelte'), 'utf8'), '<p>theirs</p>\n');
	});

	test('derives the slug from the title when the given slug is empty', async () => {
		const created = await create_blog_post({
			project,
			config,
			title: 'Hi There',
			slug: '',
			date: DATE,
			fuz_blog_import_path: '#lib'
		});
		assert.equal(created.slug, 'hi-there');
	});

	test('takes a slug override', async () => {
		const created = await create_blog_post({
			project,
			config,
			title: '!!!',
			slug: 'bangs',
			date: DATE,
			fuz_blog_import_path: '#lib'
		});
		assert.equal(created.path, join(blog_dir, '1-bangs', '+page.svelte'));
	});

	test('passes the id and slug to a custom scaffold', async () => {
		const created = await create_blog_post({
			project,
			config,
			title: 'Hi',
			date: DATE,
			fuz_blog_import_path: '#lib',
			scaffold: ({ blog_post_id, slug }) => `<p>${blog_post_id} ${slug}</p>`
		});
		assert.include(await readFile(created.path, 'utf8'), '<p>1 hi</p>');
	});

	test('throws on an empty or invalid slug without writing', async () => {
		for (const [title, slug, pattern] of [
			['!!!', undefined, /^cannot derive a slug from the title "!!!" - pass one explicitly/],
			// an empty slug counts as not given
			['!!!', '', /^cannot derive a slug from the title "!!!"/],
			['Hi', 'Bad Slug', /^invalid slug "Bad Slug" - a slug is .*runs$/],
			['Hi', '-a', /^invalid slug "-a"/]
		] as const) {
			await assert_rejects(
				() =>
					create_blog_post({
						project,
						config,
						title,
						slug,
						date: DATE,
						fuz_blog_import_path: '#lib'
					}),
				pattern
			);
		}
		assert.deepEqual(await readdir(blog_dir), []);
	});
});

describe('update_blog_post', () => {
	const post_content = (date_modified: string): string =>
		`<script lang="ts" module>\n\texport const post = {\n\t\ttitle: 'Hi',\n\t\tdate_modified: ${date_modified},\n\t};\n</script>\n`;

	test('rewrites date_modified in the post with the id', async () => {
		await write_route('2-two', post_content(`'2020-01-01T00:00:00.000Z'`));
		const updated = await update_blog_post({ project, config, query: '2', date: DATE });
		assert.deepEqual(updated, {
			blog_post_id: 2,
			path: join(blog_dir, '2-two', '+page.svelte'),
			slug: 'two'
		});
		assert.include(await readFile(updated.path, 'utf8'), `date_modified: '${DATE}',`);
	});

	test('finds the post by directory name or slug', async () => {
		await write_route('1-one', post_content(`'2020-01-01T00:00:00.000Z'`));
		await write_route('2-two', post_content(`'2020-01-01T00:00:00.000Z'`));
		assert.equal(
			(await update_blog_post({ project, config, query: '2-two', date: DATE })).blog_post_id,
			2
		);
		assert.equal(
			(await update_blog_post({ project, config, query: 'one', date: DATE })).blog_post_id,
			1
		);
	});

	test('accepts a double-quoted value', async () => {
		await write_route('1-one', post_content(`"2020-01-01T00:00:00.000Z"`));
		const updated = await update_blog_post({ project, config, query: '1', date: DATE });
		assert.include(await readFile(updated.path, 'utf8'), `date_modified: '${DATE}',`);
	});

	test('throws when no post has the id', async () => {
		await write_route('1-one', post_content(`'x'`));
		await assert_rejects(
			() => update_blog_post({ project, config, query: '2', date: DATE }),
			/^no blog post with id 2$/
		);
	});

	test("throws on a date before the post's date_published, without writing", async () => {
		const content =
			`<script lang="ts" module>\n\texport const post = {\n\t\tdate_published: '${DATE}',\n` +
			`\t\tdate_modified: '${DATE}',\n\t};\n</script>\n`;
		await write_route('1-one', content);
		await assert_rejects(
			() => update_blog_post({ project, config, query: '1', date: '2024-07-14T23:59:59.999Z' }),
			/is before the post's date_published "2024-07-15T00:00:00\.000Z"/
		);
		assert.equal(await readFile(join(blog_dir, '1-one', '+page.svelte'), 'utf8'), content);
		// the same instant passes
		await update_blog_post({ project, config, query: '1', date: '2024-07-15T00:00:00Z' });
	});

	test('throws unless exactly one date_modified matches', async () => {
		await write_route('1-one', post_content('some_variable'));
		await write_route('2-two', post_content(`'a'`) + post_content(`'b'`));
		for (const [query, count] of [
			['1', 0],
			['2', 2]
		] as const) {
			await assert_rejects(
				() => update_blog_post({ project, config, query, date: DATE }),
				new RegExp(`found ${count}$`)
			);
		}
	});
});
