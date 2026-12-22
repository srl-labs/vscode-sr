// The SR Overview: the tabs of src/views/overview for the model of the config, a board or cards each.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { HostMessage, Notice } from '../src/canvas/protocol';
import type { Model } from '../src/model';
import { atLine } from '../src/views/access';
import { menus } from '../src/views/inventory';
import type { Item } from '../src/views/board';
import { overview, type Tab } from '../src/views/overview';
import { BoardView } from './Board';
import { CardsView } from './Cards';
import { post, show } from './host';
import { NoticeView } from './NoticeView';

interface Scene {
	file: string;
	model: Model;
	tabs: Tab[];
}

interface Selection {
	tab: string;
	item: string;
}

function hasItem(tab: Tab | undefined, id: string): boolean {
	const within = (items: Item[]): boolean => items.some((item) => item.id === id || within(item.children ?? []));
	return tab !== undefined && 'columns' in tab && tab.columns.some((c) => c.groups.some((g) => within(g.items)));
}

export function App() {
	const [scene, setScene] = useState<Scene>();
	const [notice, setNotice] = useState<{ notice: Notice; detail?: string }>({ notice: 'loading' });
	const [current, setCurrent] = useState('topology');
	const [selection, setSelection] = useState<Selection>();
	const [reveal, setReveal] = useState(0);
	const [query, setQuery] = useState('');
	const [opens, setOpens] = useState<Record<string, Map<string, boolean>>>({});
	const [allOpen, setAllOpen] = useState(false); // the board says whether everything on it is open
	const searchBox = useRef<HTMLInputElement>(null);
	const followed = useRef<string>(undefined); // the row the editor cursor was last in
	const file = useRef<string>(undefined); // the config last drawn: a notice in between keeps what was open
	const live = useRef({ scene, current, selection });
	live.current = { scene, current, selection };

	/** Selects a row and brings it into view. */
	const select = useCallback((tab: string, item: string) => {
		setSelection({ tab, item });
		setReveal((n) => n + 1);
	}, []);

	useEffect(() => {
		const onMessage = ({ data: message }: MessageEvent<HostMessage>) => {
			if (message.type === 'cursor') {
				// Following the cursor never switches tabs: it only marks the row where it already shows.
				const { scene: s, current: id } = live.current;
				const tab = s?.tabs.find((t) => t.id === id);
				const item = tab && 'rowOf' in tab ? tab.rowOf(atLine(s!.model, message.line)) : undefined;
				if (tab && item && `${tab.id} ${item}` !== followed.current) {
					followed.current = `${tab.id} ${item}`;
					select(tab.id, item);
				}
			} else if (message.type === 'notice') {
				setNotice(message);
				setScene(undefined);
			} else if (message.type === 'model') {
				const tabs = overview(message.model);
				if (!tabs.length) {
					setNotice({ notice: 'empty' });
					setScene(undefined);
					return;
				}
				if (file.current !== message.file) {
					setSelection(undefined);
					setQuery('');
					setOpens({});
					setCurrent(tabs[0].id);
				} else {
					// The same file, edited: rows keep their ids.
					const kept = live.current.selection;
					if (kept && !hasItem(tabs.find((t) => t.id === kept.tab), kept.item)) {
						setSelection(undefined);
					}
					if (!tabs.some((t) => t.id === live.current.current)) {
						setCurrent(tabs[0].id);
					}
				}
				file.current = message.file;
				setScene({ file: message.file, model: message.model, tabs });
			}
		};
		window.addEventListener('message', onMessage);
		post({ type: 'ready' });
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
			const id = live.current.current;
			const next = new Map(all[id]);
			for (const [row, open] of changes) {
				next.set(row, open);
			}
			return { ...all, [id]: next };
		});
	}, []);

	const onPick = useCallback((item: Item) => {
		// A click selects a row and traces it; a second click on it clears that.
		const { selection: s, current: tab } = live.current;
		setSelection(s?.tab === tab && s.item === item.id ? undefined : { tab, item: item.id });
	}, []);

	const none = useMemo(() => new Map<string, boolean>(), []);
	const rowMenus = useMemo(() => (scene ? menus(scene.model) : new Map()), [scene]);

	if (!scene) {
		return <NoticeView {...notice} />;
	}

	const tab = scene.tabs.find((t) => t.id === current) ?? scene.tabs[0];

	/** Opens or closes every group and row of the board. */
	const setAll = (open: boolean) => {
		const all = new Map<string, boolean>();
		const visit = (item: Item) => {
			if (item.children?.length) {
				all.set(item.id, open);
				item.children.forEach(visit);
			}
		};
		for (const group of 'columns' in tab ? tab.columns.flatMap((c) => c.groups) : []) {
			all.set(group.id, open);
			group.items.forEach(visit);
		}
		setOpens((before) => ({ ...before, [tab.id]: all }));
	};

	return (
		<div className="app">
			<header className="top">
				<div className="identity">
					<h1>SR Overview</h1>
				</div>
				<nav className="tabs">
					{scene.tabs.map((t) => (
						<button key={t.id} className={t.id === tab.id ? 'current' : ''} onClick={() => setCurrent(t.id)}>
							{t.title}
						</button>
					))}
				</nav>
				<div className="tools">
					{'columns' in tab && (
						<button className="toggle" onClick={() => setAll(!allOpen)} title={allOpen ? 'Collapse all' : 'Expand all'}>
							<svg viewBox="0 0 16 16" aria-hidden="true">
								<path d={allOpen ? 'M4.5 12.5L8 9l3.5 3.5M4.5 3.5L8 7l3.5-3.5' : 'M4.5 6.5L8 10l3.5-3.5M3 3h10M3 13h10'} />
							</svg>
						</button>
					)}
					<input
						ref={searchBox}
						className="search"
						value={query}
						placeholder="Filter"
						spellCheck={false}
						onChange={(e) => setQuery(e.target.value)}
						onKeyDown={(e) => e.stopPropagation()}
					/>
				</div>
			</header>
			<div className="main">
				{'columns' in tab
					? <BoardView board={tab} open={opens[tab.id] ?? none} selected={selection?.tab === tab.id ? selection.item : undefined} reveal={reveal} query={query} menus={rowMenus} onOpen={onOpen} onPick={onPick} onShow={show} onAllOpen={setAllOpen} />
					: <CardsView key={scene.file} tab={tab} query={query} />}
			</div>
		</div>
	);
}
