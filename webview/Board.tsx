// Draws a board: three columns of grouped, expandable rows, with links between the rows of
// neighbouring columns. Everything has a fixed height, so positions are computed rather than
// measured: that is what lets links follow rows as groups open and close, and long lists stay cheap.

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Chevron, Icon, Stanza } from './icons';
import type { Range } from '../src/model';
import type { Board, Group, Item } from '../src/views/board';
import type { Menu } from '../src/views/inventory';

// As VS Code's tree (and the state paths view): 22px rows, an 8px indent per level.
const ROW = 22;
const GROUP_HEAD = 26;
const GROUP_FOOT = 5;
const GROUP_GAP = 10;
const HEADS = 34; // column titles
const INDENT = 8;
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

function indexBoard(board: Board): Index {
	const index: Index = { parent: new Map(), items: new Map(), size: 0, from: new Map(), to: new Map() };
	const visit = (item: Item, parent?: Item) => {
		index.items.set(item.id, item);
		index.size++;
		if (parent) {
			index.parent.set(item.id, parent.id);
		}
		item.children?.forEach((c) => visit(c, item));
	};
	board.columns.forEach((c) => c.groups.forEach((g) => g.items.forEach((i) => visit(i))));
	for (const l of board.links) {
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
		if (`${item.title} ${item.description ?? ''} ${item.facts ?? ''}`.toLowerCase().includes(q)) {
			for (let id: string | undefined = item.id; id; id = index.parent.get(id)) {
				keep.add(id);
			}
		}
	}
	return keep;
}

/**
 * What lights up with an item: to the right everything it and its parts lead to, to the left
 * everything that leads to it or to what it is part of. A prefix list lights
 * the policy entries matching on it and, through the policy, the BGP groups applying that. A port
 * lights its SAPs, their services and what those lead to.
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
					// Reaching part of something reaches all of it: a SAP its service, and on to the service's SDPs and peers.
					const whole = [next, ...around(next)];
					whole.forEach((w) => lit.add(w));
					right(whole.at(-1)!);
				}
			}
		}
	};
	const left = (id: string, first: boolean) => {
		for (const part of [...(first ? inside(id) : [id]), ...around(id)]) {
			for (const previous of index.to.get(part) ?? []) {
				lit.add(part);
				if (!lit.has(previous)) {
					// Likewise to the left: a spoke-sdp its service, and back to the service's SAPs and ports.
					const whole = [previous, ...around(previous)];
					whole.forEach((w) => lit.add(w));
					left(whole.at(-1)!, true);
				}
			}
		}
	};
	right(start);
	left(start, true);
	return lit;
}

const STATES = { up: 'Up', down: 'Down', undefined: 'not configured', unused: 'unused' };

const RowView = memo(function RowView({ row, x, width, marks, menu, onPick, onToggle, onHover, onShow }: {
	row: Row; x: number; width: number; marks: string; menu?: string;
	onPick(row: Row): void; onToggle(row: Row): void; onHover(id?: string): void; onShow(range: Range): void;
}) {
	const { item, group } = row;
	const style = { transform: `translate(${x}px, ${row.y}px)`, width, height: row.height };
	if (group) {
		return (
			<div className={`row head ${marks}`} style={style} onClick={() => onToggle(row)} onMouseEnter={() => onHover(row.id)} onMouseLeave={() => onHover()}>
				<Chevron open={row.open} />
				{group.kind && <Icon kind={group.kind} />}
				<span className="title">{group.title}</span>
				{group.owner && <span className="sub">{group.owner}</span>}
				{group.facts && <span className="meta">{group.facts}</span>}
				<span className="count">{group.items.length}</span>
			</div>
		);
	}
	return (
		<div
			className={`row ${item!.status ?? ''} ${marks}`}
			style={{ ...style, paddingLeft: 4 + row.depth * INDENT }}
			data-vscode-context={menu}
			onClick={(e) => e.detail < 2 && onPick(row)} // the second click of a double-click opens the row instead
			onDoubleClick={() => row.count > 0 && onToggle(row)}
			onMouseEnter={() => onHover(row.id)}
			onMouseLeave={() => onHover()}
		>
			{row.count > 0
				? <button className="twist" onClick={(e) => { e.stopPropagation(); onToggle(row); }} aria-label={row.open ? 'Collapse' : 'Expand'}><Chevron open={row.open} /></button>
				: <span className="twist" />}
			<span className="title" title={item!.title}>{item!.title}</span>
			{item!.description && <span className="meta" title={item!.description}>{item!.description}</span>}
			{item!.status && <span className={`flag ${item!.status}`}>{STATES[item!.status]}</span>}
			{item!.range && <button className="jump" onClick={(e) => { e.stopPropagation(); onShow(item!.range!); }} title="Show in config"><Stanza /></button>}
		</div>
	);
});

export interface BoardProps {
	board: Board;
	open: Map<string, boolean>; // what the reader opened or closed, by row id
	selected?: string;
	reveal: number; // bumps when the selection came from elsewhere and must be scrolled to
	query: string;
	menus: Map<string, Menu>; // the SR Tree's row menus by refId, for the rows that stand for the same things
	onOpen(changes: Array<[string, boolean]>): void;
	onPick(item: Item): void;
	onShow(range: Range): void; // its lines in the editor
	onAllOpen(open: boolean): void; // whether every group and row is open, for the expand/collapse toggle
}

/** A row's context menu (data-vscode-context): the SR Tree's for the same thing, else going to its lines and copying its title. */
function menuOf(item: Item, menus: Map<string, Menu>): string {
	const line = item.range?.line;
	const own = item.ref === undefined ? undefined : menus.get(item.ref);
	const plain = { srLabel: item.title, srCopyName: item.title, ...(line === undefined ? {} : { srGo: true, srLine: line }), ...(item.description ? { srCopyDescription: item.description } : {}) };
	return JSON.stringify({ webviewSection: 'row', preventDefaultContextMenuItems: true, ...(own ?? plain), srIn: 'canvas' });
}

