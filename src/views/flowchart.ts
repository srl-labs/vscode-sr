// Where a Flow's flowchart puts things: a question (diamond) per entry down the left; Yes runs right through
// the entry's actions (rectangles) to where it ends (terminator), or loops back to the next question;
// No goes down to the next question, and past the last one to the default action.
// Sizes are fixed per line, so the layout is computed, not measured. The Policy Viewer draws it
// (webview/flow/Flowchart.tsx), and so do its exports: SVG and draw.io.

import type { Outcome } from '../model';
import type { Flow, FlowTerm, Step } from './flow';

export const LINE = 18;
const PAD = 24;
const DIAMOND = 340; // a question's width; its height grows with its lines
export const TEXT = 190; // the text inside a diamond: its middle, where it is wide enough
const BOX = 200; // an action
const BOX_H = 52;
const TERM = 120; // a terminator
const TERM_H = 34;
const GAP_X = 36;
const GAP_Y = 44; // between questions: room for the No label and the loop back
const GUTTER = 130; // the entry's name, left of its brace
export const BRACE = 12;
const LEFT = PAD + GUTTER + BRACE + 8; // where the questions start

const SPINE = LEFT + DIAMOND / 2;
const CHAIN = LEFT + DIAMOND + 56; // where Yes reaches the first action

const ENDS = new Set<Outcome>(['accept', 'reject', 'next-policy', 'other']);

/** When a shape or arrow is on the path of a simulated route or packet: from the start, when entry `step` matched or did not, when no entry did. */
export type On = 'start' | 'fallback' | { step: number; matched: boolean };

interface Box { x: number; y: number; w: number; h: number }

export type Shape =
	| (Box & { kind: 'start'; text: string })
	| (Box & { kind: 'entry'; step: Step }) // the entry's name and description, then a brace as tall as it
	| (Box & { kind: 'question'; step: Step; index: number })
	| (Box & { kind: 'action'; term: FlowTerm; on: On })
	| (Box & { kind: 'end'; text: string; outcome: Outcome; on: On });

export interface Arrow {
	points: Array<[number, number]>; // across and down only
	head: boolean;
	label?: { text: string; x: number; y: number };
	on: On;
}

export interface Chart {
	shapes: Shape[];
	arrows: Arrow[];
	width: number;
	height: number;
}

export const pathOf = (points: Arrow['points']): string => `M${points.map(([x, y]) => `${x},${y}`).join(' L')}`;

/** A `{` as tall as h, BRACE wide: its point to the left, at the middle. */
export function brace(h: number): string {
	const r = BRACE - 1;
	const m = BRACE / 2;
	const c = h / 2;
	return `M${r},1 Q${m},1 ${m},7 V${c - 6} Q${m},${c} 1,${c} Q${m},${c} ${m},${c + 6} V${h - 7} Q${m},${h - 1} ${r},${h - 1}`;
}

