import { format_file } from '@fuzdev/gro/format_file.ts';
import type { FsDir } from '@fuzdev/gro/fs.ts';
import { slugify } from '@fuzdev/fuz_util/path.ts';

import type { BlogConfig, BlogPostScaffoldOptions } from './blog_config.ts';
import {
	BLOG_POST_SLUG_PATTERN,
	find_blog_post_dir,
	list_blog_post_dirs,
	to_blog_route_path,
	to_blog_post_dirname,
	to_blog_post_path,
	to_next_blog_post_id,
	type BlogPostDir
} from './blog_post_dir.ts';
import type { BlogPostId } from './blog_post_id.ts';

/**
 * Creating and updating posts through a handle on the project directory, the core of
 * `blog_tasks.ts`'s tasks and of any script that drives them.
 * From gro it imports only `format_file` and types, and nothing from node, so it runs
 * wherever gro runs.
 *
 * @module
 */

/**
 * The default post scaffold of `create_blog_post`.
 * Override per-blog with `BlogConfig.scaffold`.
 */
export const scaffold_blog_post = (options: BlogPostScaffoldOptions): string => {
	const { title, date, fuz_blog_import_path } = options;
	return `
		<script lang="ts" module>
			import type {BlogPostMetadata} from '${fuz_blog_import_path}/blog.ts';

			export const post = {
				title: ${JSON.stringify(title)},
				date_published: '${date}',
				date_modified: '${date}',
				summary: 'todo',
				tags: ['todo'],
			} satisfies BlogPostMetadata;
		</script>

		<script lang="ts">
			import BlogPost from '${fuz_blog_import_path}/BlogPost.svelte';
		</script>

		<!-- This component is totally optional, you have full control over the page. -->
		<BlogPost {post}>
			<p>
				TODO content goes here
			</p>
		</BlogPost>
	`;
};

/**
 * Discovers a blog's posts, its `<id>-<slug>` subdirectories, sorted by id.
 * Ids may have gaps. Throws on an invalid post directory name, a duplicate id,
 * or a post directory without a `+page.svelte`.
 * @param project - the project directory
 * @param blog_dirname - the blog's `dirname`, from its `BlogConfig`
 */
export const collect_blog_post_dirs = async (
	project: Pick<FsDir, 'exists' | 'list'>,
	blog_dirname: string
): Promise<Array<BlogPostDir>> => {
	const blog_path = to_blog_route_path(blog_dirname);
	const post_dirs = await list_blog_post_dirs(project, blog_dirname);
	for (const post_dir of post_dirs) {
		if (!(await project.exists(to_blog_post_path(blog_path, post_dir)))) {
			throw new Error(
				`post directory ${blog_dirname}/${to_blog_post_dirname(post_dir)} has no +page.svelte`
			);
		}
	}
	return post_dirs;
};

/**
 * Derives a post slug from its title with fuz_util's `slugify`,
 * normalizing underscores to hyphens so it matches `BLOG_POST_SLUG_PATTERN`.
 * May return an empty string, e.g. for a title of only punctuation.
 */
export const to_blog_post_slug = (title: string): string =>
	slugify(title).replaceAll('_', '-').replace(/-+/g, '-').replace(/^-|-$/g, '');

export interface CreateBlogPostOptions {
	/**
	 * The project directory, like `fs.project` of gro's `fs.ts`.
	 * Posts are read and written beneath it, so a post outside it is refused.
	 */
	project: Pick<FsDir, 'path' | 'exists' | 'list' | 'mkdir' | 'write'>;
	/** The target blog, e.g. from `resolve_blog_config`. */
	config: BlogConfig;
	/** The post title. */
	title: string;
	/**
	 * The post slug. When omitted or empty, derived from `title` by `to_blog_post_slug`.
	 */
	slug?: string;
	/** ISO date used for both `date_published` and `date_modified`. */
	date: string;
	/** Import specifier for fuz_blog modules - `#lib` inside fuz_blog, `@fuzdev/fuz_blog` in consumers. */
	fuz_blog_import_path: string;
	/**
	 * Overrides the scaffold for this call, taking precedence over
	 * `config.scaffold`. Lets a consumer's script close over its own args
	 * (e.g. a `--model` flag) without widening `BlogPostScaffoldOptions`.
	 */
	scaffold?: (options: BlogPostScaffoldOptions) => string;
}

export interface CreatedBlogPost {
	blog_post_id: BlogPostId;
	/** Absolute path to the written `+page.svelte`, beneath the project's real path. */
	path: string;
	slug: string;
}

