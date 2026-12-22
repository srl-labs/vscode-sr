// Parts of the model in words.

import type { Section, Setting } from '../model';

/** `3 entries`. */
export function count(number: number, word: string): string {
	return number === 1 ? `1 ${word}` : `${number} ${word.endsWith('y') ? `${word.slice(0, -1)}ies` : `${word}s`}`;
}

/** What is there, joined: `AS 65000 · 2 peers`. */
export function dots(...parts: Array<string | false | undefined>): string | undefined {
	return parts.filter(Boolean).join(' · ') || undefined;
}

/** A word before a value, if there is one. */
export const told = (word: string, value: string | undefined): string | undefined => (value ? `${word} ${value}` : undefined);

/** `bgp`, `isis 0`. */
export const label = (thing: { type: string; name?: string }): string => (thing.name ? `${thing.type} ${thing.name}` : thing.type);

const said = (setting: Setting): string => [setting.name, ...setting.values].join(' ');

/** How many there are of the first few types of named things: `2 interfaces · 1 area`. */
export function census(things: Array<{ type: string; name?: string }>): string | undefined {
	const counts = new Map<string, number>();
	things.filter((thing) => thing.name).forEach(({ type }) => counts.set(type, (counts.get(type) ?? 0) + 1));
	return dots(...[...counts].slice(0, 3).map(([type, number]) => count(number, type)));
}

/** What a section is about, in a few words: its first setting, or else what is in it. */
export function summary(section: Pick<Section, 'settings' | 'sections'>, depth = 3): string | undefined {
	if (section.settings.length) {
		return said(section.settings[0]);
	}
	const inner = section.sections.find((s) => s.name) ?? section.sections[0];
	return inner && (inner.name ? label(inner) : depth ? summary(inner, depth - 1) : undefined);
}
