import { TaskError, type Task } from '@fuzdev/gro';
import * as s from '@fuzdev/fuz_schema/schema.ts';
import { meta } from '@fuzdev/fuz_schema/meta.ts';
import { to_error_message } from '@fuzdev/fuz_util/error.ts';

import { resolve_blog_config, validate_blog_configs, type BlogConfig } from './blog_config.ts';
import {
	create_blog_post,
	update_blog_post,
	type CreateBlogPostOptions,
	type UpdateBlogPostOptions
} from './blog_helpers.ts';
import { FeedDatetime } from './feed.ts';

/**
 * The post tasks a project constructs in its own task files, given the project directory
 * and its blogs registry, so the post tasks reach the filesystem only through the handle
 * a project hands them. Thin wrappers over `create_blog_post` and `update_blog_post`.
 * Imports only gro's `TaskError`, `format_file`, and types, and no node or `process`,
 * so they hold no Node-only import: gro runs them boxed when the project's `gro.policy.json`
 * lists the task (on Node otherwise).
 *
 * @module
 */

/**
 * The args of a post task made by `create_blog_post_task`.
 */
export const BlogPostTaskArgs = s.object({
	_: s.with_default_fn(
		s.pipe(meta(s.array(s.string), { description: 'post title' }), s.max_length(1)),
		() => []
	),
	blog: s.optional(
		meta(s.string, {
			description: 'dirname of the target blog, defaulting to the first registered'
		})
	),
	slug: s.optional(
		meta(s.string, {
			description:
				"the post's slug in its `<id>-<slug>` directory name, defaulting to one derived from the title"
		})
	),
	date: s.optional(
		meta(FeedDatetime, {
			description:
				"the post's UTC ISO datetime, used for both date_published and date_modified, defaulting to now"
		})
	)
});
export type BlogPostTaskArgs = s.Infer<typeof BlogPostTaskArgs>;

/**
 * The args of a post task made by `create_update_blog_post_task`.
 */
export const UpdateBlogPostTaskArgs = s.object({
	_: s.with_default_fn(
		s.pipe(
			meta(s.array(s.string), {
				description: 'the post to update: its id, its `<id>-<slug>` directory name, or its slug'
			}),
			s.max_length(1)
		),
		() => []
	),
	blog: s.optional(
		meta(s.string, {
			description: 'dirname of the target blog, defaulting to the first registered'
		})
	),
	date: s.optional(
		meta(FeedDatetime, {
			description: "the post's date_modified, a UTC ISO datetime, defaulting to now"
		})
	)
});
export type UpdateBlogPostTaskArgs = s.Infer<typeof UpdateBlogPostTaskArgs>;

export interface CreateBlogPostTaskOptions {
	/**
	 * The project directory, `fs.project` of gro's `fs.ts`. Posts are read and written
	 * beneath it.
	 */
	project: CreateBlogPostOptions['project'];
	/**
	 * The blogs registry, imported from `src/routes/blogs.ts`. A blog's custom scaffold is
	 * its `BlogConfig.scaffold`.
	 */
	blogs: Array<BlogConfig>;
	/**
	 * Import specifier for fuz_blog modules in the scaffolded post -
	 * `#lib` inside fuz_blog itself.
	 * @default '@fuzdev/fuz_blog'
	 */
	fuz_blog_import_path?: string;
}

export interface CreateUpdateBlogPostTaskOptions {
	/**
	 * The project directory, `fs.project` of gro's `fs.ts`. Posts are read and written
	 * beneath it.
	 */
	project: UpdateBlogPostOptions['project'];
	/**
	 * The blogs registry, imported from `src/routes/blogs.ts`.
	 */
	blogs: Array<BlogConfig>;
}

