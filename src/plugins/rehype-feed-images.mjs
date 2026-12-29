import { visit } from "unist-util-visit";

// Astro has collected local paths at this point, but has not replaced img
// sources with optimized URLs yet. Mark the source by index, not by filename.
export function rehypeFeedImages() {
	return (tree, file) => {
		const paths = file.data.astro.localImagePaths;
		if (!paths?.length) return;
		const indices = new Map(paths.map((src, index) => [src, index]));
		visit(tree, { type: "element", tagName: "img" }, (node) => {
			const src = node.properties.src;
			if (typeof src !== "string") return;
			const index = indices.get(decodeURI(src));
			if (index !== undefined) node.properties["data-feed-image"] = index;
		});
	};
}
