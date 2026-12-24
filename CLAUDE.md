# fuz_blog

> blog template with feed generation

fuz_blog (`@fuzdev/fuz_blog`) is a SvelteKit blog template and reusable library
for adding blogs to projects. It provides Svelte components and Atom feed
generation (no JSON Feed or RSS yet). It is published before 1.0, and minor
releases carry breaking changes.

Conventions and standing rules: the [fuz-stack skill](https://docs.fuz.dev/skills/fuz-stack).

```bash
gro check # typecheck, test, format check (run before committing)
```

It also fails when a generated file is stale. `gro gen` writes each blog's
`static/<dirname>/feed.xml`, `src/routes/<dirname>/feed.ts`, and redirect route
from the posts and `src/routes/blogs.ts`: change those or the generator, then
run it, and don't edit what it writes. `gro check` runs neither ESLint nor a
build, which CI adds, and the components and `init.task.ts` itself are untested.

Where to look, in `src/lib/` unless the path says otherwise:

- **A post's directory name, id, or slug**: `blog_post_dir.ts`, and
  `blog_post_id.ts` for the id's grammar and the param matcher
- **Post metadata, feed entries, and their URLs**: `blog.ts`
- **The feed's schemas, order, and Atom output**: `feed.ts`
- **The blogs registry**: `blog_config.ts`
- **What `gro gen` writes**: `blog_gen.ts`, and `blog_post_metadata.ts` for how
  it reads a post
- **The redirect from a bare post id**: `blog_post_redirect.ts`
- **The post tasks**: `blog_tasks.ts` for their args, `blog_helpers.ts` for what
  they do, including the default scaffold and the slug derived from a title
- **Wiring a consumer**: `blog_init.ts` for the plan and the code it writes,
  `blog_init_helpers.ts` for its reads and writes, `init.task.ts` for the flags
- **A component's props**: its `.svelte` file
- **Showing a date**: `format_date()` in `util.ts`, the UTC calendar date, so
  prerendered dates don't depend on the build machine's timezone
- **How a consumer uses all this**: `src/routes/docs/introduction/+page.svelte`,
  the docs site's page. `src/routes/docs/tomes.ts` names the modules and
  declarations linked beside it, and a name that doesn't exist is skipped
  without a warning, so update it on a rename
- **Tests**: `src/test/`, with shared fixtures in `blog_test_helpers.ts`

## Scope

### What fuz_blog does NOT include

- CMS or admin interface
- Database storage
- Dynamic content (static generation only)
- Authentication

Comments are opt-in: `BlogPost.svelte` takes a `comments` snippet that renders
after `footer`; fuz_blog ships no comment provider.

## Core concepts

**Blogs registry**: Blogs are declared in the consumer's `src/routes/blogs.ts`,
which exports `blogs: Array<BlogConfig>` — one entry per blog with a route
`dirname`, feed metadata (`BlogFeedMetadata`), and an optional `scaffold`
function customizing what `gro task src/routes/post.task.ts` generates for that
blog (the task factory takes no scaffold of its own). The feed's `home_page_url`
is the blog's index page: its pathname must end with `/<dirname>`, after any
deploy base path, because post URLs and the feed's own URL
(`<home_page_url>/feed.xml`, not configured) derive from it.

**`<id>-<slug>` post directories**: Each post is a real route at
`src/routes/<dirname>/<id>-<slug>/+page.svelte` (e.g. `blog/1-hello-fuz-blog/`),
so its canonical URL is its directory and the author keeps full control of the
route (its own `+page.ts`, colocated assets). The id is a positive integer
without leading zeros, and the slug is lowercase ASCII letters and digits in
hyphen-separated runs; the slug comes only from the directory name. Any blog
subdirectory starting with a digit must match `<id>-<slug>` or `gro gen` fails
(so a bare `1/` fails); other subdirectories are ignored. Ids may have gaps and
must be unique; new posts take the highest id plus one.

**Redirect route**: Each blog generates its own `src/routes/<dirname>/feed.ts`
and, once it has posts, `src/routes/<dirname>/[post=blog_post_id]/+page.ts`,
which redirects a bare id to its post. That route's `blog_post_id` matcher must
be registered in the app's `src/params.ts` (SvelteKit's default `files.params`
location; one file for all blogs, and SvelteKit fails the build naming the
matcher when it's missing), added to the existing `defineParams` call if the app
already has one. The logic lives in `blog_post_redirect.ts` so the generated
file stays tiny.

**BlogPostMetadata**: The author-defined metadata each post exports as `post`. A
fuz_schema `loose_object`, so a consumer can add its own fields (they stay on
the page's `post` and never reach the feed).

**BlogFeedItem**: The strict feed entry derived from a post. `id` is
`<home_page_url>/<id>` (stable across slug changes, resolving via the redirect),
`url` is `<home_page_url>/<id>-<slug>`, and `pathname` is
`/<dirname>/<id>-<slug>`. `pathname` leaves out any base path, so link to a post
with `resolve_blog_post_pathname()`.

**Feed context**: `BlogPost` and `BlogBreadcrumb` read the active feed from
`blog_feed_context`, so with more than one blog set each blog's feed in its own
subtree — e.g. a `src/routes/<dirname>/+layout.svelte` calling
`blog_feed_context.set(feed)` — rather than a single root layout for all of
them. `BlogPostList` takes its `feed` as a prop, and `BlogPost` takes an explicit
`item` instead of the context, to render a post off its own route.

## Creating a blog post

Run the task:

```bash
gro task src/routes/post.task.ts "My Post Title"
```

This creates `/src/routes/blog/<next_id>-<slug>/+page.svelte` with scaffolded
metadata and runs `gro gen` to update the feed and the redirect route. To change
a post's slug, rename its directory and run `gro gen`; its id URL keeps working.
`src/routes/update_post.task.ts` updates a post's `date_modified`.

`parse_blog_post_metadata()` never evaluates or imports a post, and refuses what
it can't read exactly: the `<script module>` comes before any markup,
`export const post` is its first statement after the imports, its value is a
literal, any type on it (an annotation, or `as` and `satisfies` after the whole
value) is only a name, and it ends with `;` or the script's end. It's a
guardrail against mistakes: the value is the literal as written, so a later
statement that changes `post` isn't seen. A blog's `scaffold` has to write a
post it can read.

## Wiring in a consumer

A consumer runs `init.task.ts` by path,
`gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js`. It creates the
missing wiring for a blog, then runs `gro gen` if the registry has the blog. It
refuses in fuz_blog itself, without `src/routes`, or with a custom
`files.routes`. It never overwrites: for an existing registry without the blog,
params module without the matcher, or root layout without the feed links, it
prints the code to add, and it skips any other existing file without checking
it. The blog's routes import its generated `feed.ts`, so when the registry entry
is only suggested they wait for the next run.

Gro discovers `*.gen.ts` only in the local project and runs a project task only
by its path, so a consuming project keeps thin local files that hand fuz_blog a
handle on the project and the registry, and the genfile and the post tasks reach
the filesystem only through the handle a project hands them. They sit beside the
registry and outside `src/lib`, which a library ships in its `dist`.

The genfile hands over a read-only handle, `fs.project.readonly()`, and the post
tasks the read-write `fs.project`. The `project` option is typed as the few
`FsDir` ops the task uses, but the handle passed is the whole `fs.project`: the
type narrows nothing at run time.

To scaffold a custom post shape with extra flags (e.g. a `--model` field), write
a small task or script that parses its own `Args` and calls `create_blog_post`
with its own `scaffold` closure.

The scaffold and the generated files import fuz_blog modules from
`@fuzdev/fuz_blog`, or from the `fuz_blog_import_path` option of
`create_blog_post_task` and `create_blog_gen` (`#lib` in fuz_blog's own task
file and genfile).

The wiring's code is written out in each of these, so change them together: the
templates in `blog_init.ts`, the introduction page of the docs, the examples in
the doc comments of `blog_gen.ts`, `blog_tasks.ts`, and `blog_post_id.ts`, and
fuz_blog's own files in `src/routes/` and `src/params.ts`. A post's code is
written out too, in `scaffold_blog_post` of `blog_helpers.ts` and in the
introduction page, as strings no typecheck reads, so change them with
`BlogPostMetadata` or `BlogPost`'s props.

## Import and codegen constraints

`blog_gen.ts` and everything it links import only fuz_blog, fuz_util, and
fuz_schema modules at run time, with no `.svelte` module, `node:` import,
dynamic `import()`, or `process` global (`src/test/blog_gen.test.ts` walks the
graph), so the genfile runs on the Node gro and on gro's own runtime, which
doesn't load `.svelte` modules. `blog_tasks.ts` and everything it links hold to
the same rule but for gro's grant-free `TaskError` and `format_file`
(`src/test/blog_tasks.test.ts` walks that graph), so the post tasks hold no
Node-only import: gro runs them boxed when the project's `gro.policy.json` lists
the task (on Node otherwise). `init.task.ts` and `blog_init_helpers.ts`, which
import the registry by path, read the SvelteKit config, and use `node:path`, run
on Node.

- `blog_post_id.ts` stays free of runtime imports since SvelteKit loads matchers
  eagerly on the client and imports `src/params.ts` with plain Node
- `blog_feed_context` is apart from `blog.ts` so `blog.ts` and the build helpers
  never import fuz_ui or Svelte
- `blog_post_pathname.ts` imports `$app/paths`, so it runs only in SvelteKit

Generated code that imports a relative `.ts` module (`../feed.ts` in
`blog_gen.ts`, and `./feed.ts` / `./blogs.ts` in init's files) interpolates the
specifier from a constant, because gro's dist pass rewrites relative `.ts`
specifiers to `.js` even inside template strings. `src/test/blog_init.test.ts`
runs that rewrite over both modules to pin it.

## Known limitations

- **Hard-coded `src/routes/` path** - gen and the post tasks find blogs at
  `src/routes/<dirname>` (`to_blog_route_path()`), so a custom SvelteKit
  `files.routes` is unsupported
