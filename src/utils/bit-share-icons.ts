import { icons as brands } from "@iconify-json/fa6-brands";
import { icons as symbols } from "@iconify-json/material-symbols";
import { icons as simple } from "@iconify-json/simple-icons";
import { resolveIconData } from "./icon-data.mjs";

export const shareIcons = {
	x: resolveIconData(brands, "x-twitter"),
	bluesky: resolveIconData(brands, "bluesky"),
	line: resolveIconData(brands, "line"),
	hatena: resolveIconData(simple, "hatenabookmark"),
	close: resolveIconData(symbols, "close-rounded"),
	copy: resolveIconData(symbols, "content-copy-rounded"),
	done: resolveIconData(symbols, "check-rounded"),
	share: resolveIconData(symbols, "ios-share-rounded"),
};

export const reactionIcons = {
	add: resolveIconData(symbols, "add-reaction-outline-rounded"),
	close: shareIcons.close,
	done: shareIcons.done,
};
