// Draws a lens: three columns of grouped, expandable rows, with links between the rows of
// neighbouring columns. Everything has a fixed height, so positions are computed rather than
// measured: that is what lets links follow rows as groups open and close, and long lists stay cheap.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from './icons';
import type { Group, Item, Lens } from './lens';

const ROW = 28;
const GROUP_HEAD = 34;
const GROUP_FOOT = 5;
const GROUP_GAP = 10;
const HEADS = 34; // column titles
const INDENT = 15;
const PAD = 16;

interface Row {
	id: string;
	column: number;
	depth: number;
	y: number;
	height: number;
	group?: Group; // a group heading
	item?: Item;
	open: boolean;
	count: number; // rows inside
}

interface Placed {
	rows: Row[];
	byId: Map<string, Row>;
	boxes: Array<{ id: string; column: number; y: number; height: number }>;
	anchor: Map<string, string>; // every item → the visible row that stands for it
	height: number;
}

interface Index {
	parent: Map<string, string>; // item → the item it is inside
	items: Map<string, Item>;
	size: number;
	from: Map<string, string[]>; // item → items it links to
	to: Map<string, string[]>;
}

const add = (map: Map<string, string[]>, key: string, value: string) => map.set(key, [...(map.get(key) ?? []), value]);

function indexLens(lens: Lens): Index {
	const index: Index = { parent: new Map(), items: new Map(), size: 0, from: new Map(), to: new Map() };
	const visit = (item: Item, parent?: Item) => {
		index.items.set(item.id, item);
		index.size++;
		if (parent) {
			index.parent.set(item.id, parent.id);
		}
		item.children?.forEach((c) => visit(c, item));
	};
	lens.columns.forEach((c) => c.groups.forEach((g) => g.items.forEach((i) => visit(i))));
	for (const l of lens.links) {
		add(index.from, l.from, l.to);
		add(index.to, l.to, l.from);
	}
	return index;
}

/** The items a search keeps: those that match, and what they are inside. */
function search(index: Index, query: string): Set<string> | undefined {
	const q = query.trim().toLowerCase();
	if (!q) {
		return undefined;
	}
	const keep = new Set<string>();
	for (const item of index.items.values()) {
		if (`${item.title} ${item.meta ?? ''}`.toLowerCase().includes(q)) {
			for (let id: string | undefined = item.id; id; id = index.parent.get(id)) {
				keep.add(id);
			}
		}
	}
	return keep;
}

/**
 * What lights up with an item: to the right everything it and its parts lead to, to the left
 * everything that leads to it or to what it is part of. A port lights its SAPs, a prefix list
 * the policy entries matching on it and, through the policy, the BGP groups applying that.
 */
function trace(index: Index, start: string): Set<string> {
	const lit = new Set<string>([start]);
	const inside = (id: string): string[] => [id, ...(index.items.get(id)?.children ?? []).flatMap((c) => inside(c.id))];
	const around = (id: string): string[] => {
		const out = [];
		for (let p = index.parent.get(id); p; p = index.parent.get(p)) {
			out.push(p);
		}
		return out;
	};
	const right = (id: string) => {
		for (const part of inside(id)) {
			for (const next of index.from.get(part) ?? []) {
				lit.add(part);
				if (!lit.has(next)) {
					lit.add(next);
					right(next);
				}
			}
		}
	};
	const left = (id: string, first: boolean) => {
		for (const part of [...(first ? inside(id) : [id]), ...around(id)]) {
			for (const previous of index.to.get(part) ?? []) {
				lit.add(part);
				if (!lit.has(previous)) {
					lit.add(previous);
					left(previous, false);
				}
			}
		}
	};
	right(start);
	left(start, true);
	return lit;
}

const Chevron = ({ open }: { open: boolean }) => (
	<svg className={`chevron ${open ? 'open' : ''}`} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>
);

const STATES = { off: 'off', undefined: 'not configured', unused: 'unused' };

