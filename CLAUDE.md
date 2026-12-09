# fuz_blog

> Blog template with feed generation

fuz_blog (`@fuzdev/fuz_blog`) is a SvelteKit blog template and reusable library
for adding blogs to projects. It provides Atom feed generation.

For coding conventions, see Skill(fuz-stack).

## Gro commands

```bash
gro check        # typecheck, test, format check (run before committing)
gro typecheck    # typecheck only
gro test         # run tests with vitest
gro gen          # regenerate .gen files (feed.xml, feed.ts, redirect route)
gro build        # build for production
gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js # in a consumer: wire up a blog
gro task src/routes/post.task.ts "Title" # scaffold a new blog post
gro task src/routes/update_post.task.ts  # update date_modified on existing post
```

### Task arguments

Both tasks support additional flags:

```bash
gro task src/routes/post.task.ts "Title" --date 2024-07-10T16:04:49.688Z  # custom date
gro task src/routes/post.task.ts "Title" --blog devlog                    # target a specific registered blog
gro task src/routes/post.task.ts "Title" --slug custom-slug               # override the slug derived from the title
gro task src/routes/update_post.task.ts 1 --date 2024-07-10T16:04:49.688Z # update specific post
gro task src/routes/update_post.task.ts 1 --blog devlog                   # update in a specific blog
gro task src/routes/update_post.task.ts 1-hello-fuz-blog                  # by directory name
gro task src/routes/update_post.task.ts hello-fuz-blog                    # by slug, if unique
```

Arguments use `@fuzdev/fuz_schema` schemas for validation (`BlogPostTaskArgs`,
`UpdateBlogPostTaskArgs`), as do the blog and feed schemas. The scaffold and the
generated files import fuz_blog modules from `@fuzdev/fuz_blog`, or from the
`fuz_blog_import_path` option of `create_blog_post_task` and `create_blog_gen` (`#lib`
in fuz_blog's own task file and genfile).

Blogs are declared in the consumer's `src/routes/blogs.ts`, which exports
`blogs: Array<BlogConfig>` — one entry per blog with a route `dirname`, feed
metadata (`BlogFeedMetadata`), and an optional `scaffold` function customizing what
`gro task src/routes/post.task.ts` generates for that blog (the task factory
takes no scaffold of its own). `--blog` defaults to
the first registered entry. `validate_blog_configs()` rejects any other config
key, a non-function `scaffold`, and a non-string `dirname`. The feed's `home_page_url` is the blog's index
page: its pathname must end with `/<dirname>`, after any deploy base path
(`https://user.github.io/repo/blog` for `dirname: 'blog'`; percent escapes
compare case-insensitively, so `caf%c3%a9` matches `dirname: 'café'`), because post URLs
derive from it while the posts are routes under `src/routes/<dirname>`. The
feed's own URL is derived too, `<home_page_url>/feed.xml` via
`to_blog_feed_url()`, matching where gen writes `static/<dirname>/feed.xml` —
it is not configured.

Each blog generates its own `src/routes/<dirname>/feed.ts` and, once it has
posts, `src/routes/<dirname>/[post=blog_post_id]/+page.ts`. That route's
`blog_post_id` matcher must be registered in the app's `src/params.ts` (SvelteKit's
default `files.params` location; one file for all blogs, and SvelteKit fails
the build naming the matcher when it's missing), added to the existing
`defineParams` call if the app already has one:

```ts
import {defineParams} from '@sveltejs/kit/params';
import {blog_post_id_param} from '@fuzdev/fuz_blog/blog_post_id.ts';

export const params = defineParams({blog_post_id: blog_post_id_param});
```

Components read the
active feed from `blog_feed_context`, so with more than one blog set each blog's
feed in its own subtree — e.g. a `src/routes/<dirname>/+layout.svelte` calling
`blog_feed_context.set(feed)` — rather than a single root layout for all of them.

Comments are opt-in: `BlogPost.svelte` takes a `comments` snippet that renders
after `footer`; fuz_blog ships no comment provider. The `meta` and `comments`
snippets receive `(item, post)` — the derived `BlogFeedItem` and the page's
`post`, consumer extras included — so a snippet shared across posts can render a
consumer's own fields. `BlogPost` is generic over the post
(`generics="T extends BlogPostMetadata"`): `T` is inferred from the `post` prop,
so with `export const post = {...} satisfies BlogPostMetadata` an extra field
like `model` is typed `string` in an inline snippet, and a shared snippet types
its `post` param with the consumer's own type (e.g.
`BlogPostMetadata & {model: string}`), which TS then checks each post against.

