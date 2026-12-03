import { fs } from '@fuzdev/gro/fs.ts';

import { create_blog_post_task } from '#lib/blog_tasks.ts';
import { blogs } from './blogs.ts';

/** @nodocs */
export const task = create_blog_post_task({
	project: fs.project,
	blogs,
	fuz_blog_import_path: '#lib'
});