/**
 * Scaffolds and writes the next post file for `config` at `<id>-<slug>/+page.svelte`,
 * returning its id, path, and slug. The id is one more than the highest existing id.
 * Does not run `gen` - callers invoke that afterward (see `create_blog_post_task`).
 * @throws Error when no slug is given and none derives from `title`, the slug
 * does not match `BLOG_POST_SLUG_PATTERN`, or the post file appeared since its id was chosen
 */
export const create_blog_post = async (
	options: CreateBlogPostOptions
): Promise<CreatedBlogPost> => {
	const { project, config, title, date, fuz_blog_import_path } = options;
	const slug = options.slug || to_blog_post_slug(title);
	if (!slug) {
		throw new Error(
			`cannot derive a slug from the title ${JSON.stringify(title)} - pass one explicitly (\`--slug\` in the post task)`
		);
	}
	if (!BLOG_POST_SLUG_PATTERN.test(slug)) {
		throw new Error(
			`invalid slug ${JSON.stringify(slug)} - a slug is lowercase ASCII letters and digits in hyphen-separated runs`
		);
	}
	const blog_path = to_blog_route_path(config.dirname);
	const blog_post_id = to_next_blog_post_id(await collect_blog_post_dirs(project, config.dirname));
	const post_dir = { blog_post_id, slug };
	const scaffold = options.scaffold ?? config.scaffold ?? scaffold_blog_post;
	const content = format_file(scaffold({ title, blog_post_id, slug, date, fuz_blog_import_path }), {
		lang: 'svelte'
	});
	const post_path = to_blog_post_path(blog_path, post_dir);
	await project.mkdir(blog_path + '/' + to_blog_post_dirname(post_dir), { recursive: true });
	if ((await project.write(post_path, content, { create_new: true })) === 'exists') {
		throw new Error(`${post_path} was created since its id was chosen - run the task again`);
	}
	return { blog_post_id, path: project.path + '/' + post_path, slug };
};

export interface UpdateBlogPostOptions {
	/**
	 * The project directory, like `fs.project` of gro's `fs.ts`.
	 * Posts are read and written beneath it, so a post outside it is refused.
	 */
	project: Pick<FsDir, 'path' | 'exists' | 'list' | 'read_text' | 'write'>;
	/** The target blog, e.g. from `resolve_blog_config`. */
	config: BlogConfig;
	/**
	 * The post to update: its id, its `<id>-<slug>` directory name, or its slug
	 * (see `find_blog_post_dir`).
	 */
	query: string;
	/** ISO date written to `date_modified`. */
	date: string;
}

export interface UpdatedBlogPost {
	blog_post_id: BlogPostId;
	/** Absolute path to the updated `+page.svelte`, beneath the project's real path. */
	path: string;
	/** The post's slug, from its directory name. */
	slug: string;
}

/**
 * Rewrites the `date_modified` of an existing post file for `config`, returning
 * its id, path, and slug. Does not run `gen` - callers invoke that afterward (see
 * `create_update_blog_post_task`).
 * @throws Error when `query` finds no single post (see `find_blog_post_dir`), `date` is before the post's `date_published`
 * (when the file has exactly one quoted value to read), or the file has other than
 * exactly one quoted `date_modified` value to replace
 */
export const update_blog_post = async (
	options: UpdateBlogPostOptions
): Promise<UpdatedBlogPost> => {
	const { project, config, query, date } = options;
	const post_dir = find_blog_post_dir(
		await collect_blog_post_dirs(project, config.dirname),
		query,
		config.dirname
	);
	const post_path = to_blog_post_path(to_blog_route_path(config.dirname), post_dir);
	const path = project.path + '/' + post_path;
	const content = await project.read_text(post_path);
	// best effort: gen enforces the order on the loaded metadata, this only fails earlier
	// when the file has exactly one quoted `date_published` to read
	const published = [...content.matchAll(/date_published:\s*(['"])([^'"]*)\1/g)];
	if (published.length === 1) {
		const date_published = published[0]![2]!;
		if (Date.parse(date) < Date.parse(date_published)) {
			throw new Error(
				`date ${JSON.stringify(date)} is before the post's date_published ${JSON.stringify(date_published)} in ${path}`
			);
		}
	}
	const pattern = /date_modified:\s*(['"])[^'"]*\1/g;
	const match_count = content.match(pattern)?.length ?? 0;
	if (match_count !== 1) {
		throw new Error(
			`expected exactly one quoted \`date_modified\` value in ${path} to update, found ${match_count}`
		);
	}
	await project.write(post_path, content.replace(pattern, `date_modified: '${date}'`));
	return { blog_post_id: post_dir.blog_post_id, path, slug: post_dir.slug };
};