Wiring in a consumer: `gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js`
(gro runs a package task by its file path) creates whatever is missing — the
`blogs.ts` registry, the genfile `src/routes/blog.gen.ts`, the local task files
`src/routes/post.task.ts` and `src/routes/update_post.task.ts`,
the params module (found like SvelteKit finds `files.params`), the blog's
`+layout.svelte` and `+page.svelte`, and a root `+layout.svelte` linking the
feeds — then runs `gro gen`. It never overwrites: for an existing registry
without the blog (empty included), an existing params module without the
matcher, and an existing root layout without the feed `<link>`, it prints the
code to add, and for a genfile at `src/lib/blog.gen.ts`, it suggests moving it,
or deleting it when there's one in `src/routes` too, and it suggests deleting a
`src/lib/post.task.ts` or `src/lib/update_post.task.ts` left from when fuz_blog
exported the tasks (`BLOG_INIT_LIB_TASK_PATHS`). The blog's routes import
its generated `feed.ts`, so with the entry only suggested they wait for the next
run. Flags: `--dirname` (default `blog`), `--url` (the site URL, default
`homepage`, trailing slashes stripped, a warning for a github.com or npmjs.com
URL), `--title`, `--description`, `--author` (`Name <email> (url)`, default
`author`), `--icon`; the feed metadata is validated before anything is written.
The pure planner is `plan_blog_init` in `blog_init.ts`.

Gro discovers `*.gen.ts` only in the local project and
runs a project task only by its path, so a consuming project keeps thin local
files that hand fuz_blog a handle on the project and the registry, and the
genfile and the post tasks reach the filesystem only through the handle a
project hands them. The genfile,
`src/routes/blog.gen.ts`, gives `create_blog_gen` a read-only handle:

```ts
import {fs} from '@fuzdev/gro/fs.ts';
import {create_blog_gen} from '@fuzdev/fuz_blog/blog_gen.ts';

import {blogs} from './blogs.ts';

/** @nodocs */
export const gen = create_blog_gen({project: fs.project.readonly(), blogs});
```

The post tasks are constructed the same way, `src/routes/post.task.ts` handing
`create_blog_post_task` the read-write `fs.project` (and
`src/routes/update_post.task.ts` likewise with `create_update_blog_post_task`):

```ts
import {fs} from '@fuzdev/gro/fs.ts';
import {create_blog_post_task} from '@fuzdev/fuz_blog/blog_tasks.ts';

import {blogs} from './blogs.ts';

/** @nodocs */
export const task = create_blog_post_task({project: fs.project, blogs});
```

They sit beside the registry and outside `src/lib`, which a library ships in its
`dist`. The `project` option is typed as the few `FsDir` ops the task uses, but
the handle passed is the whole `fs.project`: the type narrows nothing at run
time. To scaffold a custom post shape with extra flags (e.g. a `--model` field),
write a small task or script that parses its own `Args` and calls
`create_blog_post` with its own `scaffold` closure.

## Key dependencies

- Svelte 5 - component framework
- SvelteKit - application framework
- fuz_schema (@fuzdev/fuz_schema) - blog, feed, and task args schemas
- fuz_css (@fuzdev/fuz_css) - semantic-first CSS framework and design system
- fuz_ui (@fuzdev/fuz_ui) - UI components, docs system

## Scope

fuz_blog is a **blog template and library**:

- Blog post types and feed generation
- Atom feed publishing (no JSON Feed or RSS yet)
- Reusable Svelte components for other blog projects

### What fuz_blog does NOT include

- CMS or admin interface
- Database storage
- Dynamic content (static generation only)
- Authentication

## Architecture

### Directory structure

