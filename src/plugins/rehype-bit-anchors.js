import { visit } from "unist-util-visit";

// A feed can contain many copies of the same heading or footnote label.
// Prefix before autolinking so list and detail use identical fragments.
export function rehypeBitAnchors() {
	return (tree, file) => {
		if (!/[/\\]src[/\\]content[/\\]bits[/\\]/.test(file.path)) return;
		const prefix = `bit-${file.stem}--`;
		const ids = new Set();
		visit(tree, "element", ({ properties }) => {
			const { id } = properties;
			if (typeof id !== "string") return;
			ids.add(id);
			ids.add(encodeURIComponent(id));
			properties.id = prefix + id;
		});
		if (!ids.size) return;
		visit(tree, "element", ({ properties }) => {
			const { href } = properties;
			if (
				typeof href === "string" &&
				href.startsWith("#") &&
				ids.has(href.slice(1))
			) {
				properties.href = `#${prefix}${href.slice(1)}`;
			}
			for (const attr of ["ariaDescribedBy", "ariaLabelledBy"]) {
				const references = properties[attr];
				if (Array.isArray(references)) {
					properties[attr] = references.map((id) =>
						ids.has(id) ? prefix + id : id,
					);
				}
			}
		});
	};
}
