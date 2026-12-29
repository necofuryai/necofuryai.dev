import { h } from "hastscript";
import { SKIP, visit } from "unist-util-visit";
import { contentLocale } from "./remark-directive-rehype.js";

// Run before KaTeX and Astro's raw HTML pass. GFM tables already have
// a thead and alignment attributes. Keep the entire table intact.
export function rehypeTables() {
	return (tree, file) => {
		let number = 0;
		visit(
			tree,
			{ type: "element", tagName: "table" },
			(table, index, parent) => {
				const head = table.children.find((child) => child.tagName === "thead");
				if (!head || parent.properties?.className?.includes("table-viewport"))
					return SKIP;

				visit(head, { type: "element", tagName: "th" }, (cell) => {
					cell.properties.scope = "col";
				});
				number++;
				const english = contentLocale(file) === "en";
				parent.children[index] = h("scroll-table", [
					h(
						"div.table-viewport",
						{
							role: "group",
							ariaLabel: english ? `Table ${number}` : `表 ${number}`,
							tabIndex: 0,
						},
						table,
					),
					h("span.table-hint", { hidden: true, dataPagefindIgnore: "" }, [
						h("span", { ariaHidden: "true" }, "↔"),
						english ? "Scroll horizontally" : "横にスクロール",
					]),
				]);
				return SKIP;
			},
		);
	};
}