export function chart(flow: Flow): Chart {
	const shapes: Shape[] = [];
	const arrows: Arrow[] = [];
	let on: On = 'start';
	const arrow = (points: Arrow['points'], head = true, label?: string, x = 0, y = 0) =>
		arrows.push({ points, head, label: label === undefined ? undefined : { text: label, x, y }, on });
	const end = (x: number, cy: number, text: string, outcome: Outcome) => shapes.push({ kind: 'end', x, y: cy - TERM_H / 2, w: TERM, h: TERM_H, text, outcome, on });
	/** A step's actions left to right from x, centred on cy, joined by arrows; returns the right edge of the last. */
	const chain = (step: Step, x: number, cy: number): number => {
		step.actions.forEach((term, i) => {
			if (i) {
				arrow([[x - GAP_X, cy], [x, cy]]);
			}
			shapes.push({ kind: 'action', x, y: cy - BOX_H / 2, w: BOX, h: BOX_H, term, on });
			x += BOX + GAP_X;
		});
		return x - GAP_X;
	};

	let y = PAD;
	shapes.push({ kind: 'start', x: SPINE - TERM / 2, y, w: TERM, h: TERM_H, text: `Incoming ${flow.kind === 'policy' ? 'route' : 'packet'}` });
	y += TERM_H + GAP_Y;
	arrow([[SPINE, PAD + TERM_H], [SPINE, y]]);

	let final = false; // an entry that matches everything and ends: nothing after it is reached
	for (const [index, step] of flow.steps.entries()) {
		const entry = (top: number, h: number) => shapes.push({ kind: 'entry', x: PAD, y: top, w: GUTTER, h, step });

		// No conditions: no question, every route or packet that gets here takes this entry.
		if (!step.conditions.length) {
			const acted = step.actions.length > 0;
			if (!acted && !ENDS.has(step.outcome)) {
				continue; // does nothing
			}
			const h = acted ? BOX_H : TERM_H;
			const cy = y + h / 2;
			entry(y, h);
			on = { step: index, matched: true };
			if (ENDS.has(step.outcome)) {
				const at = acted ? chain(step, SPINE - BOX / 2, cy) + GAP_X : SPINE - TERM / 2;
				if (acted) {
					arrow([[at - GAP_X, cy], [at, cy]]);
				}
				end(at, cy, step.verb!, step.outcome);
				y += h;
				final = true;
				break;
			}
			chain(step, SPINE - BOX / 2, cy);
			arrow([[SPINE, y + h], [SPINE, y + h + GAP_Y]], true, step.verb ?? 'no action', SPINE + 6, y + h + 16);
			y += h + GAP_Y;
			continue;
		}

		const h = Math.max(96, 2 * step.conditions.length * LINE + 44);
		const top = y;
		const cy = top + h / 2;
		const nextTop = top + h + GAP_Y;
		entry(top, h);
		shapes.push({ kind: 'question', x: LEFT, y: top, w: DIAMOND, h, step, index });

		// Yes: the actions in order, then where it ends, or on to the next question.
		on = { step: index, matched: true };
		const yes = (to: number, head: boolean) => arrow([[LEFT + DIAMOND, cy], [to, cy]], head, 'Yes', LEFT + DIAMOND + 6, cy - 6);
		const last = chain(step, CHAIN, cy);
		const acted = step.actions.length > 0;
		if (ENDS.has(step.outcome)) {
			yes(CHAIN, true);
			const at = acted ? last + GAP_X : CHAIN;
			if (acted) {
				arrow([[last, cy], [at, cy]]);
			}
			end(at, cy, step.verb!, step.outcome);
		} else {
			// next-entry, or no action: the actions apply, then the next question asks.
			const back = nextTop - 12;
			const label = step.verb ?? 'no action';
			const from = acted ? last - BOX / 2 : CHAIN;
			yes(CHAIN, acted);
			arrow([[from, acted ? cy + BOX_H / 2 : cy], [from, back], [SPINE, back], [SPINE, nextTop]], true, label, from + 6, back - 6);
		}

		// No: down to the next question, or to the default action.
		on = { step: index, matched: false };
		arrow([[SPINE, top + h], [SPINE, nextTop]], true, 'No', SPINE + 6, top + h + 16);
		y = nextTop;
	}

	// No entry matched: the default action's own actions, then its end. Not reached when an entry without conditions ended the flow.
	const fb = flow.fallback;
	on = 'fallback';
	if (final) {
		// nothing to draw
	} else if (fb.verb === undefined) {
		end(SPINE - TERM / 2, y + TERM_H / 2, 'no default', 'none');
	} else if (fb.actions.length) {
		const cy = y + BOX_H / 2;
		const last = chain(fb, SPINE - BOX / 2, cy);
		arrow([[last, cy], [last + GAP_X, cy]]);
		end(last + GAP_X, cy, fb.verb, fb.outcome);
	} else {
		end(SPINE - TERM / 2, y + TERM_H / 2, fb.verb, fb.outcome);
	}

	// The widest row sets the width: a question, its actions and its end.
	const most = Math.max(0, ...[...flow.steps, fb].map((s) => s.actions.length));
	return { shapes, arrows, width: CHAIN + most * (BOX + GAP_X) + TERM + PAD, height: y + Math.max(TERM_H, BOX_H) + 2 * LINE + PAD };
}

// The exports: light colours on white, as on paper.
const INK = { fg: '#1f1f1f', muted: '#6e6e6e', wire: '#9a9a9a', rule: '#c8c8c8', raise: '#f8f8f8', accept: '#388a34', reject: '#cd3131', other: '#b07d00' };
const FONT = 'Segoe UI, Helvetica, Arial, sans-serif';
const SIZE = 12;

