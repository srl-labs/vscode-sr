// The SR Overview: a tab for each side of an SR OS config that has something on it.

import type { Model } from '../model';
import type { Board } from './board';
import { cards, type Cards } from './cards';
import { routing } from './routing';
import { topology } from './topology';
import { usage } from './usage';

export type Tab = Board | Cards;

export function overview(model: Model): Tab[] {
	const boards = [
		topology(model),
		routing(model),
		usage(model, 'policies', 'Policies', ['Applied at', 'Policies', 'Lists & communities']),
		usage(model, 'filters', 'Filters', ['Applied at', 'Filters', 'Match lists']),
		usage(model, 'qos', 'QoS', ['Applied at', 'QoS policies', 'Built from']),
	].filter((board) => board !== undefined);
	const system = cards(model);
	return system ? [...boards, system] : boards;
}
