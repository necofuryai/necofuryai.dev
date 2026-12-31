import { icons as symbols } from "@iconify-json/material-symbols";
import { resolveIconData } from "../icon-data.mjs";

export const reactionIcons = {
	add: resolveIconData(symbols, "add-reaction-outline-rounded"),
	close: resolveIconData(symbols, "close-rounded"),
	done: resolveIconData(symbols, "check-rounded"),
};
