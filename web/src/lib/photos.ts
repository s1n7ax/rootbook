import type { StoredPhoto } from './db.ts';
import { newId } from './model.ts';

const longestSide = 2560;

/** The chosen file is not a picture that this browser can read. */
export class UnreadablePictureError extends Error {
	override name = 'UnreadablePictureError';
}

/** A photo that was chosen but not saved yet. */
export type NewPhoto = { date: string; stored: StoredPhoto };

/**
 * Prepares a chosen file: reads the day it was taken, then makes it small enough
 * to wait on the phone.
 *
 * @throws {UnreadablePictureError} when the browser cannot read the file.
 */
export async function prepare(file: File, timeZone: string): Promise<NewPhoto> {
	const taken = readTakenDate(await file.slice(0, 256 * 1024).arrayBuffer());
	const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch((err) => {
		console.warn('a picture cannot be read', err);
		throw new UnreadablePictureError(`${file.name} is not a picture that this browser can read.`);
	});
	const scale = Math.min(1, longestSide / Math.max(picture.width, picture.height));
	const canvas = document.createElement('canvas');
	canvas.width = Math.round(picture.width * scale);
	canvas.height = Math.round(picture.height * scale);
	canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
	picture.close();
	const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
	if (!blob) throw new UnreadablePictureError(`${file.name} is too large for this browser.`);
	const modified = new Intl.DateTimeFormat('en-CA', { timeZone, dateStyle: 'short' }).format(
		file.lastModified,
	);
	return {
		date: taken ?? modified,
		stored: { id: newId(), bytes: await blob.arrayBuffer(), type: blob.type },
	};
}

/** Reads the day a JPEG was taken from its EXIF data, when it has any. */
export function readTakenDate(file: ArrayBuffer): string | undefined {
	const view = new DataView(file);
	try {
		if (view.getUint16(0) !== 0xffd8) return undefined;
		for (let at = 2; view.getUint8(at) === 0xff; at += 2 + view.getUint16(at + 2)) {
			// An APP1 segment that starts with "Exif".
			if (view.getUint16(at) === 0xffe1 && view.getUint32(at + 4) === 0x45786966)
				return readExif(view, at + 10);
		}
	} catch (err) {
		if (!(err instanceof RangeError)) throw err; // the data ends too early, so there is no date
	}
	return undefined;
}

function readExif(view: DataView, start: number): string | undefined {
	const little = view.getUint16(start) === 0x4949;
	const find = (directory: number, tag: number): number | undefined => {
		const count = view.getUint16(directory, little);
		for (let i = 0; i < count; i++) {
			const field = directory + 2 + 12 * i;
			if (view.getUint16(field, little) === tag) return start + view.getUint32(field + 8, little);
		}
		return undefined;
	};
	const exif = find(start + view.getUint32(start + 4, little), 0x8769);
	const original = exif && find(exif, 0x9003);
	if (!original) return undefined;
	const text = String.fromCharCode(...new Uint8Array(view.buffer, view.byteOffset + original, 10));
	const date = text.replaceAll(':', '-');
	return /^[12]\d{3}-[01]\d-[0-3]\d$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : undefined;
}