const RowView = memo(function RowView({ row, x, width, marks, onPick, onToggle, onHover }: {
	row: Row; x: number; width: number; marks: string;
	onPick(row: Row): void; onToggle(row: Row): void; onHover(id?: string): void;
}) {
	const { item, group } = row;
	const style = { transform: `translate(${x}px, ${row.y}px)`, width, height: row.height };
	if (group) {
		return (
			<div className={`row head ${marks}`} style={style} onClick={() => onToggle(row)} onMouseEnter={() => onHover(row.id)} onMouseLeave={() => onHover()}>
				<Chevron open={row.open} />
				{group.icon && <Icon name={group.icon} />}
				<span className="title">{group.title}</span>
				<span className="count">{group.items.length}</span>
				{group.meta && <span className="meta">{group.meta}</span>}
			</div>
		);
	}
	return (
		<div
			className={`row ${item!.state ?? ''} ${marks}`}
			style={{ ...style, paddingLeft: 10 + row.depth * INDENT }}
			onClick={() => onPick(row)}
			onDoubleClick={() => row.count > 0 && onToggle(row)}
			onMouseEnter={() => onHover(row.id)}
			onMouseLeave={() => onHover()}
		>
			{row.count > 0
				? <button className="twist" onClick={(e) => { e.stopPropagation(); onToggle(row); }} aria-label={row.open ? 'Collapse' : 'Expand'}><Chevron open={row.open} /></button>
				: <span className="twist" />}
			<span className="title" title={item!.title}>{item!.title}</span>
			{item!.meta && <span className="meta" title={item!.meta}>{item!.meta}</span>}
			{item!.state && <span className={`flag ${item!.state}`}>{STATES[item!.state]}</span>}
		</div>
	);
});

export interface BoardProps {
	lens: Lens;
	open: Map<string, boolean>; // what the reader opened or closed, by row id
	selected?: string;
	reveal: number; // bumps when the selection came from elsewhere and must be scrolled to
	query: string;
	onOpen(changes: Array<[string, boolean]>): void;
	onPick(item: Item): void;
}

