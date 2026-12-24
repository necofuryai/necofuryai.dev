export const REACTIONS = {
	thumbs_up: "👍",
	thumbs_down: "👎",
	heart: "❤️",
	tada: "🎉",
	eyes: "👀",
	bulb: "💡",
	rocket: "🚀",
} as const;

export type Reaction = keyof typeof REACTIONS;

export function isReaction(value: string): value is Reaction {
	return Object.hasOwn(REACTIONS, value);
}
