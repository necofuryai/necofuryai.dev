type Post = {
	id: string;
	data: { reactionId?: string; draft: boolean };
};

// Check drafts too so copying an article cannot silently reuse its counts.
// Translations and fallback pages always read the original's identifier.
export function postReactionCatalog(posts: Post[]) {
	const owners = new Map<string, string>();
	const published: string[] = [];
	for (const { id, data } of posts) {
		if (id.startsWith("en/") || !data.reactionId) continue;
		const owner = owners.get(data.reactionId);
		if (owner !== undefined)
			throw new Error(`Duplicate reactionId in posts/${owner} and posts/${id}`);
		owners.set(data.reactionId, id);
		if (!data.draft) published.push(data.reactionId);
	}
	return published.sort();
}
