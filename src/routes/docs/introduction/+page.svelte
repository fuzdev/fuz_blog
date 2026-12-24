<script lang="ts">
	import Code from '@fuzdev/fuz_code/Code.svelte';
	import TomeContent from '@fuzdev/fuz_ui/TomeContent.svelte';
	import TomeSection from '@fuzdev/fuz_ui/TomeSection.svelte';
	import TomeSectionHeader from '@fuzdev/fuz_ui/TomeSectionHeader.svelte';
	import TomeLink from '@fuzdev/fuz_ui/TomeLink.svelte';
	import DeclarationLink from '@fuzdev/fuz_ui/DeclarationLink.svelte';
	import { tome_get_by_slug } from '@fuzdev/fuz_ui/tome.ts';

	const tome = tome_get_by_slug('introduction');

	/* eslint-disable @typescript-eslint/no-unnecessary-template-expression */
</script>

<TomeContent {tome}>
	<section>
		<p>
			fuz_blog is a SvelteKit blog template and a library for adding blogs to existing projects.
			Each post is a SvelteKit route in an <code>&lt;id&gt;-&lt;slug&gt;</code> directory that
			exports its own metadata, and <code>gro gen</code> validates them to produce an Atom feed, a
			runtime feed module, and a route redirecting each bare post id to its post. Everything is
			statically generated -- no database, no admin interface. See the
			<TomeLink slug="api">API reference</TomeLink> for the full surface.
		</p>
		<TomeSection>
			<TomeSectionHeader text="Install" />
			<p>
				Published as <code>@fuzdev/fuz_blog</code> to
				<a href="https://www.npmjs.com/package/@fuzdev/fuz_blog">npm</a>:
			</p>
			<Code lang="bash" content={`npm i -D @fuzdev/fuz_blog`} />
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Set up a blog" />
			<p>In a SvelteKit project, run fuz_blog's <code>init</code> task by its path:</p>
			<Code lang="bash" content={`gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js`} />
			<p>
				It creates whatever is missing -- the <code>src/routes/blogs.ts</code> registry, the local
				gen and task files, <code>src/params.ts</code>, the blog's <code>+layout.svelte</code> and
				<code>+page.svelte</code>, and a root <code>+layout.svelte</code> linking the feeds -- then
				runs <code>gro gen</code>. It never overwrites a file: for an existing registry without the
				blog, params module without the matcher, or root layout without the feed links, it prints
				the code to add, and it skips any other existing file without checking it. Running it again
				changes nothing. The feed metadata defaults from <code>package.json</code>'s
				<code>homepage</code>, <code>name</code>, <code>description</code>, and <code>author</code>,
				overridden by flags -- pass <code>--url</code> when <code>homepage</code> is a repo page
				rather than your site:
			</p>
			<Code
				lang="bash"
				content={`$ gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js --dirname notes --url https://www.example.com
$ gro task node_modules/@fuzdev/fuz_blog/dist/init.task.js --help`}
			/>
			<p>The sections below describe the pieces it wires up.</p>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Declare your blogs" />
			<p>
				Declare your blogs in <code>src/routes/blogs.ts</code> — one entry per blog, each with a
				route <code>dirname</code> and feed metadata:
			</p>
			<Code
				lang="ts"
				content={`// src/routes/blogs.ts
import type {BlogConfig} from '@fuzdev/fuz_blog/blog_config.ts';

export const blogs: Array<BlogConfig> = [
	{
		dirname: 'blog',
		feed: {
			title: 'my blog',
			home_page_url: 'https://www.example.com/blog',
			// ...the rest of the feed metadata
		},
	},
];`}
			/>
			<p>
				Set <code>home_page_url</code> to the blog's index page: its path must end with the
				<code>dirname</code>, after any deploy base path, and <code>gro gen</code> fails otherwise.
				Post URLs derive from it, and so does the feed's own URL,
				<code>&lt;home_page_url&gt;/feed.xml</code> (see
				<DeclarationLink name="to_blog_feed_url" />).
			</p>
			<p>
				See <DeclarationLink name="BlogConfig" /> for the rest of the options, like customizing what
				<code>gro task src/routes/post.task.ts</code> scaffolds.
			</p>
			<p>
				A genfile gives the registry and a read-only handle on the project to
				<DeclarationLink name="create_blog_gen" />, which <code>gro gen</code> runs:
			</p>
			<Code
				lang="ts"
				content={`// src/routes/blog.gen.ts
import {fs} from '@fuzdev/gro/fs.ts';
import {create_blog_gen} from '@fuzdev/fuz_blog/blog_gen.ts';

import {blogs} from './blogs.ts';

/** @nodocs */
export const gen = create_blog_gen({project: fs.project.readonly(), blogs});`}
			/>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Post directories" />
			<p>
				Each post lives at
				<code>src/routes/&lt;dirname&gt;/&lt;id&gt;-&lt;slug&gt;/+page.svelte</code>, like
				<code>src/routes/blog/1-hello-world/+page.svelte</code>, so its URL is its directory,
				<code>/blog/1-hello-world</code>, and the route is yours to extend with a
				<code>+page.ts</code> or colocated assets. The id is a positive integer and the slug is
				lowercase letters and digits joined by single hyphens. Ids may have gaps but not repeats.
			</p>
			<p>
				For a blog with posts, <code>gro gen</code> also writes
				<code>src/routes/&lt;dirname&gt;/[post=blog_post_id]/+page.ts</code>, which redirects
				<code>/blog/1</code> to <code>/blog/1-hello-world</code>. Each feed entry's id is that id
				URL, stable across slug changes, so after renaming a post's directory its id URL still
				resolves but its old slug URL does not.
			</p>
			<p>
				Register the route's <code>blog_post_id</code> param matcher in <code>src/params.ts</code>,
				adding it to your <code>defineParams</code> call if you already have one, so the route only
				matches bare ids:
			</p>
			<Code
				lang="ts"
				content={`// src/params.ts
import {defineParams} from '@sveltejs/kit/params';
import {blog_post_id_param} from '@fuzdev/fuz_blog/blog_post_id.ts';

export const params = defineParams({blog_post_id: blog_post_id_param});`}
			/>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Render a post" />
			<p>
				A post's <code>+page.svelte</code> exports its metadata as <code>post</code> from its
				<code>&lt;script module&gt;</code>, checked against
				<DeclarationLink name="BlogPostMetadata" />, and renders whatever it likes. Wrapping the
				content in <code>BlogPost</code> adds the title, dates, and canonical link from the post's
				entry in the blog's feed context (see below); without a matching entry it renders an error
				in place of the content:
			</p>
			<Code
				content={`<!-- src/routes/blog/1-hello-world/+page.svelte -->
${'<'}script lang="ts" module>
	import type {BlogPostMetadata} from '@fuzdev/fuz_blog/blog.ts';

	export const post = {
		title: 'Hello world',
		date_published: '2024-07-10T16:04:49.688Z',
		date_modified: '2024-07-10T16:04:49.688Z',
		summary: 'the first post',
		tags: ['meta'],
	} satisfies BlogPostMetadata;
</script>

${'<'}script lang="ts">
	import BlogPost from '@fuzdev/fuz_blog/BlogPost.svelte';
</script>

<BlogPost {post}>
	<p>the content</p>
</BlogPost>`}
			/>
			<p>
				<code>gro gen</code> reads <code>post</code> from the file's text, without running it (see
				<DeclarationLink name="parse_blog_post_metadata" />). So the
				<code>&lt;script module&gt;</code> goes before the markup, <code>export const post</code>
				goes first in it after the imports, and its value is a literal -- strings, numbers,
				booleans, <code>null</code>, arrays, and objects, with no variables, calls, spreads, or
				<code>{'${}'}</code> substitutions. Any type on it, by annotation, <code>satisfies</code>,
				or <code>as</code>, is a name, so import a named type like <code>BlogPostMetadata</code>
				instead of writing one inline, and end the declaration with <code>;</code>. Anything else
				fails <code>gro gen</code>, naming the line. A later change to <code>post</code> on the page
				doesn't reach the feed.
			</p>
			<p>
				<code>BlogPost</code>'s optional <code>meta</code> and <code>comments</code> snippets
				receive the post's feed entry and its <code>post</code>, so one snippet shared by many posts
				can render the fields you add beyond <DeclarationLink name="BlogPostMetadata" />, like a
				devlog's <code>series</code>. <code>BlogPost</code> is generic over the post: its type is
				inferred from the <code>post</code> you pass, so with <code>satisfies</code> keeping the
				extra fields, an inline snippet sees <code>post.series</code> as a <code>string</code>. A
				shared snippet types its <code>post</code> with your own post type, and each post passing it
				must have those fields:
			</p>
			<Code
				content={`<!-- src/routes/devlog/PostSnippets.svelte -->
${'<'}script lang="ts" module>
	import type {BlogFeedItem, BlogPostMetadata} from '@fuzdev/fuz_blog/blog.ts';

	export type DevlogPostMetadata = BlogPostMetadata & {series: string};

	export {series};
</script>

{#snippet series(item: BlogFeedItem, post: DevlogPostMetadata)}
	<p>post {item.blog_post_id}, in the series {post.series}</p>
{/snippet}

<!-- in each devlog post -->
${'<'}script lang="ts" module>
	import type {DevlogPostMetadata} from '../PostSnippets.svelte';

	export const post = {
		// ...the BlogPostMetadata fields
		series: 'some-series',
	} satisfies DevlogPostMetadata;
</script>

${'<'}script lang="ts">
	import {series} from '../PostSnippets.svelte';
</script>

<BlogPost {post} meta={series}>...</BlogPost>`}
			/>
			<p>
				<code>BlogPostList</code> renders a blog's index, newest first, from its generated
				<code>feed</code>:
			</p>
			<Code
				content={`<!-- src/routes/blog/+page.svelte -->
${'<'}script lang="ts">
	import BlogPostList from '@fuzdev/fuz_blog/BlogPostList.svelte';

	import {feed} from './feed.ts';
</script>

<BlogPostList {feed} />`}
			/>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Publish the feed" />
			<p>
				Set each blog's generated <code>feed</code> as the feed context in its own layout, so
				<code>BlogPost</code> and <code>BlogBreadcrumb</code> in that subtree read the right blog:
			</p>
			<Code
				content={`<!-- src/routes/blog/+layout.svelte -->
${'<'}script lang="ts">
	import {blog_feed_context} from '@fuzdev/fuz_blog/blog_feed_context.ts';

	import {feed} from './feed.ts';

	const {children} = $props();

	blog_feed_context.set(feed);
</script>

{@render children()}`}
			/>
			<p>
				To enable your generated <code>feed.xml</code>, include it as a <code>link</code> in your
				root layout so feed readers discover it from any page:
			</p>
			<Code
				content={`<!-- src/routes/+layout.svelte -->
${'<'}script lang="ts">
	import {to_blog_feed_url} from '@fuzdev/fuz_blog/blog.ts';

	import {blogs} from './blogs.ts';
</script>

<svelte:head>
	<title>(your title here)</title>
	{#each blogs as blog (blog.dirname)}
		<link
			rel="alternate"
			type="application/atom+xml"
			title={blog.feed.title}
			href={to_blog_feed_url(blog.feed.home_page_url)}
		/>
	{/each}
</svelte:head>`}
			/>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Create a new post" />
			<p>
				Gro runs a project task by its path, so <code>init</code> creates a local task file that
				hands the project directory and the registry to
				<DeclarationLink name="create_blog_post_task" />, and the same for
				<code>update_post.task.ts</code> with
				<DeclarationLink name="create_update_blog_post_task" />:
			</p>
			<Code
				lang="ts"
				content={`// src/routes/post.task.ts
import {fs} from '@fuzdev/gro/fs.ts';
import {create_blog_post_task} from '@fuzdev/fuz_blog/blog_tasks.ts';

import {blogs} from './blogs.ts';

/** @nodocs */
export const task = create_blog_post_task({project: fs.project, blogs});`}
			/>
			<Code
				lang="bash"
				content={`$ gro task src/routes/post.task.ts "Some post title"
$ gro task src/routes/post.task.ts "Some post title" --slug custom-slug
$ gro task src/routes/post.task.ts --help`}
			/>
		</TomeSection>
		<TomeSection>
			<TomeSectionHeader text="Update an existing post" />
			<p>
				Name the post by its id, its directory name, or its slug, which must match only one post:
			</p>
			<Code
				lang="bash"
				content={`$ gro task src/routes/update_post.task.ts 1
$ gro task src/routes/update_post.task.ts 1-hello-world
$ gro task src/routes/update_post.task.ts hello-world
$ gro task src/routes/update_post.task.ts --help`}
			/>
		</TomeSection>
	</section>
</TomeContent>
