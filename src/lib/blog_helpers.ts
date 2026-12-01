import { format_file } from '@fuzdev/gro/format_file.ts';
import type { FsPaths } from '@fuzdev/gro/fs_paths.ts';
import { package_json_load } from '@fuzdev/gro/package_json.ts';
import { slugify } from '@fuzdev/fuz_util/path.ts';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import {
	validate_blog_configs,
	type BlogConfig,
	type BlogPostScaffoldOptions,
	type BlogsModule
} from './blog_config.ts';
import {
	BLOG_POST_SLUG_PATTERN,
	find_blog_post_dir,
	resolve_blog_post_dirs,
	to_blog_route_path,
	to_blog_post_dirname,
	to_blog_post_path,
	to_next_blog_post_id,
	type BlogPostDir
} from './blog_post_dir.ts';
import type { BlogPostId } from './blog_post_id.ts';
import {
	to_blog_init_paths,
	BLOG_INIT_LIB_GEN_PATH,
	BLOG_INIT_ROOT_LAYOUT_PATH,
	type BlogInitAction,
	type BlogInitPackageJson,
	type BlogInitState
} from './blog_init.ts';

// Build helpers for the tasks, which run on Node. They touch the filesystem or import gro -
// `blog_gen.ts` and the pure modules it imports do neither.

/**
 * Absolute path to a blog's route directory, its `to_blog_route_path` in the project at `dir`.
 * @param dir - the project root
 * @param dirname - the blog's `dirname`, from its `BlogConfig`
 */
export const to_blog_dir = (dir: string, dirname: string): string =>
	join(dir, to_blog_route_path(dirname));

/**
 * Loads the consumer's `src/routes/blogs.ts` registry and validates it with
 * `validate_blog_configs`.
 */
export const load_blogs_module = async (dir: string): Promise<BlogsModule> => {
	const blogs = await load_blogs_registry(dir);
	if (!blogs) {
		throw new Error(
			`expected a blogs registry at ${to_blogs_registry_path(dir)} - export \`blogs: Array<BlogConfig>\` from it`
		);
	}
	if (blogs.length === 0) {
		throw new Error(
			`expected ${to_blogs_registry_path(dir)} to export a non-empty \`blogs\` array`
		);
	}
	return { blogs };
};

const to_blogs_registry_path = (dir: string): string => join(dir, 'src/routes/blogs.ts');

/**
 * Loads the consumer's `src/routes/blogs.ts` registry and validates it with
 * `validate_blog_configs`, allowing an empty `blogs` array.
 * `load_blogs_module` is the strict form the post tasks use.
 * @returns the validated blogs, or `null` when the registry file is missing
 * @throws Error when the module doesn't export a `blogs` array or a blog is invalid
 */
export const load_blogs_registry = async (dir: string): Promise<Array<BlogConfig> | null> => {
	const path = to_blogs_registry_path(dir);
	if (!existsSync(path)) return null;
	const { blogs } = (await import(path)) as { blogs?: unknown };
	if (!Array.isArray(blogs)) {
		throw new Error(`expected ${path} to export a \`blogs\` array`);
	}
	// before any post path is built from a `dirname`
	validate_blog_configs(blogs);
	return blogs;
};

/**
 * Loads the import specifier for fuz_blog modules in the project at `dir` -
 * `#lib` inside fuz_blog itself, `@fuzdev/fuz_blog` in consumers.
 */
export const load_fuz_blog_import_path = async (fs_paths: FsPaths, dir: string): Promise<string> =>
	(await package_json_load(fs_paths, dir)).name === '@fuzdev/fuz_blog'
		? '#lib'
		: '@fuzdev/fuz_blog';

/**
 * The default post scaffold for `gro task src/lib/post.task.ts`.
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
 * @param blog_dir - absolute path to the blog's route directory
 * @param blog_dirname - the blog's `dirname`, for error messages
 */