```
src/
├── lib/                    # exportable library code
│   ├── blog.ts             # post metadata + feed schemas, feed item and feed URL derivation
│   ├── blog_config.ts      # BlogConfig, the blogs registry's validation and lookup
│   ├── blog_feed_context.ts # blog_feed_context (imports fuz_ui, so kept out of `blog.ts`)
│   ├── blog_gen.ts         # create_blog_gen for a project's genfile, create_blog_gen_outputs
│   ├── blog_helpers.ts     # posts through a project handle: create_blog_post, update_blog_post, collect_blog_post_dirs
│   ├── blog_init.ts        # plan_blog_init, the pure planner of init.task.ts
│   ├── blog_init_helpers.ts # init's reads and writes: load_blog_init_state, load_blogs_registry
│   ├── blog_post_dir.ts    # `<id>-<slug>` post directory parsing, validation, and lookup
│   ├── blog_post_id.ts     # BlogPostId, the id grammar, and the blog_post_id param matcher
│   ├── blog_post_metadata.ts # parse_blog_post_metadata, a post's `post` literal as data
│   ├── blog_post_pathname.ts # resolve_blog_post_pathname, a post link under the base path
│   ├── blog_post_redirect.ts # entries + load for the generated redirect route
│   ├── blog_tasks.ts       # create_blog_post_task, create_update_blog_post_task
│   ├── feed.ts             # Feed, FeedItem types, create_atom_feed
│   ├── util.ts             # format_date helper
│   ├── BlogBreadcrumb.svelte # Breadcrumb showing a post as its id
│   ├── BlogPost.svelte     # main post wrapper component
│   ├── BlogPostList.svelte # prop-driven post listing (takes a `feed`)
│   ├── BlogPostHeader.svelte
│   ├── FeedItemDate.svelte # date formatting component
│   └── init.task.ts        # wires fuz_blog into a consumer project
├── test/                   # test files (not co-located), shared fixtures in blog_test_helpers.ts
├── params.ts               # registers the blog_post_id param matcher
└── routes/
    ├── blog.gen.ts         # generates feed.xml, feed.ts, redirect route
    ├── blogs.ts            # blogs registry (Array<BlogConfig>)
    ├── post.task.ts        # post scaffolding task, made by create_blog_post_task
    ├── update_post.task.ts # date_modified update task, made by create_update_blog_post_task
    ├── blog/
    │   ├── feed.ts         # generated BlogFeed object
    │   ├── +layout.svelte  # sets blog_feed_context for this blog's subtree
    │   ├── +page.svelte    # blog listing page (uses BlogPostList)
    │   ├── BlogPostFooter.svelte # the template's post footer, rendered in its posts
    │   ├── 1-hello-fuz-blog/ # a post, one `<id>-<slug>` directory each
    │   └── [post=blog_post_id]/+page.ts # generated redirect from `/blog/<id>` to the post
    └── docs/               # documentation pages
```

### Core concepts

**`<id>-<slug>` post directories**: Each post is a real route at
`src/routes/<dirname>/<id>-<slug>/+page.svelte` (e.g. `blog/1-hello-fuz-blog/`),
so its canonical URL is its directory and the author keeps full control of the
route (its own `+page.ts`, colocated assets). The id is a positive integer
without leading zeros, and the slug is lowercase ASCII letters and digits in
hyphen-separated runs; the slug comes only from the directory name. Any blog
subdirectory starting with a digit must match `<id>-<slug>` or `gro gen` fails
(so a bare `1/` fails); other subdirectories are ignored. Ids may
have gaps and must be unique; new posts take the highest id plus one.

**Redirect route**: for a blog with posts, `gro gen` writes
`<dirname>/[post=blog_post_id]/+page.ts`, whose `entries` list every post's bare
id and whose `load` redirects `/blog/1` to `/blog/1-hello-fuz-blog` (308, a
meta-refresh page when prerendered) and 404s an unknown id. The `blog_post_id`
matcher (`blog_post_id_param`) admits only bare ids, so client-side navigation
to other paths under the blog, like static files, never reaches the route. A
blog without posts gets no redirect route, since prerendering rejects a dynamic
route with no entries; gen can't delete files, so it fails asking you to delete a
leftover one. The logic lives in `blog_post_redirect.ts` so the generated file
stays tiny.