/**
 * Creates the task that scaffolds a new post, `create_blog_post` for the blog `--blog`
 * names, then runs `gen`.
 * @example
 * ```ts
 * // src/routes/post.task.ts
 * import {fs} from '@fuzdev/gro/fs.ts';
 * import {create_blog_post_task} from '@fuzdev/fuz_blog/blog_tasks.ts';
 * // ...and the `blogs` export of `src/routes/blogs.ts`
 *
 * export const task = create_blog_post_task({project: fs.project, blogs});
 * ```
 */
export const create_blog_post_task = (
	options: CreateBlogPostTaskOptions
): Task<BlogPostTaskArgs> => {
	const { project, blogs, fuz_blog_import_path = '@fuzdev/fuz_blog' } = options;
	return {
		summary: 'create a new blog post',
		Args: BlogPostTaskArgs,
		run: async ({ task_args, log, invoke_task }) => {
			const {
				_: [raw_title],
				blog: blog_dirname,
				slug: raw_slug,
				date = new Date().toISOString()
			} = task_args;

			if (!raw_title) {
				throw new TaskError(
					'post title is required, e.g. `gro task src/routes/post.task.ts "Hello world"`'
				);
			}

			const config = to_blog_task_config(blogs, blog_dirname);

			// invalid slugs and post directories are user errors, so report them without a stack
			const created = await create_blog_post({
				project,
				config,
				title: raw_title.trim(),
				slug: raw_slug?.trim(),
				date,
				fuz_blog_import_path
			}).catch((err: unknown) => {
				throw new TaskError(to_error_message(err));
			});

			await invoke_task('gen');

			log.info(
				`created ${config.dirname} post ${created.blog_post_id} (${created.slug}) at ${created.path}`
			);
		}
	};
};

/**
 * Creates the task that updates a post's `date_modified`, `update_blog_post` for the blog
 * `--blog` names, then runs `gen`.
 * @example
 * ```ts
 * // src/routes/update_post.task.ts
 * import {fs} from '@fuzdev/gro/fs.ts';
 * import {create_update_blog_post_task} from '@fuzdev/fuz_blog/blog_tasks.ts';
 * // ...and the `blogs` export of `src/routes/blogs.ts`
 *
 * export const task = create_update_blog_post_task({project: fs.project, blogs});
 * ```
 */
export const create_update_blog_post_task = (
	options: CreateUpdateBlogPostTaskOptions
): Task<UpdateBlogPostTaskArgs> => {
	const { project, blogs } = options;
	return {
		summary: 'updates the `date_modified` of a blog post',
		Args: UpdateBlogPostTaskArgs,
		run: async ({ task_args, log, invoke_task }) => {
			const {
				_: [query],
				blog: blog_dirname,
				date = new Date().toISOString()
			} = task_args;

			if (!query) {
				throw new TaskError(
					'the post id, directory name, or slug is required, e.g. `gro task src/routes/update_post.task.ts 1`'
				);
			}

			const config = to_blog_task_config(blogs, blog_dirname);

			// a missing post or an unmatched `date_modified` is a user error, so report it without a stack
			const updated = await update_blog_post({ project, config, query, date }).catch(
				(err: unknown) => {
					throw new TaskError(to_error_message(err));
				}
			);

			await invoke_task('gen');

			log.info(
				`updated the date_modified of ${config.dirname} post ${updated.blog_post_id} (${updated.slug}) at ${updated.path}`
			);
		}
	};
};

// validated before any post path is built from a `dirname`; an invalid registry or an unknown
// blog is a user error, so it's reported without a stack
const to_blog_task_config = (blogs: unknown, dirname: string | undefined): BlogConfig => {
	if (!Array.isArray(blogs) || blogs.length === 0) {
		throw new TaskError(
			'expected the post tasks to be given a non-empty `blogs` array, the `blogs` export of `src/routes/blogs.ts`'
		);
	}
	try {
		validate_blog_configs(blogs);
		return resolve_blog_config(blogs, dirname);
	} catch (err) {
		throw new TaskError(to_error_message(err));
	}
};
