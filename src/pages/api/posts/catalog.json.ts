import { getCollection } from "astro:content";
import { postReactionCatalog } from "@utils/reactions/post-catalog";

export async function GET(): Promise<Response> {
	return Response.json(postReactionCatalog(await getCollection("posts")));
}