export const collect_blog_post_dirs = async (
	blog_dir: string,
	blog_dirname: string
): Promise<Array<BlogPostDir>> => {
	if (!existsSync(blog_dir)) return [];
	const names = (await readdir(blog_dir, { withFileTypes: true }))
		.filter((d) => d.isDirectory())
		.map((d) => d.name);
	const post_dirs = resolve_blog_post_dirs(names, blog_dirname);
	for (const post_dir of post_dirs) {
		const path = to_blog_post_path(blog_dir, post_dir);
		if (!existsSync(path)) {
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
	/** The project root, usually `process.cwd()`. */
	dir: string;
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
	 * `config.scaffold`. Lets a consumer task close over its own args
	 * (e.g. a `--model` flag) without widening `BlogPostScaffoldOptions`.
	 */
	scaffold?: (options: BlogPostScaffoldOptions) => string;
}

export interface CreatedBlogPost {
	blog_post_id: BlogPostId;
	/** Absolute path to the written `+page.svelte`. */
	path: string;
	slug: string;
}

/**
 * Scaffolds and writes the next post file for `config` at `<id>-<slug>/+page.svelte`,
 * returning its id, path, and slug. The id is one more than the highest existing id.
 * Does not run `gen` - callers invoke that afterward (see `post.task.ts`).
 * @throws Error when no slug is given and none derives from `title`, or the slug
 * does not match `BLOG_POST_SLUG_PATTERN`
 */
export const create_blog_post = async (
	options: CreateBlogPostOptions
): Promise<CreatedBlogPost> => {
	const { dir, config, title, date, fuz_blog_import_path } = options;
	const slug = options.slug || to_blog_post_slug(title);
	if (!slug) {
		throw new Error(
			`cannot derive a slug from the title ${JSON.stringify(title)} - pass one explicitly (\`--slug\` in \`post.task.ts\`)`
		);
	}
	if (!BLOG_POST_SLUG_PATTERN.test(slug)) {
		throw new Error(
			`invalid slug ${JSON.stringify(slug)} - a slug is lowercase ASCII letters and digits in hyphen-separated runs`
		);
	}
	const blog_dir = to_blog_dir(dir, config.dirname);
	const blog_post_id = to_next_blog_post_id(await collect_blog_post_dirs(blog_dir, config.dirname));
	const path = to_blog_post_path(blog_dir, { blog_post_id, slug });
	const scaffold = options.scaffold ?? config.scaffold ?? scaffold_blog_post;
	const content = format_file(scaffold({ title, blog_post_id, slug, date, fuz_blog_import_path }), {
		lang: 'svelte'
	});
	await mkdir(dirname(path), { recursive: true });
	await writeFile(path, content, 'utf8');
	return { blog_post_id, path, slug };
};

export interface UpdateBlogPostOptions {
	/** The project root, usually `process.cwd()`. */
	dir: string;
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
	/** Absolute path to the updated `+page.svelte`. */
	path: string;
	/** The post's slug, from its directory name. */
	slug: string;
}

/**
 * Rewrites the `date_modified` of an existing post file for `config`, returning
 * its id, path, and slug. Does not run `gen` - callers invoke that afterward (see
 * `update_post.task.ts`).
 * @throws Error when `query` finds no single post (see `find_blog_post_dir`), `date` is before the post's `date_published`
 * (when the file has exactly one quoted value to read), or the file has other than
 * exactly one quoted `date_modified` value to replace
 */
export const update_blog_post = async (
	options: UpdateBlogPostOptions
): Promise<UpdatedBlogPost> => {
	const { dir, config, query, date } = options;
	const blog_dir = to_blog_dir(dir, config.dirname);
	const post_dir = find_blog_post_dir(
		await collect_blog_post_dirs(blog_dir, config.dirname),
		query,
		config.dirname
	);
	const path = to_blog_post_path(blog_dir, post_dir);
	const content = await readFile(path, 'utf8');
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
	const updated_content = content.replace(pattern, `date_modified: '${date}'`);
	await writeFile(path, updated_content, 'utf8');
	return { blog_post_id: post_dir.blog_post_id, path, slug: post_dir.slug };
};

export interface LoadBlogInitStateOptions {
	/** The project root, usually `process.cwd()`. */
	dir: string;
	/** The new blog's `dirname`. */
	dirname: string;
	package_json: BlogInitPackageJson;
	/** SvelteKit's `files.routes`, relative to `dir`. */
	routes_path: string;
	/**
	 * SvelteKit's `files.params` relative to `dir`, resolved like SvelteKit does
	 * (see `resolve_params_module_path`).
	 */
	params_path: string;
	/** SvelteKit's `moduleExtensions`, defaulting to `.js` and `.ts`. */
	module_extensions?: Array<string>;
}

/**
 * Reads the project state `plan_blog_init` plans from. Loads an existing
 * `src/routes/blogs.ts` with `load_blogs_registry`, so an invalid registry throws,
 * but an empty one is allowed.
 */
export const load_blog_init_state = async (
	options: LoadBlogInitStateOptions
): Promise<BlogInitState> => {
	const { dir, dirname, package_json, routes_path, params_path } = options;
	const read_if_exists = (path: string): Promise<string | null> =>
		existsSync(join(dir, path)) ? readFile(join(dir, path), 'utf8') : Promise.resolve(null);

	const existing_paths = new Set(
		Object.values(to_blog_init_paths(dirname)).filter((path) => existsSync(join(dir, path)))
	);

	const blogs = await load_blogs_registry(dir);

	const module_extensions = options.module_extensions ?? ['.js', '.ts'];
	const existing_params_path = resolve_params_module_path(dir, params_path, module_extensions);

	return {
		package_json,
		routes_path,
		routes_dir_exists: existsSync(join(dir, routes_path)),
		existing_paths,
		lib_gen_exists: existsSync(join(dir, BLOG_INIT_LIB_GEN_PATH)),
		blogs,
		params_path:
			existing_params_path ?? to_params_module_create_path(params_path, module_extensions),
		params_content: existing_params_path ? await read_if_exists(existing_params_path) : null,
		root_layout_content: await read_if_exists(BLOG_INIT_ROOT_LAYOUT_PATH)
	};
};

/**
 * Resolves SvelteKit's `files.params` to its existing module the way SvelteKit's
 * `resolve_entry` does: the path itself when it's a file, else its directory's
 * `index` with one of `extensions`, else a sibling file named the path's basename
 * plus one of `extensions`.
 * @param dir - the project root
 * @param params_path - `files.params`, relative to `dir`
 * @param extensions - SvelteKit's `moduleExtensions`
 * @returns the module's path relative to `dir`, or `null` when there is none
 */
export const resolve_params_module_path = (
	dir: string,
	params_path: string,
	extensions: Array<string>
): string | null => {
	const entry = join(dir, params_path);
	if (existsSync(entry)) {
		if (statSync(entry).isFile()) return params_path;
		const index = join(params_path, 'index');
		if (extensions.some((extension) => existsSync(join(dir, index + extension)))) {
			return resolve_params_module_path(dir, index, extensions);
		}
	}
	const parent = dirname(entry);
	if (!existsSync(parent)) return null;
	const base = basename(entry);
	const found = readdirSync(parent).find(
		(file) =>
			(file === base || extensions.some((extension) => file === base + extension)) &&
			statSync(join(parent, file)).isFile()
	);
	return found ? join(dirname(params_path), found) : null;
};

/**
 * The params module path to create when `resolve_params_module_path` finds none,
 * chosen so it then resolves it: `params_path` itself when it ends with `.js`,
 * `.ts`, or one of `extensions`, else `params_path` plus `.ts` when that's an extension, else plus
 * the first extension.
 * @param params_path - SvelteKit's `files.params`
 * @param extensions - SvelteKit's `moduleExtensions`
 */
export const to_params_module_create_path = (
	params_path: string,
	extensions: Array<string>
): string => {
	// SvelteKit's sibling search matches the exact basename too, so a path with an
	// extension resolves as is
	if (/\.(js|ts)$/.test(params_path) || extensions.some((e) => params_path.endsWith(e))) {
		return params_path;
	}
	return params_path + (extensions.includes('.ts') ? '.ts' : (extensions[0] ?? '.ts'));
};

/**
 * Writes a `create` action of a `plan_blog_init` plan under `dir`, formatted with
 * gro's `format_file`. Never overwrites.
 * @param dir - the project root
 * @param action - the file to create
 * @throws Error naming the file when it was created since the plan was made
 */
export const write_blog_init_file = async (
	dir: string,
	action: Extract<BlogInitAction, { kind: 'create' }>
): Promise<void> => {
	const path = join(dir, action.path);
	const content = format_file(action.content, { filepath: path });
	await mkdir(dirname(path), { recursive: true });
	try {
		await writeFile(path, content, { encoding: 'utf8', flag: 'wx' });
	} catch (err) {
		if ((err as NodeJS.ErrnoException | undefined)?.code === 'EEXIST') {
			throw new Error(`${action.path} was created since init planned - run init again`, {
				cause: err
			});
		}
		throw err;
	}
};