**BlogPostId**: Uses `Flavored<number, 'BlogPostId'>` for type-safe post IDs
that remain compatible with plain numbers.

**BlogPostMetadata**: Author-defined metadata exported from each post's
`<script module>` as a literal. Fields: `title`, `date_published`,
`date_modified`, `summary`, `tags?`. A fuz_schema `loose_object`, so a consumer can add its own
fields (they stay on the page's `post` and never reach the feed).

**BlogFeedItem**: The strict feed entry, with computed fields (`id`, `url`,
`pathname`, `blog_post_id`, `slug`) derived during `gro gen`. `id` is
`<home_page_url>/<id>` (stable across slug changes, resolving via the redirect),
`url` is `<home_page_url>/<id>-<slug>`, and `pathname` is `/<dirname>/<id>-<slug>`.

**BlogFeedMetadata**: The configured feed fields — `Feed` without `items` (from
the posts) and `atom` (derived).

**BlogFeed**: Complete feed structure extending `Feed`: the metadata, the
derived `atom.feed_url`, and the items, provided via `blog_feed_context`.
Validated at gen time (a strict `object`), so a malformed post or a leaked field
fails `gro gen`.

### Code generation flow

`src/routes/blog.gen.ts` runs `create_blog_gen` during `gro gen`:

1. Validates the blogs registry with `validate_blog_configs()` (the post tasks
   do too, so nothing touches a post file first) —
   well-formed, unique `dirname`s, a strict `BlogFeedMetadata`, and a
   `home_page_url` without query or fragment whose pathname ends with
   `/<dirname>`
2. Scans `/src/routes/blog/` for `<id>-<slug>` post directories, sorted by id,
   reads each post's `post` literal with `parse_blog_post_metadata()`, and
   validates it as `BlogPostMetadata`, with `date_modified` no earlier than
   `date_published`
3. Generates three outputs:
   - `/static/blog/feed.xml` - Atom feed for RSS readers
   - `/src/routes/blog/feed.ts` - serialized BlogFeed object for runtime
   - `/src/routes/blog/[post=blog_post_id]/+page.ts` - redirects bare post ids
     to their posts, only when the blog has posts

The pure part, from read posts to outputs, is `create_blog_gen_outputs()`.

`blog_gen.ts` and everything it links are free of `node:` imports, the
`process` global, and gro's runtime modules (`src/test/blog_gen.test.ts` walks
the graph), so the genfile runs on the Node gro and on gro's own runtime, which
doesn't load `.svelte` modules. `blog_tasks.ts` and everything it links are free
of them too but for gro's grant-free `TaskError` and `format_file`
(`src/test/blog_tasks.test.ts` walks that graph), so the post tasks hold no
Node-only import: gro runs them boxed when the project's `gro.policy.json`
lists the task (on Node otherwise).
`init.task.ts` and `blog_init_helpers.ts`, which import the registry by path,
read the SvelteKit config, and use `node:path`, run on Node.

`parse_blog_post_metadata()` never evaluates or imports a post, and refuses
what it can't read exactly: the `<script module>` comes before any markup,
`export const post` is its first statement after the imports, its value is a
literal, any type on it (an annotation, or `as` and `satisfies` after the whole
value) is only a name, and it ends with `;` or the script's end. It's a
guardrail against mistakes: the value is the literal as written, so a later
statement that changes `post` isn't seen.

