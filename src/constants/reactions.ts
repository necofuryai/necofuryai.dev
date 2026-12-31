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

export type ReactionCollection = "bits" | "posts";
export const MAX_REACTION_IDS = 50;

const uuid =
	/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

export function isReactionId(value: unknown): value is string {
	return typeof value === "string" && uuid.test(value);
}

export function isReactionCollection(
	value: unknown,
): value is ReactionCollection {
	return value === "bits" || value === "posts";
}

export function isReaction(value: unknown): value is Reaction {
	return typeof value === "string" && Object.hasOwn(REACTIONS, value);
}
