---
'@fuzdev/fuz_blog': minor
---

**breaking** feat: `create_blog_gen` replaces the packaged `blog.gen.ts`, reading each post's `post` as a literal without importing it, so the genfile runs on gro's own runtime as well as on Node

- replace `src/lib/blog.gen.ts` with the `src/routes/blog.gen.ts` that `init.task.ts` now creates, shown in the docs, and run `gro gen`
- a post's `<script module>` goes before its markup, `export const post` goes first in it after the imports, and its value is a literal, with any type on it a name like `BlogPostMetadata`, ending in `;`
- `create_blog_gen_outputs`, its types, `to_blog_post_redirect_route_path`, and `BLOG_POST_REDIRECT_ROUTE_DIRNAME` move from `blog_helpers.ts` to `blog_gen.ts`, and `to_blog_post_path` to `blog_post_dir.ts`, which adds `to_blog_route_path`
- the genfile declares its posts as `inputs`, so `gro dev` reruns it when one is saved
- `init.task.ts` suggests moving or deleting a genfile at `BLOG_INIT_LIB_GEN_PATH`, `src/lib/blog.gen.ts`, and `BlogInitState` requires `lib_gen_exists`, which a direct caller of `plan_blog_init` must add
- `load_blog_posts` is removed, use `parse_blog_post_metadata`
