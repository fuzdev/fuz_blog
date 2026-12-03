---
'@fuzdev/fuz_blog': minor
---

**breaking** feat: the post tasks are made by `create_blog_post_task` and `create_update_blog_post_task` in the new `blog_tasks.ts`, given the project directory and the blogs registry, so the post tasks reach the filesystem only through the handle a project hands them, and they hold no Node-only import (gro runs a project task on Node for now)

- `post.task.ts` and `update_post.task.ts` are no longer package exports: replace each `src/lib/*.task.ts` re-export with the `src/routes/post.task.ts` and `src/routes/update_post.task.ts` that `init.task.ts` now creates, shown in the docs, and run them as `gro task src/routes/post.task.ts`; init suggests deleting the old `src/lib` ones (`BLOG_INIT_LIB_TASK_PATHS`), and `BlogInitState` requires `existing_lib_task_paths`, which a direct caller of `plan_blog_init` must add
- their `Args` are `BlogPostTaskArgs` and `UpdateBlogPostTaskArgs`, and the options `CreateBlogPostTaskOptions` and `CreateUpdateBlogPostTaskOptions`; a custom scaffold goes on the blog's `BlogConfig.scaffold`, so a site task that wrapped `create_blog_post` for one becomes the stock factory, with `--slug` and a `--date` that must be a UTC ISO datetime
- an empty or invalid registry, or an unknown `--blog`, fails the post tasks with a message and no stack, an empty one naming the post tasks
- `create_blog_post`, `update_blog_post`, and `collect_blog_post_dirs` take a `project` handle (`fs.project` of gro's `fs.ts`) in place of `dir`, and `collect_blog_post_dirs` the blog's `dirname` in place of its absolute directory; a blog directory linked outside the project is refused, and the returned `path` is beneath the project's real path
- `create_blog_post` no longer overwrites: a post file that appears after its id was chosen fails with `<path> was created since its id was chosen - run the task again`
- `list_blog_post_dirs` in `blog_post_dir.ts` lists a blog's post directories through a handle, shared by gen and the post tasks
- `load_blog_init_state` and its `LoadBlogInitStateOptions`, `write_blog_init_file`, `resolve_params_module_path`, `to_params_module_create_path`, and `load_blogs_registry` move from `blog_helpers.ts` to the new `blog_init_helpers.ts` and take a `project` handle in place of `dir`, and `resolve_params_module_path` is async
- `CreateBlogGenOptions.import_path` is renamed `fuz_blog_import_path`, one name with the task factories, `create_blog_post`, and `BlogPostScaffoldOptions`: a genfile that passes it renames it
- `load_blogs_module`, `load_fuz_blog_import_path`, `to_blog_dir`, and `BlogsModule` are removed: a task is handed `blogs`, and the factory's `fuz_blog_import_path` option replaces the import path's lookup