/** Whether a set has both ends of a link. */
const within = (l: { ends: Array<[string, string]> }, set?: Set<string>) => set !== undefined && l.ends.some(([a, b]) => set.has(a) && set.has(b));

export function BoardView({ board, open, selected, reveal, query, menus, onOpen, onPick, onShow, onAllOpen }: BoardProps) {
	const scroller = useRef<HTMLDivElement>(null);
	const [view, setView] = useState({ width: 900, height: 700, top: 0 });
	const [hovered, setHovered] = useState<string>();
	const index = useMemo(() => indexBoard(board), [board]);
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
	const columns = board.columns.length;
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
		board.columns.forEach((column, c) => {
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
	}, [board, index, open, keep]);

	// Links join the rows standing for their two ends, once for however many references run between them.
	const allOpen = placed.rows.every((r) => r.count === 0 || r.open);
	useEffect(() => onAllOpen(allOpen), [allOpen, onAllOpen]);

	const links = useMemo(() => {
		const out = new Map<string, { id: string; from: Row; to: Row; ends: Array<[string, string]>; lane: number }>();
		for (const l of board.links) {
			const from = placed.byId.get(placed.anchor.get(l.from) ?? '');
			const to = placed.byId.get(placed.anchor.get(l.to) ?? '');
			if (!from || !to || to.column !== from.column + 1) {
				continue;
			}
			const id = `${from.id}>${to.id}`;
			const link = out.get(id) ?? { id, from, to, ends: [], lane: 0.5 };
			link.ends.push([l.from, l.to]);
			out.set(id, link);
		}
		// Each gutter gives every row links arrive at its own vertical lane, so lines only join where they end.
		const all = [...out.values()];
		for (let c = 0; c < board.columns.length; c++) {
			const targets = [...new Set(all.filter((l) => l.from.column === c).map((l) => l.to))].toSorted((a, b) => a.y - b.y);
			for (const l of all.filter((x) => x.from.column === c)) {
				l.lane = (targets.indexOf(l.to) + 1) / (targets.length + 1);
			}
		}
		return all;
	}, [board, placed]);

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
	const rank = (l: { ends: Array<[string, string]> }) => Number(within(l, lit)) + 2 * Number(within(l, hot));
	const hotRows = useMemo(() => rowsOf(hot), [rowsOf, hot]);

	// Bring a selection made elsewhere (the editor cursor) into view, opening what hides it.
	const revealed = useRef(0);
	const tried = useRef(0); // opened once for: a filter may still hide the row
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
			const group = board.columns.flatMap((c) => c.groups).find((g) => g.items.some((i) => i.id === (changes.at(-1)?.[0] ?? selected)));
			if (group) {
				changes.push([group.id, true]);
			}
			if (changes.length && index.items.has(selected) && tried.current !== reveal) {
				tried.current = reveal;
				onOpen(changes);
			} else {
				revealed.current = reveal;
			}
			return;
		}
		revealed.current = reveal;
		const el = scroller.current!;
		if (row.y < el.scrollTop + HEADS || row.y + ROW > el.scrollTop + el.clientHeight) {
			el.scrollTo({ top: Math.max(0, row.y - el.clientHeight / 3) });
		}
	}, [selected, reveal, placed, index, board, onOpen]);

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
					{board.columns.map((column, c) => (
						<div key={c} className="column-head" style={{ left: xOf(c), width: columnWidth }}>
							{column.title}
						</div>
					))}
				</div>
				{placed.boxes.filter((b) => near(b.y, b.height)).map((b) => (
					<div key={b.id} className="group-box" style={{ transform: `translate(${xOf(b.column)}px, ${b.y}px)`, width: columnWidth, height: b.height }} />
				))}
				<svg className="links" width={width} height={placed.height + 40} aria-hidden="true">
					{links.filter((l) => near(Math.min(l.from.y, l.to.y), Math.abs(l.from.y - l.to.y) + ROW))
						// SVG paints in order: traced links over the rest, hovered ones over everything.
						.toSorted((a, b) => rank(a) - rank(b)).map((l) => {
						const x1 = xOf(l.from.column) + columnWidth;
						const x2 = xOf(l.to.column);
						const y1 = l.from.y + l.from.height / 2;
						const y2 = l.to.y + l.to.height / 2;
						// Elbowed: across to the link's lane, down or up, across again; small rounded corners.
						const mx = x1 + (x2 - x1) * l.lane;
						const r = Math.min(6, Math.abs(y2 - y1) / 2, mx - x1);
						const dy = Math.sign(y2 - y1);
						const d = dy === 0
							? `M${x1},${y1} H${x2}`
							: `M${x1},${y1} H${mx - r} Q${mx},${y1} ${mx},${y1 + dy * r} V${y2 - dy * r} Q${mx},${y2} ${mx + r},${y2} H${x2}`;
						return (
							<g key={l.id} className={`link ${within(l, lit) ? 'lit' : ''} ${within(l, hot) ? 'hot' : ''}`}>
								<path d={d} />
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
						menu={row.item && menuOf(row.item, menus)}
						onPick={pick}
						onToggle={toggle}
						onHover={setHovered}
						onShow={onShow}
					/>
				))}
				{board.columns.map((column, c) => column.groups.length === 0 && (
					<div key={c} className="nothing" style={{ left: xOf(c), width: columnWidth, top: HEADS + 6 }}>None</div>
				))}
			</div>
		</div>
	);
}
