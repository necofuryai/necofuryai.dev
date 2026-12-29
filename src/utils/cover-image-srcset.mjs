/*
 * srcset parameters for an image that fills a box spanning the full viewport
 * width and a fixed share of the viewport height with object-fit: cover (the
 * site banner).
 *
 * On landscape viewports the image is width-bound and renders 100vw wide. On
 * viewports narrower than the box height times the image's aspect ratio
 * (portrait phones and tablets) it is height-bound and renders wider than the
 * viewport, so a plain "100vw" would make the browser pick a candidate that is
 * too small. The switch is expressed as a media condition rather than
 * max(100vw, …vh) because Safari supports math functions in `sizes` only from
 * 26.4, and older versions fall back to 100vw.
 */

// Covers 1x laptops (1366) up to 4K at 150% or 1920px-wide 2x displays (3840).
// Astro drops entries wider than the source and adds the source width instead.
const COVER_IMAGE_WIDTHS = [1366, 1920, 2560, 2880, 3200, 3840];
const PORTRAIT_WIDTHS = [480, 640, 828, 960, 1080, 1280, 1440, 1680, 1920];

function gcd(a, b) {
	return b === 0 ? a : gcd(b, a % b);
}

function aspectRatio(width, height) {
	const divisor = gcd(width, height);
	return `${width / divisor}/${height / divisor}`;
}

function assertPositiveInteger(name, value) {
	if (!Number.isInteger(value) || value <= 0) {
		throw new TypeError(`${name} must be a positive integer, got ${value}`);
	}
}

export function coverImageSrcset(width, height, boxHeightVh) {
	assertPositiveInteger("width", width);
	assertPositiveInteger("height", height);
	if (!Number.isFinite(boxHeightVh) || boxHeightVh <= 0) {
		throw new TypeError(
			`boxHeightVh must be a positive number, got ${boxHeightVh}`,
		);
	}

	// Work in hundredths of a vh so that fractional heights such as 37.5 stay
	// exact integers; finer fractions are rounded to 0.01vh.
	const boxHeightCentiVh = Math.round(boxHeightVh * 100);

	// The image becomes height-bound when the viewport aspect ratio (vw/vh)
	// drops below boxHeightVh * width / (100 * height).
	const numerator = boxHeightCentiVh * width;
	const ratio = aspectRatio(numerator, 10000 * height);

	// The height-bound rendered width in hundredths of a vh, rounded up so the
	// browser never picks a candidate below it. Dividing the integers last keeps
	// exact results exact.
	const renderedVh = Math.ceil(numerator / height) / 100;

	// A centered square keeps the original scale only while the viewport is
	// no wider than the banner is tall. Both versions then fill it by height.
	const squareRatio = aspectRatio(boxHeightCentiVh, 10000);
	const portrait =
		width > height
			? {
					media: `(max-width: 767px) and (max-aspect-ratio: ${squareRatio})`,
					sizes: `${boxHeightCentiVh / 100}vh`,
					widths: [...PORTRAIT_WIDTHS.filter((size) => size < height), height],
				}
			: undefined;

	return {
		widths: [...COVER_IMAGE_WIDTHS],
		sizes: `(min-aspect-ratio: ${ratio}) 100vw, ${renderedVh}vh`,
		portrait,
	};
}