export function Board({ lens, open, selected, reveal, query, onOpen, onPick }: BoardProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const [view, setView] = useState({ width: 900, height: 700, top: 0 });
	const [hovered, setHovered] = useState<string>();
	const index = useMemo(() => indexLens(lens), [lens]);
	const keep = useMemo(() => search(index, query), [index, query]);

	useLayoutEffect(() => {
		const el = scroller.current!;
		const measure = () => setView((v) => (v.width === el.clientWidth && v.height === el.clientHeight && v.top === el.scrollTop
			? v : { width: el.clientWidth, height: el.clientHeight, top: el.scrollTop }));
		measure();
		const observer = new ResizeObserver(measure);
		observer.observe(el);
		let frame = 0;
		const onScroll = () => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(measure);
		};
		el.addEventListener('scroll', onScroll, { passive: true });
		return () => {
			observer.disconnect();
			el.removeEventListener('scroll', onScroll);
		};
	}, []);

	// Columns share the width; whatever is left over widens the gutters the links run in.
	const columns = lens.columns.length;
	const pad = view.width < 640 ? 10 : PAD;
	const columnWidth = Math.max(176, Math.min(340, Math.floor((view.width - 2 * pad - (columns - 1) * 60) / columns)));
	const gutter = Math.max(40, Math.min(150, (view.width - 2 * pad - columns * columnWidth) / (columns - 1)));
	const xOf = (column: number) => pad + column * (columnWidth + gutter);
	const width = 2 * pad + columns * columnWidth + (columns - 1) * gutter;

	const placed = useMemo<Placed>(() => {
		// A small config opens fully. A big one starts as an overview: long groups closed, rows not unfolded.
		const unfold = index.size <= 70;
		const p: Placed = { rows: [], byId: new Map(), boxes: [], anchor: new Map(), height: 0 };
		const hide = (item: Item, row: string) => {
			p.anchor.set(item.id, row);
			item.children?.forEach((c) => hide(c, row));
		};
		lens.columns.forEach((column, c) => {
			// Groups open from the top while they fit a screenful; the long tail starts closed.
			let budget = 30;
			const fits = new Set<string>();
			for (const g of column.groups) {
				if (g.items.length <= budget) {
					fits.add(g.id);
					budget -= g.items.length;
				}
			}
			let y = HEADS;
			const place = (item: Item, depth: number, shown: boolean) => {
				if (keep && !shown && !keep.has(item.id)) {
					return;
				}
				// A search opens what holds a match; a row that matches itself keeps its own setting.
				const holdsMatch = keep !== undefined && (item.children ?? []).some((k) => keep.has(k.id));
				const isOpen = (item.children?.length ?? 0) > 0 && (holdsMatch || (open.get(item.id) ?? unfold));
				const row: Row = { id: item.id, column: c, depth, y, height: ROW, item, open: isOpen, count: item.children?.length ?? 0 };
				p.rows.push(row);
				p.byId.set(row.id, row);
				p.anchor.set(item.id, row.id);
				y += ROW;
				for (const child of item.children ?? []) {
					if (isOpen) {
						place(child, depth + 1, shown || (keep !== undefined && !holdsMatch));
					} else {
						hide(child, row.id);
					}
				}
			};
			for (const group of column.groups) {
				const items = keep ? group.items.filter((i) => keep.has(i.id)) : group.items;
				if (!items.length) {
					continue;
				}
				const isOpen = keep !== undefined || (open.get(group.id) ?? fits.has(group.id));
				const head: Row = { id: group.id, column: c, depth: 0, y, height: GROUP_HEAD, group, open: isOpen, count: items.length };
				p.rows.push(head);
				p.byId.set(head.id, head);
				const top = y;
				y += GROUP_HEAD;
				for (const item of items) {
					if (isOpen) {
						place(item, 0, false);
					} else {
						hide(item, head.id);
					}
				}
				y += isOpen ? GROUP_FOOT : 0;
				p.boxes.push({ id: group.id, column: c, y: top, height: y - top });
				y += GROUP_GAP;
			}
			p.height = Math.max(p.height, y);
		});
		return p;
	}, [lens, index, open, keep]);

	// Links join the rows standing for their two ends, once for however many references run between them.
	const links = useMemo(() => {
		const out = new Map<string, { id: string; from: Row; to: Row; ends: Array<[string, string]> }>();
		for (const l of lens.links) {
			const from = placed.byId.get(placed.anchor.get(l.from) ?? '');
			const to = placed.byId.get(placed.anchor.get(l.to) ?? '');
			if (!from || !to || to.column !== from.column + 1) {
				continue;
			}
			const id = `${from.id}>${to.id}`;
			const link = out.get(id) ?? { id, from, to, ends: [] };
			link.ends.push([l.from, l.to]);
			out.set(id, link);
		}
		return [...out.values()];
	}, [lens, placed]);

	// The selection is traced through the board and the rest steps back. Hovering only points out
	// a row's own connections, so moving the mouse never makes the board flicker.
	const lit = useMemo(() => (selected && index.items.has(selected) ? trace(index, selected) : undefined), [index, selected]);
	const hot = useMemo(() => (hovered && index.items.has(hovered) ? trace(index, hovered) : undefined), [index, hovered]);
	// A closed group or row stands for what is in it.
	const rowsOf = useCallback((ids: Set<string> | undefined) => {
		const rows = new Set<string>();
		for (const id of ids ?? []) {
			const row = placed.anchor.get(id);
			if (row) {
				rows.add(row);
			}
		}
		return rows;
	}, [placed]);
	const litRows = useMemo(() => rowsOf(lit), [rowsOf, lit]);
	const hotRows = useMemo(() => rowsOf(hot), [rowsOf, hot]);

	// Bring a selection made elsewhere (the editor cursor, the inspector) into view, opening what hides it.
	const revealed = useRef(0);
	useEffect(() => {
		if (!selected || reveal === revealed.current) {
			return;
		}
		const row = placed.byId.get(selected);
		if (!row) {
			const changes: Array<[string, boolean]> = [];
			for (let id = index.parent.get(selected); id; id = index.parent.get(id)) {
				changes.push([id, true]);
			}
			const group = lens.columns.flatMap((c) => c.groups).find((g) => g.items.some((i) => i.id === (changes.at(-1)?.[0] ?? selected)));
			if (group) {
				changes.push([group.id, true]);
			}
			if (changes.length && index.items.has(selected)) {
				onOpen(changes);
			} else {
				revealed.current = reveal;
			}
			return;
		}
		revealed.current = reveal;
		const el = scroller.current!;
		if (row.y < el.scrollTop + HEADS || row.y + ROW > el.scrollTop + el.clientHeight) {
			el.scrollTo({ top: Math.max(0, row.y - el.clientHeight / 3), behavior: 'smooth' });
		}
	}, [selected, reveal, placed, index, lens, onOpen]);

	const pick = useCallback((row: Row) => onPick(row.item!), [onPick]);
	const toggle = useCallback((row: Row) => onOpen([[row.id, !row.open]]), [onOpen]);

	/** Arrow keys walk the selected row's column; right and left open and close it. */
	const onKey = (e: React.KeyboardEvent) => {
		const row = placed.byId.get(selected ?? '');
		if (!row || !['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].includes(e.key)) {
			return;
		}
		e.preventDefault();
		if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
			if (row.count > 0 && row.open !== (e.key === 'ArrowRight')) {
				toggle(row);
			}
			return;
		}
		const column = placed.rows.filter((r) => r.column === row.column && r.item);
		const next = column[column.indexOf(row) + (e.key === 'ArrowDown' ? 1 : -1)];
		if (next) {
			onPick(next.item!);
			const el = scroller.current!;
			if (next.y < el.scrollTop + HEADS || next.y + ROW > el.scrollTop + el.clientHeight) {
				el.scrollTo({ top: Math.max(0, next.y - el.clientHeight / 2) });
			}
		}
	};

	// Only what is near the viewport is in the DOM.
	const near = (y: number, height: number) => y + height > view.top - 300 && y < view.top + view.height + 300;

	return (
		<div className="board" ref={scroller} tabIndex={0} onKeyDown={onKey}>
			<div className={`sheet-of-rows ${lit ? 'tracing' : ''} ${columnWidth < 210 ? 'tight' : ''}`} style={{ width, height: placed.height + 40 }}>
				<div className="heads" style={{ width }}>
					{lens.columns.map((column, c) => (
						<div key={c} className="column-head" style={{ left: xOf(c), width: columnWidth }}>
							{column.title}
							<span className="count">{column.groups.reduce((n, g) => n + g.items.length, 0)}</span>
						</div>
					))}
				</div>
				{placed.boxes.filter((b) => near(b.y, b.height)).map((b) => (
					<div key={b.id} className="group-box" style={{ transform: `translate(${xOf(b.column)}px, ${b.y}px)`, width: columnWidth, height: b.height }} />
				))}
				<svg className="links" width={width} height={placed.height + 40} aria-hidden="true">
					{links.filter((l) => near(Math.min(l.from.y, l.to.y), Math.abs(l.from.y - l.to.y) + ROW)).map((l) => {
						const x1 = xOf(l.from.column) + columnWidth;
						const x2 = xOf(l.to.column);
						const y1 = l.from.y + l.from.height / 2;
						const y2 = l.to.y + l.to.height / 2;
						const bend = (x2 - x1) / 2;
						const within = (set?: Set<string>) => set !== undefined && l.ends.some(([a, b]) => set.has(a) && set.has(b));
						return (
							<g key={l.id} className={`link ${within(lit) ? 'lit' : ''} ${within(hot) ? 'hot' : ''}`}>
								<path d={`M${x1},${y1} C${x1 + bend},${y1} ${x2 - bend},${y2} ${x2},${y2}`} />
								<circle cx={x1} cy={y1} r="2.25" />
								<circle cx={x2} cy={y2} r="2.25" />
							</g>
						);
					})}
				</svg>
				{placed.rows.filter((r) => near(r.y, r.height)).map((row) => (
					<RowView
						key={row.id}
						row={row}
						x={xOf(row.column)}
						width={columnWidth}
						marks={`${row.id === selected ? 'selected' : ''} ${litRows.has(row.id) ? 'lit' : ''} ${hotRows.has(row.id) ? 'hot' : ''}`}
						onPick={pick}
						onToggle={toggle}
						onHover={setHovered}
					/>
				))}
				{lens.columns.map((column, c) => column.groups.length === 0 && (
					<div key={c} className="nothing" style={{ left: xOf(c), width: columnWidth, top: HEADS + 6 }}>Nothing in this config</div>
				))}
			</div>
		</div>
	);
}
