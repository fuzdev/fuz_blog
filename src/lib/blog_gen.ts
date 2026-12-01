import type { FsReadDir } from '@fuzdev/gro/fs.ts';
import * as s from '@fuzdev/fuz_schema/schema.ts';
import { to_error_message } from '@fuzdev/fuz_util/error.ts';

import { create_atom_feed } from './feed.ts';
import { BlogFeed, BlogPostMetadata, resolve_blog_feed_item, to_blog_feed_url } from './blog.ts';
import { validate_blog_configs, type BlogConfig } from './blog_config.ts';
import {
	resolve_blog_post_dirs,
	to_blog_route_path,
	to_blog_post_dirname,
	to_blog_post_path,
	type BlogPostDir
} from './blog_post_dir.ts';
import { parse_blog_post_metadata } from './blog_post_metadata.ts';

/**
 * The generator a project's `blog.gen.ts` exports, `create_blog_gen`, and its pure half,
 * `create_blog_gen_outputs`. Reads only through the directory handle it's given and imports
 * only types from gro, and no node or Svelte, so it runs wherever gro runs a genfile.
 *
 * @module
 */

/**
 * The options of `create_blog_gen`, a capability beside its data.
 */
export interface CreateBlogGenOptions {
	/**
	 * The project directory, like `fs.project.readonly()` of gro's `fs.ts`. Only read.
	 */
	project: Pick<FsReadDir, 'path' | 'exists' | 'list' | 'read_text_if_exists'>;
	/**
	 * The blogs registry, imported from `src/routes/blogs.ts`.
	 */
	blogs: Array<BlogConfig>;
	/**
	 * Import specifier for fuz_blog modules in the generated files -
	 * `#lib` inside fuz_blog itself.
	 * @default '@fuzdev/fuz_blog'
	 */
	import_path?: string;
}

/**
 * What `create_blog_gen` returns, a gro `Gen`.
 */
export interface BlogGen {
	generate: (ctx: { origin_path: string }) => Promise<Array<BlogGenOutput>>;
	inputs: { patterns: Array<string> };
}

/**
 * Creates the `gen` export of a project's genfile, which generates each registered blog's
 * `feed.xml`, `feed.ts`, and the `[post=blog_post_id]` route redirecting bare post ids to
 * their canonical `<id>-<slug>` paths (see `create_blog_gen_outputs`). Each post's metadata is
 * read from its source by `parse_blog_post_metadata`, so no post is imported. Creating it
 * never throws: the returned `generate` rejects on an empty or invalid registry (see
 * `validate_blog_configs`) and on a post it can't read.
 * @example
 * ```ts
 * // src/routes/blog.gen.ts
 * import {fs} from '@fuzdev/gro/fs.ts';
 * import {create_blog_gen} from '@fuzdev/fuz_blog/blog_gen.ts';
 * // ...and the `blogs` export of `src/routes/blogs.ts`
 *
 * export const gen = create_blog_gen({project: fs.project.readonly(), blogs});
 * ```
 */
export const create_blog_gen = (options: CreateBlogGenOptions): BlogGen => {
	const { project, blogs, import_path = '@fuzdev/fuz_blog' } = options;
	return {
		generate: async ({ origin_path }) => {
			if (!Array.isArray(blogs) || blogs.length === 0) {
				throw new Error(
					`expected \`create_blog_gen\` in ${origin_path} to be given a non-empty \`blogs\` array`
				);
			}
			// before any path is read from a `dirname`
			validate_blog_configs(blogs);
			return create_blog_gen_outputs({
				dir: project.path,
				fuz_blog_import_path: import_path,
				origin_path,
				blogs: await Promise.all(blogs.map((config) => read_blog_gen_input(project, config)))
			});
		},
		inputs: { patterns: to_post_patterns(blogs) }
	};
};

// the registry isn't validated until `generate`, so a bad one fails there and not on import
const to_post_patterns = (blogs: unknown): Array<string> =>
	Array.isArray(blogs)
		? blogs
				.map((blog: { dirname?: unknown } | null | undefined) => blog?.dirname)
				.filter((dirname) => typeof dirname === 'string')
				.map((dirname) => `/${to_blog_route_path(dirname)}/*/+page.svelte`)
		: [];

const read_blog_gen_input = async (
	project: CreateBlogGenOptions['project'],
	config: BlogConfig
): Promise<BlogGenInput> => {
	const { dirname } = config;
	const blog_path = to_blog_route_path(dirname);
	const names: Array<string> = [];
	if (await project.exists(blog_path)) {
		for await (const entry of project.list(blog_path)) {
			if (entry.kind === 'directory') names.push(entry.name);
		}
	}
	const post_dirs = resolve_blog_post_dirs(names, dirname);
	const posts = await Promise.all(
		post_dirs.map(async (post_dir) => {
			const post_name = dirname + '/' + to_blog_post_dirname(post_dir);
			const text = await project.read_text_if_exists(to_blog_post_path(blog_path, post_dir));
			if (text === null) throw new Error(`post directory ${post_name} has no +page.svelte`);
			try {
				return parse_blog_post_metadata(text);
			} catch (err) {
				throw new Error(
					`cannot read the post metadata of ${post_name}/+page.svelte: ${to_error_message(err)}`,
					{ cause: err }
				);
			}
		})
	);
	return {
		config,
		post_dirs,
		posts,
		redirect_route_exists: await project.exists(to_blog_post_redirect_route_path(blog_path))
	};
};

/**
 * The directory name of the redirect route `gro gen` writes in each blog with posts.
 * Its `blog_post_id` matcher is `blog_post_id_param`, registered in the app's `src/params.ts`.
 */
