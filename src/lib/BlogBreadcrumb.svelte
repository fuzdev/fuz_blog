<script lang="ts">
	import Breadcrumb from '@fuzdev/fuz_ui/Breadcrumb.svelte';
	import type { ComponentProps } from 'svelte';

	import { blog_feed_context } from './blog_feed_context.ts';

	// every `Breadcrumb` prop but `piece`, which this component owns
	const props: Omit<ComponentProps<typeof Breadcrumb>, 'piece'> = $props();

	const feed = blog_feed_context.get();

	// piece paths and item pathnames are both app-relative, without the base path
	const items_by_pathname = new Map(feed.items.map((item) => [item.pathname, item]));
</script>

<!--
	@component
	A fuz_ui `Breadcrumb` that shows a post's piece as its id, `1` for `1-my-post`,
	titled with the post's title, while the link keeps the post's canonical path.
	Reads the blog's feed from `blog_feed_context`; pieces that aren't a post in the feed
	keep their names. Takes every `Breadcrumb` prop but `piece`.
-->

<Breadcrumb {...props}>
	{#snippet piece(path_piece)}
		{@const item = items_by_pathname.get(path_piece.path)}
		{#if item}<span title={item.title}>{item.blog_post_id}</span>{:else}{path_piece.name}{/if}
	{/snippet}
</Breadcrumb>
