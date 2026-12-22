// A tab of cards, as the System one: each card holds rows like those of the board. A row with
// something in it opens and closes, and one without jumps to its lines in the editor.

import { useState } from 'react';
import type { CardRow, Cards } from '../src/views/cards';
import type { Clab } from '../src/views/clab';
import { show } from './host';
import { Chevron, Stanza } from './icons';

const INDENT = 8;

const Flag = ({ row }: { row: CardRow }) => (row.status ? <span className={`flag ${row.status}`}>{row.status === 'up' ? 'Up' : 'Down'}</span> : null);

function RowView({ row, depth }: { row: CardRow; depth: number }) {
	const kids = row.children ?? [];
	const [open, setOpen] = useState(depth === 0 || kids.length <= 4);
	if (!kids.length) {
		return (
			<div className="srow leaf" style={{ paddingLeft: depth === 0 ? 4 : 4 + depth * INDENT + 22 }} onClick={() => show(row.range)} title="Show in config">
				<span className="title">{row.label}</span>
				{row.value && <span className="value" title={row.value}>{row.value}</span>}
				<Flag row={row} />
			</div>
		);
	}
	return (
		<>
			<div className={`srow ${depth === 0 ? 'top' : ''}`} style={{ paddingLeft: 4 + depth * INDENT }} onClick={() => setOpen(!open)}>
				<span className="twist"><Chevron open={open} /></span>
				<span className="title">{row.label}</span>
				<Flag row={row} />
				<button className="jump" onClick={(e) => { e.stopPropagation(); show(row.range); }} title="Show in config"><Stanza /></button>
			</div>
			{open && kids.map((kid, i) => <RowView key={i} row={kid} depth={depth + 1} />)}
		</>
	);
}

/** The rows a search keeps: those that match with all that is in them, and what those are in. */
function search(row: CardRow, query: string): CardRow | undefined {
	if (`${row.label} ${row.value ?? ''}`.toLowerCase().includes(query)) {
		return row;
	}
	const children = (row.children ?? []).flatMap((kid) => search(kid, query) ?? []);
	return children.length ? { ...row, children } : undefined;
}

export function CardsView({ tab, query }: { tab: Cards; query: string }) {
	const q = query.trim().toLowerCase();
	const cards = q ? tab.cards.flatMap((card) => search(card, q) ?? []) : tab.cards;
	return (
		<div className="sections">
			{cards.map((card) => (
				<section className="card" key={card.label}>
					<RowView row={card} depth={0} />
				</section>
			))}
			{!q && tab.clab && <ClabCard clab={tab.clab} />}
			{q && !cards.length && <div className="none">Nothing matches</div>}
		</div>
	);
}

function ClabCard({ clab }: { clab: Clab }) {
	const [picked, setPicked] = useState<string>(); // until then, the chassis of the config
	const [copied, setCopied] = useState(false);
	const node = clab.nodes.find((n) => n.chassis === (picked ?? clab.chassis)) ?? clab.nodes[0];
	const copy = () => {
		void navigator.clipboard.writeText(node.yaml).then(() => {
			setCopied(true);
			setTimeout(() => setCopied(false), 1500);
		});
	};
	return (
		<section className="card clab">
			<div className="srow top fixed">
				<span className="title">Containerlab</span>
				<span className="dropdown">
					<select value={node.chassis} onChange={(e) => setPicked(e.target.value)} title="Chassis">
						{clab.nodes.map((n) => <option key={n.chassis} value={n.chassis}>{n.chassis}</option>)}
					</select>
				</span>
				<button className="copy" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
			</div>
			<pre className="yaml">{node.yaml}</pre>
		</section>
	);
}