export const BLOG_POST_REDIRECT_ROUTE_DIRNAME = '[post=blog_post_id]';

/**
 * Path to a blog's generated redirect route module.
 * @param blog_path - the blog's route directory, absolute or relative
 */
export const to_blog_post_redirect_route_path = (blog_path: string): string =>
	blog_path + '/' + BLOG_POST_REDIRECT_ROUTE_DIRNAME + '/+page.ts';

// interpolated so gro's dist pass, which rewrites relative `.ts` import specifiers
// to `.js` even inside template strings, leaves the generated import alone
const REDIRECT_ROUTE_FEED_MODULE = '../feed.ts';

/**
 * One blog's inputs to `create_blog_gen_outputs`, read from disk by `create_blog_gen`.
 */
export interface BlogGenInput {
	config: BlogConfig;
	/** The blog's posts sorted by id, from `resolve_blog_post_dirs`. */
	post_dirs: Array<BlogPostDir>;
	/** Each post's unvalidated `post`, from `parse_blog_post_metadata`, in `post_dirs` order. */
	posts: Array<unknown>;
	/** Whether the blog's generated redirect route module exists on disk. */
	redirect_route_exists: boolean;
}

export interface BlogGenOptions {
	/** The project root. */
	dir: string;
	/** Import specifier for fuz_blog modules - `#lib` inside fuz_blog, `@fuzdev/fuz_blog` in consumers. */
	fuz_blog_import_path: string;
	/** The generator's path, written into the generated files' header comments. */
	origin_path: string;
	blogs: Array<BlogGenInput>;
}

export interface BlogGenOutput {
	filename: string;
	content: string;
}

/**
 * Creates the `gro gen` outputs for each blog: its `feed.xml`, its `feed.ts`, and,
 * when it has posts, its `[post=blog_post_id]` redirect route. A blog without posts
 * gets no redirect route, because prerendering fails on a dynamic route with no entries.
 * The feed's `atom.feed_url` is derived from `home_page_url` by `to_blog_feed_url`.
 * @throws Error on an invalid blogs registry (see `validate_blog_configs`), invalid
 * post metadata, a post whose `date_modified` precedes its `date_published`, a feed
 * that fails validation, or a redirect route left on disk for a blog without posts
 * (gen cannot delete it)
 */
export const create_blog_gen_outputs = (options: BlogGenOptions): Array<BlogGenOutput> => {
	const { dir, fuz_blog_import_path, origin_path } = options;
	const outputs: Array<BlogGenOutput> = [];

	// `create_blog_gen` already validated before posts were read, this keeps the pure path complete
	validate_blog_configs(options.blogs.map((b) => b.config));

	for (const { config, post_dirs, posts, redirect_route_exists } of options.blogs) {
		const { dirname: blog_dirname, feed: blog } = config;
		const blog_dir = dir + '/' + to_blog_route_path(blog_dirname);

		// loose input: validate the author metadata (extras pass through)
		const items = posts.map((post, i) => {
			const post_dir = post_dirs[i]!;
			const parsed = s.parse(BlogPostMetadata, post);
			if (!parsed.ok) {
				throw new Error(
					`invalid post metadata at ${blog_dirname}/${to_blog_post_dirname(post_dir)}:\n${parsed.issues.map(s.format_issue).join('\n')}`
				);
			}
			const { date_published, date_modified } = parsed.value;
			if (Date.parse(date_modified) < Date.parse(date_published)) {
				throw new Error(
					`post ${JSON.stringify(blog_dirname + '/' + to_blog_post_dirname(post_dir))} has a date_modified ${JSON.stringify(date_modified)} before its date_published ${JSON.stringify(date_published)}`
				);
			}
			return resolve_blog_feed_item(post_dir, blog_dirname, blog.home_page_url, parsed.value);
		});

		// strict output: a leaked field or malformed entry fails here, at gen time
		const parsed_feed = s.parse(BlogFeed, {
			...blog,
			atom: { feed_url: to_blog_feed_url(blog.home_page_url) },
			items
		});
		if (!parsed_feed.ok) {
			throw new Error(
				`generated ${blog_dirname} feed failed validation:\n${parsed_feed.issues.map(s.format_issue).join('\n')}`
			);
		}
		const feed: BlogFeed = parsed_feed.value;

		outputs.push({
			filename: `${dir}/static/${blog_dirname}/feed.xml`,
			content: create_atom_feed(feed)
		});

		outputs.push({
			filename: blog_dir + '/feed.ts',
			content: `
				// generated by ${origin_path}

				import type {BlogFeed} from '${fuz_blog_import_path}/blog.ts';

				export const feed: BlogFeed = ${JSON.stringify(feed)}

				// generated by ${origin_path}
			`
		});

		const redirect_route_path = to_blog_post_redirect_route_path(blog_dir);
		if (feed.items.length === 0) {
			if (redirect_route_exists) {
				throw new Error(
					`${blog_dirname} has no posts, so its redirect route has no prerender entries - delete ${redirect_route_path}`
				);
			}
			continue;
		}
		outputs.push({
			filename: redirect_route_path,
			content: `
				// generated by ${origin_path}

				import {blog_post_redirect, to_blog_post_redirect_entries} from '${fuz_blog_import_path}/blog_post_redirect.ts';

				import {feed} from '${REDIRECT_ROUTE_FEED_MODULE}';
				import type {EntryGenerator, PageLoad} from './$types.js';

				export const entries: EntryGenerator = () => to_blog_post_redirect_entries(feed);

				export const load: PageLoad = ({params}) => blog_post_redirect(feed, params.post);

				// generated by ${origin_path}
			`
		});
	}

	return outputs;
};
