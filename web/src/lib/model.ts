// The records Rootbook keeps. The server has the same shapes in
// internal/model/model.go; change both together.

export type Interval = { n: number; unit: 'day' | 'week' | 'month' };

export const statuses = ['in polybag', 'planted', 'growing', 'sick', 'dead'] as const;
export type Status = (typeof statuses)[number];

export const actions = [
	'Bought',
	'Hole dug',
	'Planted',
	'Fertilizer',
	'Watering',
	'Mulching',
	'Pest / disease',
	'Measured',
	'Other',
] as const;
export type Action = (typeof actions)[number];

export type Unit = 'g' | 'ml' | 'ft' | 'm' | 'piece' | 'lot';

/** A piece of land where trees stand. Its location is for the rain forecast. */
export type Property = { name: string; latitude: number | null; longitude: number | null };

/** The id of the property that every new database starts with. */
export const firstProperty = 'first';

/** Returns a tree ID the way the server keeps it, without needless spaces. */
export const tidyTreeId = (typed: string) => typed.trim().replace(/\s+/g, ' ');

/** An ID that a tree had, and the property it had it in. */
export type Former = { property: string; treeId: string };

export type Tree = {
	property: string;
	/** Its name in its property, such as "Coconut 1". */
	treeId: string;
	/** IDs this tree had before it was corrected or moved. They stay taken where it had them. */
	former?: Former[];
	kind: string;
	type: string;
	boughtDate: string;
	source: string;
	plantedDate: string;
	place: string;
	status: Status;
	notes: string;
};

/** An amount of a material, in the material's unit. Null means "not known". */
export type Use = { material: string; perTree: number | null };
export type Measure = { heightCm: number | null; leaves: number | null };

export type Entry = {
	date: string;
	/** Where it was done, which stays so when a tree is moved later. Empty for a job of no property. */
	property: string;
	trees: string[];
	action: Action;
	details: string;
	uses?: Use[];
	how?: string;
	measures?: Record<string, Measure>;
	job?: string;
	createdAt: string;
};

/** `date` is the next date for as long as the job was last done on `after`. */
export type Job = {
	title: string;
	action: Action;
	/** Only for a job without trees; empty when that is for no property. */
	property: string;
	trees: string[];
	date: string;
	after: string;
	every: Interval | null;
	note: string;
};

export type PlanRow = {
	kind: string;
	material: string;
	fromMonths: number;
	untilMonths: number | null;
	every: Interval;
	amount: number;
};

export type Postponement = { tree: string; material: string; date: string; after: string };

export type Purchase = {
	/** Empty when it is for all properties. */
	property: string;
	/** Empty when it is not known. */
	date: string;
	item: string;
	details: string;
	quantity: number | null;
	unit: string;
	unitPriceCents: number | null;
	totalCents: number;
	category: string;
	place: string;
	receipt: string;
	trees: string[];
	material: string;
	materialAmount: number | null;
	/** The property where the material is, when that is kept separately at each. */
	keptAt?: string;
	createdAt: string;
};

export type Material = {
	name: string;
	unit: Unit;
	fertilizer: boolean;
	/** Whether each property has its own, instead of one place for all of them. */
	separate?: boolean;
	note: string;
};
export type Count = {
	material: string;
	/** Where it was counted, for a material that is kept separately at each property. */
	property?: string;
	date: string;
	amount: number | null;
	createdAt: string;
};
export type Contact = { name: string; role: string; place: string; phone: string; note: string };

export type Photo = {
	date: string;
	note: string;
	tree?: string;
	entry?: string;
	purchase?: string;
	createdAt: string;
};

export type Settings = {
	reminderTime: string;
	timeZone: string;
	rainyMm: number;
};

/** The settings that apply until the owner saves them. */
export const defaultSettings: Settings = {
	reminderTime: '07:00',
	timeZone: 'Asia/Colombo',
	rainyMm: 5,
};

export type Data = {
	properties: Property;
	trees: Tree;
	entries: Entry;
	jobs: Job;
	plan: PlanRow;
	postponements: Postponement;
	purchases: Purchase;
	materials: Material;
	counts: Count;
	contacts: Contact;
	photos: Photo;
	settings: Settings;
};
export type Collection = keyof Data;
export type Item<T> = { id: string; data: T };
export type Garden = { [C in Collection]: Item<Data[C]>[] };

export function emptyGarden(): Garden {
	return {
		properties: [],
		trees: [],
		entries: [],
		jobs: [],
		plan: [],
		postponements: [],
		purchases: [],
		materials: [],
		counts: [],
		contacts: [],
		photos: [],
		settings: [],
	};
}

/** Writes one record, or deletes it. */
export type Op = { collection: Collection; id: string; delete?: true; data?: Data[Collection] };

export function put<C extends Collection>(collection: C, id: string, data: Data[C]): Op {
	return { collection, id, data };
}

export function remove(collection: Collection, id: string): Op {
	return { collection, id, delete: true };
}

/**
 * Makes an id no other record has. crypto.randomUUID would do, but browsers only
 * have it on HTTPS pages.
 */
export function newId(): string {
	return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join(
		'',
	);
}
