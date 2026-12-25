import { expect, test } from 'vitest';
import { readTakenDate } from './photos.ts';

/** Builds the start of a JPEG with the day it was taken, as a camera writes it. */
function jpeg(taken: string, little: boolean): ArrayBuffer {
	const view = new DataView(new ArrayBuffer(120));
	const tiff = 12;
	view.setUint16(0, 0xffd8);
	view.setUint16(2, 0xffe1);
	view.setUint16(4, 100);
	view.setUint32(6, 0x45786966);
	view.setUint16(tiff, little ? 0x4949 : 0x4d4d);
	view.setUint16(tiff + 2, 42, little);
	view.setUint32(tiff + 4, 8, little);
	const directory = (at: number, tag: number, value: number) => {
		view.setUint16(tiff + at, 1, little);
		view.setUint16(tiff + at + 2, tag, little);
		view.setUint32(tiff + at + 10, value, little);
	};
	directory(8, 0x8769, 30);
	directory(30, 0x9003, 60);
	[...taken].forEach((c, i) => view.setUint8(tiff + 60 + i, c.charCodeAt(0)));
	return view.buffer;
}

test('the day a photo was taken', () => {
	expect(readTakenDate(jpeg('2026:09:08 10:11:12', true))).toBe('2026-09-08');
	expect(readTakenDate(jpeg('2026:09:08 10:11:12', false))).toBe('2026-09-08');
	expect(readTakenDate(jpeg('0000:00:00 00:00:00', true))).toBeUndefined();
	expect(readTakenDate(new ArrayBuffer(0))).toBeUndefined();
	expect(readTakenDate(new Uint8Array([0xff, 0xd8, 0xff]).buffer)).toBeUndefined();
	expect(readTakenDate(new TextEncoder().encode('<svg></svg>').buffer as ArrayBuffer)).toBeUndefined();
});
