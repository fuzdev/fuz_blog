import { format_file } from '@fuzdev/gro/format_file.ts';
import type { FsDir, FsReadDir } from '@fuzdev/gro/fs.ts';

import { validate_blog_configs, type BlogConfig } from './blog_config.ts';
import {
	to_blog_init_paths,
	BLOG_INIT_BLOGS_PATH,
	BLOG_INIT_LIB_GEN_PATH,
	BLOG_INIT_LIB_TASK_PATHS,
	BLOG_INIT_ROOT_LAYOUT_PATH,
	type BlogInitAction,
	type BlogInitPackageJson,
	type BlogInitState
} from './blog_init.ts';

/**
 * The reads and writes of `init.task.ts` around its pure planner `plan_blog_init`,
 * through a handle on the project directory. Apart from `blog_helpers.ts` because
 * `load_blogs_registry` imports the project's registry by path, which only init needs:
 * the post tasks are handed the registry.
 *
 * @module
 */

/**
 * Loads the project's `src/routes/blogs.ts` registry by importing it, and validates it
 * with `validate_blog_configs`, allowing an empty `blogs` array.
 * @param project - the project directory
 * @returns the validated blogs, or `null` when the registry file is missing
 * @throws Error when the module doesn't export a `blogs` array or a blog is invalid
 */
export const load_blogs_registry = async (
	project: Pick<FsReadDir, 'path' | 'exists'>
): Promise<Array<BlogConfig> | null> => {
	if (!(await project.exists(BLOG_INIT_BLOGS_PATH))) return null;
	const path = project.path + '/' + BLOG_INIT_BLOGS_PATH;
	const { blogs } = (await import(path)) as { blogs?: unknown };
	if (!Array.isArray(blogs)) {
		throw new Error(`expected ${path} to export a \`blogs\` array`);
	}
	// before any post path is built from a `dirname`
	validate_blog_configs(blogs);
	return blogs;
};

export interface LoadBlogInitStateOptions {
	/** The project directory, like `fs.project` of gro's `fs.ts`. Only read. */
	project: Pick<FsReadDir, 'path' | 'exists' | 'stat' | 'list' | 'read_text_if_exists'>;
	/** The new blog's `dirname`. */
	dirname: string;
	package_json: BlogInitPackageJson;
	/** SvelteKit's `files.routes`, relative to `project`. */
	routes_path: string;
	/**
	 * SvelteKit's `files.params` relative to `project`, resolved like SvelteKit does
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
	const { project, dirname, package_json, routes_path, params_path } = options;

	const existing_paths: Set<string> = new Set();
	for (const path of Object.values(to_blog_init_paths(dirname))) {
		if (await project.exists(path)) existing_paths.add(path);
	}

	const existing_lib_task_paths: Set<string> = new Set();
	for (const path of BLOG_INIT_LIB_TASK_PATHS) {
		if (await project.exists(path)) existing_lib_task_paths.add(path);
	}

	const blogs = await load_blogs_registry(project);

	const module_extensions = options.module_extensions ?? ['.js', '.ts'];
	const existing_params_path = await resolve_params_module_path(
		project,
		params_path,
		module_extensions
	);

	return {
		package_json,
		routes_path,
		routes_dir_exists: await project.exists(routes_path),
		existing_paths,
		lib_gen_exists: await project.exists(BLOG_INIT_LIB_GEN_PATH),
		existing_lib_task_paths,
		blogs,
		params_path:
			existing_params_path ?? to_params_module_create_path(params_path, module_extensions),
		params_content: existing_params_path
			? await project.read_text_if_exists(existing_params_path)
			: null,
		root_layout_content: await project.read_text_if_exists(BLOG_INIT_ROOT_LAYOUT_PATH)
	};
};

/**
 * Resolves SvelteKit's `files.params` to its existing module the way SvelteKit's
 * `resolve_entry` does: the path itself when it's a file, else its directory's
 * `index` with one of `extensions`, else a sibling file named the path's basename
 * plus one of `extensions`.
 * @param project - the project directory
 * @param params_path - `files.params`, relative to `project`
 * @param extensions - SvelteKit's `moduleExtensions`
 * @returns the module's path relative to `project`, or `null` when there is none
 */
export const resolve_params_module_path = async (
	project: Pick<FsReadDir, 'exists' | 'stat' | 'list'>,
	params_path: string,
	extensions: Array<string>
): Promise<string | null> => {
	const info = await project.stat(params_path);
	if (info) {
		if (info.kind === 'file') return params_path;
		const index = params_path + '/index';
		for (const extension of extensions) {
			if (await project.exists(index + extension)) {
				return resolve_params_module_path(project, index, extensions);
			}
		}
	}
	const slash = params_path.lastIndexOf('/');
	const parent = slash === -1 ? '' : params_path.slice(0, slash);
	const base = params_path.slice(slash + 1);
	if (parent && !(await project.exists(parent))) return null;
	for await (const entry of project.list(parent || undefined)) {
		const { name } = entry;
		if (name !== base && !extensions.some((extension) => name === base + extension)) continue;
		const path = parent ? parent + '/' + name : name;
		if ((await project.stat(path))?.kind === 'file') return path;
	}
	return null;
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
 * Writes a `create` action of a `plan_blog_init` plan, formatted with
 * gro's `format_file`. Never overwrites.
 * @param project - the project directory
 * @param action - the file to create
 * @throws Error naming the file when it was created since the plan was made
 */
export const write_blog_init_file = async (
	project: Pick<FsDir, 'mkdir' | 'write'>,
	action: Extract<BlogInitAction, { kind: 'create' }>
): Promise<void> => {
	const { path } = action;
	const content = format_file(action.content, { filepath: path });
	const slash = path.lastIndexOf('/');
	if (slash !== -1) await project.mkdir(path.slice(0, slash), { recursive: true });
	if ((await project.write(path, content, { create_new: true })) === 'exists') {
		throw new Error(`${path} was created since init planned - run init again`);
	}
};