const esc = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
/** Text cut with … to about width: SVG cannot do that itself. */
function fit(text: string, width: number): string {
	const most = Math.floor(width / (SIZE * 0.46)); // an average character of a sans-serif font
	return text.length > most ? `${text.slice(0, most - 1)}…` : text;
}
/** Text in lines of about width at the spaces, at most 3: the last is cut with …. */
function wrap(text: string, width: number): string[] {
	const lines: string[] = [];
	for (const word of text.split(' ')) {
		const last = lines.at(-1);
		if (last !== undefined && fit(`${last} ${word}`, width) === `${last} ${word}`) {
			lines[lines.length - 1] = `${last} ${word}`;
		} else {
			lines.push(word);
		}
	}
	return [...lines.slice(0, 2), ...(lines.length > 2 ? [fit(lines.slice(2).join(' '), width)] : [])].map((line) => fit(line, width));
}
const endInk = (outcome: Outcome) => (outcome === 'accept' || outcome === 'reject' || outcome === 'other' ? INK[outcome] : INK.muted);
const endText = (shape: { text: string; outcome: Outcome }) => (shape.outcome === 'none' ? shape.text : shape.text.toUpperCase());

/** The flowchart as an SVG file. */
export function toSvg(flow: Flow): string {
	const { shapes, arrows, width, height } = chart(flow);
	const text = (x: number, y: number, body: string, attrs = '') => `<text x="${x}" y="${y}"${attrs}>${esc(body)}</text>`;
	const out: string[] = [];
	for (const { points, head, label } of arrows) {
		out.push(`<path d="${pathOf(points)}" class="wire"${head ? ' marker-end="url(#head)"' : ''}/>`);
		if (label) {
			out.push(text(label.x, label.y, label.text, ` fill="${INK.muted}"`));
		}
	}
	for (const s of shapes) {
		const cx = s.x + s.w / 2;
		const cy = s.y + s.h / 2;
		switch (s.kind) {
			case 'start':
			case 'end': {
				const ink = s.kind === 'start' ? INK.muted : endInk(s.outcome);
				const dash = s.kind === 'end' && s.outcome === 'none' ? ' stroke-dasharray="4 3"' : '';
				out.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="${s.h / 2}" fill="#fff" stroke="${s.kind === 'start' ? INK.rule : ink}"${dash}/>`,
					text(cx, cy, fit(s.kind === 'start' ? s.text : endText(s), s.w - 20), ` text-anchor="middle" dominant-baseline="central" fill="${ink}"`));
				break;
			}
			case 'action':
				out.push(`<rect x="${s.x}" y="${s.y}" width="${s.w}" height="${s.h}" rx="4" fill="${INK.raise}" stroke="${INK.rule}"/>`,
					text(cx, cy, fit(s.term.text, s.w - 20), ' text-anchor="middle" dominant-baseline="central"'));
				break;
			case 'question': {
				out.push(`<polygon points="${cx},${s.y + 1} ${s.x + s.w - 1},${cy} ${cx},${s.y + s.h - 1} ${s.x + 1},${cy}" fill="${INK.raise}" stroke="${INK.rule}"/>`);
				const first = cy - ((s.step.conditions.length - 1) * LINE) / 2;
				s.step.conditions.forEach((c, j) => out.push(text(cx, first + j * LINE, fit(c.text, TEXT), ' text-anchor="middle" dominant-baseline="central"')));
				break;
			}
			case 'entry': {
				// The name, then the description in lines under it, as in the viewer.
				const lines = [fit(s.step.name, s.w - 8), ...(s.step.description ? wrap(s.step.description, s.w - 8) : [])];
				const first = cy - ((lines.length - 1) * LINE) / 2;
				lines.forEach((line, j) => out.push(text(s.x + s.w - 8, first + j * LINE, line, ` text-anchor="end" dominant-baseline="central"${j ? ` fill="${INK.muted}"` : ''}`)));
				out.push(`<path d="${brace(s.h)}" class="wire" transform="translate(${s.x + s.w},${s.y})"/>`);
				break;
			}
		}
	}
	return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" font-family="${FONT}" font-size="${SIZE}" fill="${INK.fg}">
<title>${esc(flow.title)}</title>
<style>.wire { fill: none; stroke: ${INK.wire}; stroke-width: 1.2; stroke-linecap: round; stroke-linejoin: round; }</style>
<defs><marker id="head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M1,1 L7,4 L1,7" class="wire"/></marker></defs>
<rect width="100%" height="100%" fill="#fff"/>
${out.join('\n')}
</svg>
`;
}

/** The flowchart as a draw.io file: one page, the shapes and arrows as cells that can be moved and edited. */
export function toDrawio(flow: Flow): string {
	const { shapes, arrows, width, height } = chart(flow);
	const cells: string[] = [];
	let id = 2; // 0 and 1 are draw.io's root and layer
	const cell = (value: string, style: string, x: number, y: number, w: number, h: number) =>
		cells.push(`<mxCell id="${id++}" value="${esc(value).replaceAll('\n', '&#10;')}" style="${style}" vertex="1" parent="1"><mxGeometry x="${x}" y="${y}" width="${w}" height="${h}" as="geometry"/></mxCell>`);
	const label = (value: string, x: number, y: number, w: number, align: string, color: string) =>
		cell(value, `text;html=0;align=${align};verticalAlign=middle;whiteSpace=nowrap;overflow=hidden;fontSize=${SIZE};fontColor=${color};`, x, y - LINE / 2, w, LINE);
	const box = `whiteSpace=wrap;html=0;fontSize=${SIZE};fillColor=${INK.raise};strokeColor=${INK.rule};fontColor=${INK.fg};`;
	for (const s of shapes) {
		switch (s.kind) {
			case 'start':
			case 'end': {
				const ink = s.kind === 'start' ? INK.muted : endInk(s.outcome);
				const dash = s.kind === 'end' && s.outcome === 'none' ? 'dashed=1;' : '';
				cell(s.kind === 'start' ? s.text : endText(s), `rounded=1;arcSize=50;whiteSpace=wrap;html=0;fontSize=${SIZE};fillColor=#ffffff;strokeColor=${s.kind === 'start' ? INK.rule : ink};fontColor=${ink};${dash}`, s.x, s.y, s.w, s.h);
				break;
			}
			case 'action':
				cell(s.term.text, `rounded=1;arcSize=8;absoluteArcSize=0;${box}`, s.x, s.y, s.w, s.h);
				break;
			case 'question':
				// The conditions inside the diamond's middle, one a line: draw.io wraps them to its width.
				cell(s.step.conditions.map((c) => c.text).join('\n'), `rhombus;spacingLeft=${(s.w - TEXT) / 2};spacingRight=${(s.w - TEXT) / 2};${box}`, s.x, s.y, s.w, s.h);
				break;
			case 'entry': {
				// The name, then the description wrapped under it: HTML, for its colour.
				const description = s.step.description ? `<br><font color="${INK.muted}">${esc(s.step.description)}</font>` : '';
				cell(esc(s.step.name) + description, `text;html=1;align=right;verticalAlign=middle;whiteSpace=wrap;overflow=hidden;spacingRight=8;fontSize=${SIZE};fontColor=${INK.fg};`, s.x, s.y, s.w, s.h);
				cell('', `shape=curlyBracket;rounded=1;labelPosition=left;verticalLabelPosition=middle;size=0.5;strokeColor=${INK.wire};fillColor=none;`, s.x + s.w, s.y, BRACE, s.h);
				break;
			}
		}
	}
	for (const { points, head, label: text } of arrows) {
		const [from, ...rest] = points;
		const to = rest.pop()!;
		const via = rest.map(([x, y]) => `<mxPoint x="${x}" y="${y}"/>`).join('');
		cells.push(`<mxCell id="${id++}" style="edgeStyle=none;html=0;rounded=0;endArrow=${head ? 'open' : 'none'};endFill=0;endSize=6;strokeColor=${INK.wire};" edge="1" parent="1"><mxGeometry relative="1" as="geometry">`
			+ `<mxPoint x="${from[0]}" y="${from[1]}" as="sourcePoint"/><mxPoint x="${to[0]}" y="${to[1]}" as="targetPoint"/>${via && `<Array as="points">${via}</Array>`}</mxGeometry></mxCell>`);
		if (text) {
			label(text.text, text.x, text.y - 4, 100, 'left', INK.muted);
		}
	}
	return `<mxfile host="vscode-sr"><diagram name="${esc(flow.title)}"><mxGraphModel dx="${width}" dy="${height}" grid="0" page="1" pageWidth="${width}" pageHeight="${height}"><root><mxCell id="0"/><mxCell id="1" parent="0"/>
${cells.join('\n')}
</root></mxGraphModel></diagram></mxfile>
`;
}
