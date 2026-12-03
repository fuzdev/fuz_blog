import type { Tome } from '@fuzdev/fuz_ui/tome.ts';
import IntroductionPage from './introduction/+page.svelte';
import ApiPage from './api/+page.svelte';

export const tomes: Array<Tome> = [
	{
		slug: 'introduction',
		category: 'guide',
		Component: IntroductionPage,
		related_tomes: ['api'],
		related_modules: [
			'blog.ts',
			'blog_config.ts',
			'blog_feed_context.ts',
			'blog_gen.ts',
			'blog_post_dir.ts',
			'blog_post_id.ts',
			'blog_post_metadata.ts',
			'blog_post_pathname.ts',
			'blog_post_redirect.ts',
			'blog_helpers.ts',
			'blog_tasks.ts',
			'feed.ts'
		],
		related_declarations: [
			'BlogConfig',
			'BlogFeed',
			'blog_feed_context',
			'create_blog_gen',
			'create_blog_post',
			'create_blog_post_task'
		]
	},
	{
		slug: 'api',
		category: 'reference',
		Component: ApiPage,
		related_tomes: ['introduction'],
		related_modules: [],
		related_declarations: []
	}
];
