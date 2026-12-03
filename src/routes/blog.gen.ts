import { fs } from '@fuzdev/gro/fs.ts';

import { create_blog_gen } from '#lib/blog_gen.ts';
import { blogs } from './blogs.ts';

/** @nodocs */
export const gen = create_blog_gen({
	project: fs.project.readonly(),
	blogs,
	fuz_blog_import_path: '#lib'
});