Generated code that imports a relative `.ts` module (`../feed.ts` here, and
`./feed.ts` / `./blogs.ts` in init's files) interpolates the specifier from a
constant, because gro's dist pass rewrites relative `.ts` specifiers to `.js`
even inside template strings. `src/test/blog_init.test.ts` runs that rewrite
over both modules to pin it.

### Key library files

types and data:

- `blog.ts` - `BlogPostMetadata`, `BlogFeedItem`, `BlogFeedMetadata`, `BlogFeed`,
  and the pure `resolve_blog_feed_item()` / `to_blog_feed_url()`, which derive
  entry and feed URLs from `home_page_url`
- `blog_config.ts` - `BlogConfig`, `BlogPostScaffoldOptions`, and
  the pure `validate_blog_configs()` / `resolve_blog_config()`
- `blog_post_dir.ts` - `BlogPostDir`, `BLOG_POST_SLUG_PATTERN`, the pure
  `parse_blog_post_dirname()` / `to_blog_post_dirname()` / `to_blog_route_path()` /
  `to_blog_post_path()` /
  `resolve_blog_post_dirs()` / `find_blog_post_dir()` / `to_next_blog_post_id()`,
  and `list_blog_post_dirs()`, a blog's post directories through a handle, which
  gen and the post tasks share
- `blog_post_id.ts` - `BlogPostId`, `BLOG_POST_ID_SOURCE`,
  `is_blog_post_id_param()`, and the `blog_post_id_param` matcher, free of
  runtime imports since SvelteKit loads matchers eagerly on the client and
  imports `src/params.ts` with plain Node
- `blog_feed_context.ts` - `blog_feed_context`, apart from `blog.ts` so `blog.ts` and
  the build helpers never import fuz_ui or Svelte
- `blog_post_pathname.ts` - `resolve_blog_post_pathname()`, a post `pathname`
  resolved under the base path for links (imports `$app/paths`, so
  SvelteKit-only)
- `blog_post_redirect.ts` - `find_blog_feed_item_by_param()`,
  `to_blog_post_redirect_entries()`, and `blog_post_redirect()` for the
  generated redirect route
- `feed.ts` - `Feed`, `FeedItem` fuz_schema schemas (JSON Feed 1.1 field
  names, not a conformant JSON Feed), `FeedDatetime` (a UTC ISO datetime
  string), `FeedUrl`, `compare_feed_items()` / `sort_feed_items()` (newest
  first by `date_published`, ties by `id` descending with numeric collation),
  `create_atom_feed()` (entries in that order; feed `<updated>` is the latest
  item date, or the Unix epoch for a feed with no items, keeping gen output
  deterministic)
- `blog_gen.ts` - `create_blog_gen()`, the `gen` of a project's genfile, its
  pure half `create_blog_gen_outputs()`, `to_blog_post_redirect_route_path()`,
  and `BLOG_POST_REDIRECT_ROUTE_DIRNAME`
- `blog_post_metadata.ts` - `parse_blog_post_metadata()`, a post's unvalidated
  `post` literal from its `+page.svelte` text
- `blog_helpers.ts` - posts through a `project` handle, the core the post tasks
  and any script share: `create_blog_post()`, `update_blog_post()`,
  `collect_blog_post_dirs()`, `scaffold_blog_post()`, `to_blog_post_slug()`;
  a path beneath the handle is confined, so a blog directory linked outside the
  project is refused, and returned paths are beneath the project's real path
- `blog_tasks.ts` - `create_blog_post_task()` / `create_update_blog_post_task()`,
  thin wrappers over those that validate the registry they're handed (an invalid
  one is a `TaskError`, printed without a stack), run the helper, then
  `invoke_task('gen')`; `BlogPostTaskArgs`,
  `UpdateBlogPostTaskArgs`, and their options types
- `blog_init_helpers.ts` - init's reads and writes through a `project` handle:
  `load_blogs_registry()` (imports `src/routes/blogs.ts` by path, the lenient
  loader allowing an empty registry), `load_blog_init_state()` /
  `resolve_params_module_path()` / `to_params_module_create_path()` /
  `write_blog_init_file()` (formats with `format_file`, never overwrites)
- `blog_init.ts` - `plan_blog_init()`, the pure planner of `init.task.ts`: project
  state in, the files to create, the existing ones to skip, and the edits to
  suggest out; `parse_blog_init_author()` for npm `author` values
- `util.ts` - `format_date()`, the UTC calendar date like `Jul 10, 2024`, so
  prerendered dates don't depend on the build machine's timezone

components:

- `BlogBreadcrumb.svelte` - fuz_ui's `Breadcrumb` with a post's piece shown as
  its id (`1` for `1-my-post`, titled with the post's title) while the link
  keeps the canonical path; finds posts in `blog_feed_context` by `pathname`
  and forwards every `Breadcrumb` prop but `piece`
- `BlogPost.svelte` - main post wrapper (header, `meta`, content, `footer`,
  `comments`); finds its feed item by matching the current route id to an
  item's `pathname`, or takes an explicit `item` to render a post off its own
  route; emits a canonical link only on the post's own route
- `BlogPostList.svelte` - prop-driven post listing rendered from a `feed`,
  ordered like the Atom feed by `sort_feed_items`, numbered as a reversed `<ol>`
  (a chronological rank, not the post id) or a paragraph when there are no
  posts, linking the feed at its `feed_url` pathname
- `BlogPostHeader.svelte` - title and metadata display
- `FeedItemDate.svelte` - formatted publish date, plus "updated" when the
  modified date formats to a different day; takes a feed item or post metadata

tasks:

- `init.task.ts` - run in a consumer by path,
  `gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js`, creates the
  missing wiring for a blog and runs `gro gen`; refuses in fuz_blog itself, without
  `src/routes`, or with a custom `files.routes`
- `src/routes/post.task.ts` (a project's own, made by `create_blog_post_task`) -
  `gro task src/routes/post.task.ts "Title"` scaffolds a new post at
  `<id>-<slug>/`, the slug from the title or `--slug`
- `src/routes/update_post.task.ts` (made by `create_update_blog_post_task`) -
  `gro task src/routes/update_post.task.ts <post>` updates `date_modified`
  of the post named by its id, `<id>-<slug>` directory name, or slug (unique
  within the blog; see `find_blog_post_dir()`), failing unless exactly one
  `date_modified` value matches, or when the date is before the post's
  `date_published` (when the file has exactly one quoted value)

### Svelte 5 patterns

Components use Svelte 5 runes API with optional `Snippet` props (`meta`,
`footer`, `comments`) for customization. See `BlogPost.svelte` for the pattern.

### Context system

Uses the standardized context pattern from fuz_ui:

- `blog_feed_context` - provides a blog's `BlogFeed` to its subtree

Set `blog_feed_context` with the generated feed in the blog's own
`src/routes/<dirname>/+layout.svelte`, as the template does, or pass the
feed/item directly as props to `BlogPostList` / `BlogPost`. The template's root
`+layout.svelte` only links each registered blog's feed for autodiscovery,
deriving the URLs from `blogs.ts` with `to_blog_feed_url()`.

## Creating a blog post

Run the task:

```bash
gro task src/routes/post.task.ts "My Post Title"
```

This creates `/src/routes/blog/<next_id>-<slug>/+page.svelte` with scaffolded
metadata and runs `gro gen` to update the feed and the redirect route. To change
a post's slug, rename its directory and run `gro gen`; its id URL keeps working.

## Using as a library

Import `BlogPost.svelte` and wrap your content, passing the `post` prop from
your page's module exports.

## Development patterns

### Settings and theming

The app uses `ThemeRoot` wrapper from fuz_ui and provides a Settings dialog
accessible from the context menu for theme customization.

### SvelteKit configuration

- `prerender = true` - full static generation
- `ssr = true` - server-side rendering enabled
- Uses SvelteKit static adapter

## Known limitations

- **Hard-coded `src/routes/` path** - gen and the post tasks find blogs at
  `src/routes/<dirname>` (`to_blog_route_path()`), so a custom SvelteKit
  `files.routes` is unsupported
- **Partial test coverage** - `src/test/` covers post directory parsing and
  discovery, post metadata parsing, gen, the post-item/URL and blog-config
  logic, the redirect helper, post creation and updating, the post tasks, the
  schemas, feed ordering and Atom output, and UTC date formatting; the
  components and `init.task.ts` itself are untested

## Project standards

- TypeScript strict mode
- Svelte 5 with runes API
- tsv (`gro format`) with tabs, 100 char width
- Node >= 24.14
- Tests in `src/test/` (not co-located)

## Related projects

- [`fuz_css`](../fuz_css/CLAUDE.md) - semantic-first CSS framework
- [`fuz_ui`](../fuz_ui/CLAUDE.md) - UI components and docs system
