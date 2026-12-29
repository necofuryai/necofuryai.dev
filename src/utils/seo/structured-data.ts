import { profileConfig } from "../../config";
import { url } from "../url-utils";

const aboutUrl = new URL(url("/about/"), import.meta.env.SITE);

// About の mainEntity と各記事の author は同じ人物を指す。
export const author = {
	"@type": "Person",
	"@id": new URL("#person", aboutUrl).href,
	name: profileConfig.name,
	alternateName: profileConfig.alternateName,
	url: aboutUrl.href,
};
