import { getSortedBits } from "@utils/content-utils";

export async function GET(): Promise<Response> {
	const bits = await getSortedBits("ja", false);
	return Response.json(
		bits.map(({ data }) => ({
			id: data.bitId,
			published: data.published.getTime(),
			tags: [...new Set(data.tags)],
		})),
	);
}
