import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Block, HostMessage, Notice, WebviewMessage } from '../src/canvas/protocol';
import { Board } from './Board';
import { Inspector, Sections, type Go } from './Inspector';
import { routingLens, usageLens, type Item, type Lens } from './lens';
import { blockAt, buildDoc, dig, keyOf, leaf, within, type Doc } from './model';
import { interfaceFacts, topologyLens } from './topology';

declare function acquireVsCodeApi(): { postMessage(message: WebviewMessage): void };
const vscode = acquireVsCodeApi();

interface Scene {
	file: string;
	doc: Doc;
	lenses: Lens[];
	name: string; // the device's own name
	about: string; // `SR OS 26.10.R1`
}

interface Selection {
	lens: string;
	item?: string;
	block?: Block;
}

const NOTICES: Record<Notice, [string, string]> = {
	loading: ['Reading the config…', ''],
	'no-server': ['The language server is not running', 'SR Canvas draws what the srpls language server parses. Check the srpls output channel, or run "SR Syntax: Restart Language Server".'],
	'old-server': ['srpls needs an update', 'This version of the srpls language server cannot build the canvas yet. Update srpls, then reload the window.'],
	'no-model': ['Waiting for the YANG model', 'A flat config can only be read with its YANG model. The canvas appears as soon as the model for this version is loaded.'],
	empty: ['Nothing to show yet', 'This file has no config blocks so far. Start typing and the canvas follows.'],
};

// What each tab is made of: the top-level sections it draws, and what its three columns are called.
const USAGE: Record<'sros' | 'srlinux', Array<[string, string, string[], [string, string, string]]>> = {
	sros: [
		['policies', 'Policies', ['policy-options'], ['Applied at', 'Policies', 'Lists & communities']],
		['filters', 'Filters', ['filter'], ['Applied at', 'Filters', 'Match lists']],
		['qos', 'QoS', ['qos'], ['Applied at', 'QoS policies', 'Built from']],
	],
	srlinux: [
		['policies', 'Policies', ['routing-policy'], ['Applied at', 'Policies', 'Sets']],
		['filters', 'ACLs', ['acl'], ['Applied at', 'Filters', 'Built from']],
		['qos', 'QoS', ['qos'], ['Applied at', 'QoS policies', 'Built from']],
	],
};
const DRAWN: Record<'sros' | 'srlinux', string[]> = {
	sros: ['port', 'lag', 'router', 'service'],
	srlinux: ['interface', 'network-instance', 'tunnel-interface'],
};

function buildScene(message: Extract<HostMessage, { type: 'config' }>): Scene {
	const doc = buildDoc(message.blocks, message.nos);
	const usage = USAGE[message.nos];
	const lenses = [
		topologyLens(doc),
		routingLens(doc, interfaceFacts(doc)),
		...usage.map(([id, title, sections, titles]) => usageLens(doc, id, title, sections, titles)),
	].filter((l): l is Lens => l !== undefined && l.columns.some((c) => c.groups.length > 0));

	// Whatever no tab draws is still there to read, in full.
	const drawn = new Set([...DRAWN[message.nos], ...usage.flatMap(([, , sections]) => sections)]);
	const rest = doc.roots.filter((b) => !drawn.has(b.kw));
	if (rest.length) {
		lenses.push({ id: 'system', title: 'System', count: rest.length, glance: [['System', rest.map((b) => b.kw).join(' · ')]], columns: [], links: [], sheet: rest, itemOf: new Map() });
	}

	const system = doc.roots.find((b) => b.kw === 'system');
	return {
		file: message.file, doc, lenses,
		name: leaf(system, 'name') ?? leaf(dig(system, 'name'), 'host-name') ?? message.file,
		about: [message.nos === 'sros' ? 'SR OS' : 'SR Linux', message.blocks.format === 'classic' ? 'classic CLI' : message.version, message.platform].filter(Boolean).join(' · '),
	};
}

function findItem(lens: Lens, id: string): Item | undefined {
	const search = (items: Item[]): Item | undefined => {
		for (const item of items) {
			const hit = item.id === id ? item : search(item.children ?? []);
			if (hit) {
				return hit;
			}
		}
		return undefined;
	};
	return search(lens.columns.flatMap((c) => c.groups.flatMap((g) => g.items)));
}

