import { defineCollection } from "astro:content";
import { existsSync } from "node:fs";
import { glob } from "astro/loaders";
import { z } from "astro/zod";
import { bitEntryId } from "./utils/bits/bit-slug";
import { bitSchema, validateBitIds } from "./utils/bits/bit-source";
import { discussionNumber } from "./utils/discussions";
import { seriesSchema } from "./utils/post-series";

const bitsDirectory = "./src/content/bits";
const bitFiles = glob({
	base: bitsDirectory,
	pattern: "**/*.md",
	generateId: ({ entry }) => bitEntryId(entry),
});
const bitsCollection = defineCollection({
	loader: {
		name: "bits",
		async load(context) {
			// new-bit creates this directory on demand. In dev, always register
			// glob's watcher so the first manuscript appears without a restart.
			if (
				!context.watcher &&
				!existsSync(new URL(bitsDirectory, context.config.root))
			) {
				context.store.clear();
				return;
			}
			await bitFiles.load(context);
			validateBitIds(context.store.values());
		},
	},
	schema: bitSchema,
});

const postsCollection = defineCollection({
	loader: glob({ base: "./src/content/posts", pattern: "**/*.{md,mdx}" }),
	schema: z.object({
		title: z.string(),
		published: z.date(),
		updated: z.date().optional(),
		draft: z.boolean().optional().default(false),
		reactionId: z.uuidv4().toLowerCase().optional(),
		discussionNumber: discussionNumber.optional(),
		promotion: z.boolean().optional().default(false),
		description: z.string().optional().default(""),
		image: z.string().optional().default(""),
		tags: z.array(z.string()).optional().default([]),
		category: z.string().optional().nullable().default(""),
		series: seriesSchema.optional(),
		lang: z.string().optional().default(""),

		/* For internal use */
		prevTitle: z.string().default(""),
		prevSlug: z.string().default(""),
		nextTitle: z.string().default(""),
		nextSlug: z.string().default(""),
	}),
});
const specCollection = defineCollection({
	loader: glob({ base: "./src/content/spec", pattern: "**/*.{md,mdx}" }),
	schema: z.object({}),
});
// No type annotation here: Astro's generated types infer each collection's
// entry data type from `typeof collections`, and an annotation would erase
// the schema information (making entry.data `unknown`).
export const collections = {
	posts: postsCollection,
	bits: bitsCollection,
	spec: specCollection,
};
