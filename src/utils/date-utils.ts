export function formatCopyrightYear(date: Date): string {
	return date.toLocaleDateString("en", {
		timeZone: "Asia/Tokyo",
		year: "numeric",
	});
}

export function formatDateToYYYYMMDD(date: Date): string {
	return date.toISOString().substring(0, 10);
}

// Posts display calendar dates. Keep the byline and JSON-LD in sync.
export function postDates(published: Date, updated?: Date) {
	const datePublished = formatDateToYYYYMMDD(published);
	const modified = updated && formatDateToYYYYMMDD(updated);
	return {
		datePublished,
		dateModified: modified && modified > datePublished ? modified : undefined,
	};
}