export function App() {
	const [scene, setScene] = useState<Scene>();
	const [notice, setNotice] = useState<{ notice: Notice; file: string; detail?: string }>({ notice: 'loading', file: '' });
	const [tab, setTab] = useState('topology');
	const [selection, setSelection] = useState<Selection>();
	const [reveal, setReveal] = useState(0);
	const [query, setQuery] = useState('');
	const [opens, setOpens] = useState<Record<string, Map<string, boolean>>>({});
	const [details, setDetails] = useState(true);
	const searchBox = useRef<HTMLInputElement>(null);
	const followed = useRef<Block>(undefined); // the block the editor cursor was last in
	const live = useRef({ scene, tab, selection });
	live.current = { scene, tab, selection };

	const show = useCallback((block: Block) => {
		// A flat file spreads a block over lines that need not be contiguous.
		const flat = live.current.scene?.doc.config.format === 'flat';
		vscode.postMessage({ type: 'reveal', line: block.line, endLine: flat ? block.line : block.endLine });
	}, []);

	/** Selects a block wherever it is drawn: on the current tab if it is there, else on the tab that has it. */
	const select = useCallback((block: Block, editor: boolean) => {
		const s = live.current.scene;
		if (!s) {
			return;
		}
		const lenses = s.lenses.toSorted((a, b) => Number(b.id === live.current.tab) - Number(a.id === live.current.tab));
		const found = (lens: Lens, item?: string) => {
			setTab(lens.id);
			// A line inside a row's block (the `match` of a filter entry) selects the row: details are per row.
			setSelection({ lens: lens.id, item, block: (item && findItem(lens, item)?.block) || block });
			setReveal((n) => n + 1);
			setDetails(true);
			if (editor) {
				show(block);
			}
		};
		// The tab that draws the block itself wins over one that only draws something around it.
		for (const exact of [true, false]) {
			for (const lens of lenses) {
				if (lens.sheet) {
					if (!exact && lens.sheet.some((section) => within(s.doc, block, section))) {
						return found(lens);
					}
					continue;
				}
				for (let n: Block | undefined = block; n; n = exact ? undefined : s.doc.parent.get(n.id)) {
					const item = lens.itemOf.get(n.id);
					if (item) {
						return found(lens, item);
					}
				}
			}
		}
		setSelection({ lens: live.current.tab, block });
		if (editor) {
			show(block);
		}
	}, [show]);

	const go = useMemo<Go>(() => ({ to: (block) => select(block, true), show }), [select, show]);

	useEffect(() => {
		const onMessage = (event: MessageEvent<HostMessage>) => {
			const message = event.data;
			if (message.type === 'cursor') {
				const s = live.current.scene;
				const block = s && blockAt(s.doc, message.line);
				if (block && block !== followed.current) {
					followed.current = block;
					select(block, false);
				}
				return;
			}
			if (message.type === 'notice') {
				setNotice(message);
				setScene(undefined);
				return;
			}
			if (!message.blocks.nodes.length) {
				setNotice({ notice: message.blocks.format === 'flat' && !message.blocks.model ? 'no-model' : 'empty', file: message.file });
				setScene(undefined);
				return;
			}
			const next = buildScene(message);
			const previous = live.current.scene;
			const kept = live.current.selection;
			if (previous?.file !== next.file) {
				setSelection(undefined);
				setQuery('');
				setOpens({});
				setTab(next.lenses[0]?.id ?? 'topology');
			} else {
				// The same file, edited: block ids shift, their paths do not.
				const key = kept?.block && previous.doc.byId.has(kept.block.id) ? keyOf(previous.doc, kept.block) : undefined;
				const block = key ? [...next.doc.byId.values()].find((b) => keyOf(next.doc, b) === key) : undefined;
				setSelection(kept && (block || kept.item) ? { ...kept, block } : undefined);
				if (!next.lenses.some((l) => l.id === live.current.tab)) {
					setTab(next.lenses[0]?.id ?? 'topology');
				}
			}
			setScene(next);
		};
		window.addEventListener('message', onMessage);
		vscode.postMessage({ type: 'ready' });
		return () => window.removeEventListener('message', onMessage);
	}, [select]);

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				if (live.current.selection) {
					setSelection(undefined);
				} else {
					setQuery('');
				}
			} else if ((e.key === 'f' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && document.activeElement !== searchBox.current)) {
				e.preventDefault();
				searchBox.current?.focus();
				searchBox.current?.select();
			}
		};
		window.addEventListener('keydown', onKey);
		return () => window.removeEventListener('keydown', onKey);
	}, []);

	const onOpen = useCallback((changes: Array<[string, boolean]>) => {
		setOpens((all) => {
			const lens = live.current.tab;
			const next = new Map(all[lens]);
			for (const [id, open] of changes) {
				next.set(id, open);
			}
			return { ...all, [lens]: next };
		});
	}, []);

	const onPick = useCallback((item: Item) => {
		setSelection({ lens: live.current.tab, item: item.id, block: item.block });
		setDetails(true);
		if (item.block) {
			show(item.block);
		}
	}, [show]);

	/** Opens or closes every group and row of a tab. */
	const setAll = (of: Lens, open: boolean) => {
		const all = new Map<string, boolean>();
		const visit = (item: Item) => {
			if (item.children?.length) {
				all.set(item.id, open);
				item.children.forEach(visit);
			}
		};
		for (const group of of.columns.flatMap((c) => c.groups)) {
			all.set(group.id, open);
			group.items.forEach(visit);
		}
		setOpens((before) => ({ ...before, [of.id]: all }));
	};

	const none = useMemo(() => new Map<string, boolean>(), []);

	if (!scene) {
		const [title, text] = NOTICES[notice.notice];
		return (
			<div className="notice">
				<div className="notice-title">{title}</div>
				{text && <p>{text}</p>}
				{notice.detail && <p className="detail">{notice.detail}</p>}
				{notice.notice !== 'loading' && <button onClick={() => vscode.postMessage({ type: 'refresh' })}>Try again</button>}
			</div>
		);
	}

	const lens = scene.lenses.find((l) => l.id === tab) ?? scene.lenses[0];
	const picked = selection?.lens === lens.id ? selection : undefined;
	const item = picked?.item ? findItem(lens, picked.item) : undefined;

	return (
		<div className="app">
			<header className="top">
				<div className="identity">
					<h1>{scene.name}</h1>
					<span className="about">{scene.about}</span>
				</div>
				<div className="tools">
					<input
						ref={searchBox}
						className="search"
						value={query}
						placeholder="Filter this tab"
						spellCheck={false}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => e.stopPropagation()}
					/>
					{!lens.sheet && (
						<>
							<button className="toggle" onClick={() => setAll(lens, true)} title="Expand everything on this tab">
								<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 6.5L8 10l3.5-3.5M3 3h10M3 13h10" /></svg>
							</button>
							<button className="toggle" onClick={() => setAll(lens, false)} title="Collapse to an overview">
								<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 12.5L8 9l3.5 3.5M4.5 3.5L8 7l3.5-3.5" /></svg>
							</button>
						</>
					)}
					<button className={`toggle ${details ? 'on' : ''}`} onClick={() => setDetails(!details)} title={details ? 'Hide details' : 'Show details'} aria-pressed={details}>
						<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 3.5h11v9h-11zM10 3.5v9" /></svg>
					</button>
				</div>
				<nav className="tabs">
					{scene.lenses.map((l) => (
						<button key={l.id} className={l.id === lens.id ? 'current' : ''} onClick={() => setTab(l.id)}>
							{l.title}
							{l.count !== undefined && <span className="count">{l.count}</span>}
						</button>
					))}
				</nav>
			</header>
			<div className="main">
				{lens.sheet
					? <Sections doc={scene.doc} blocks={lens.sheet} go={go} />
					: <Board lens={lens} open={opens[lens.id] ?? none} selected={picked?.item} reveal={reveal} query={query} onOpen={onOpen} onPick={onPick} />}
				{details && (
					<Inspector
						doc={scene.doc}
						lenses={scene.lenses}
						name={scene.name}
						about={scene.about}
						block={selection?.block}
						item={selection?.block ? undefined : item}
						go={go}
						open={setTab}
						clear={() => setSelection(undefined)}
					/>
				)}
			</div>
		</div>
	);
}
