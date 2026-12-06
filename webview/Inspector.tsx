// The details side of the canvas: every setting of the selected block, laid out to be read,
// with what it uses and what uses it. With nothing selected it sums up the whole config.

import { useState } from 'react';
import type { Block, Ref } from '../src/canvas/protocol';
import { context, type Item, type Lens } from './lens';
import { label, pathOf, refsAcross, sentence, summarize, walk, type Doc } from './model';

export interface Go {
	to(block: Block): void; // select it on the canvas, wherever it is drawn
	show(block: Block): void; // show its lines in the editor
}

function Twist({ open }: { open: boolean }) {
	return <svg className={`chevron ${open ? 'open' : ''}`} viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" /></svg>;
}

/** One entry of a list: closed it is a line saying what the entry is about, open it shows all of it. */
function Entry({ doc, block, go }: { doc: Doc; block: Block; go: Go }) {
	const [open, setOpen] = useState(false);
	const empty = !block.leaves?.length && !block.children?.length;
	return (
		<div className={`entry ${block.state === 'down' ? 'off' : ''}`}>
			<button className="entry-head" onClick={() => (empty ? go.show(block) : setOpen(!open))}>
				{empty ? <span className="chevron" /> : <Twist open={open} />}
				<span className="entry-key">{block.key ?? block.kw}</span>
				{!open && <span className="entry-about">{sentence(block)}</span>}
			</button>
			{open && <div className="entry-body"><Sheet doc={doc} block={block} go={go} /></div>}
		</div>
	);
}

/** A block in full: its settings, the containers in it as titled sections, its lists as rows that open. */
export function Sheet({ doc, block, go }: { doc: Doc; block: Block; go: Go }) {
	const refs = doc.out.get(block.id) ?? [];
	const target = (name: string, value: string): Ref | undefined => refs.find((r) => !r.byKey && r.leaf === name && r.value === value);
	const kids = block.children ?? [];
	const lists = new Map<string, Block[]>();
	for (const c of kids.filter((k) => k.list)) {
		lists.set(c.kw, [...(lists.get(c.kw) ?? []), c]);
	}
	return (
		<>
			{(block.leaves?.length ?? 0) > 0 && (
				<dl className="settings">
					{block.leaves!.map((l, i) => (
						<div key={i}>
							<dt>{l.name}</dt>
							<dd>
								{(l.value ?? '').split(' ').map((v, j) => {
									const ref = target(l.name, v);
									return ref
										? <button key={j} className="ref" onClick={() => go.to(doc.byId.get(ref.to)!)} title="Go to what this refers to">{v}</button>
										: <span key={j}>{v}{' '}</span>;
								})}
							</dd>
						</div>
					))}
				</dl>
			)}
			{kids.filter((k) => !k.list).map((c) => {
				// `ipv4 { primary { … } }`: a container holding only another one reads as a single heading.
				const path = [c];
				while (!path.at(-1)!.leaves?.length && path.at(-1)!.children?.length === 1 && !path.at(-1)!.children![0].list) {
					path.push(path.at(-1)!.children![0]);
				}
				const inner = path.at(-1)!;
				return (
					<section className="part" key={c.id}>
						<button className="part-title" onClick={() => go.show(inner)}>{path.map((p) => p.kw).join(' › ')}</button>
						{inner.leaves?.length || inner.children?.length ? <Sheet doc={doc} block={inner} go={go} /> : <div className="none">set, no options</div>}
					</section>
				);
			})}
			{[...lists].map(([kw, entries]) => (
				<section className="part" key={kw}>
					<div className="part-title list">{kw}<span className="count">{entries.length}</span></div>
					{entries.map((e) => <Entry key={e.id} doc={doc} block={e} go={go} />)}
				</section>
			))}
		</>
	);
}

/** A block at the other end of a reference, named by the object it belongs to: `group ibgp`, not its `export` container. */
function Reference({ doc, block, note, go }: { doc: Doc; block: Block; note?: string; go: Go }) {
	const path = pathOf(doc, block);
	const owner = path.findLast((b) => b.list) ?? block;
	const inside = path.slice(path.indexOf(owner) + 1).map((b) => b.kw).join(' ');
	return (
		<button className="reference" onClick={() => go.to(block)}>
			<span className="reference-name"><span className="kw">{owner.kw}</span> {owner.key}</span>
			<span className="reference-where">{[context(doc, owner), inside, note].filter(Boolean).join(' · ')}</span>
		</button>
	);
}

const via = (r: Ref) => (r.byKey ? undefined : `via ${r.leaf}`);
/** One row per block at the other end, however many leaves point at it. */
const distinct = (refs: Ref[], end: 'from' | 'to') => [...new Map(refs.map((r) => [r[end], r])).values()];

function Details({ doc, block, go }: { doc: Doc; block: Block; go: Go }) {
	const uses = refsAcross(doc, block, 'out');
	const usedBy = refsAcross(doc, block, 'in');
	const missing: Array<{ from: Block; text: string }> = [];
	walk(block, (n) => {
		for (const m of doc.missing.get(n.id) ?? []) {
			missing.push({ from: n, text: `${m.leaf} ${m.value}` });
		}
	});
	const path = [];
	for (let p = doc.parent.get(block.id); p; p = doc.parent.get(p.id)) {
		path.unshift(p);
	}
	return (
		<>
			<header>
				{path.length > 0 && (
					<div className="crumbs">
						{path.map((p) => <button key={p.id} onClick={() => go.to(p)}>{label(p)}</button>)}
					</div>
				)}
				<h2><span className="kw">{block.kw}</span> {block.key}</h2>
				<div className="facts">
					{block.state && <span className={`state ${block.state}`}>{block.state === 'up' ? 'enabled' : 'disabled'}{block.implied ? ' by default' : ''}</span>}
					<button className="lines" onClick={() => go.show(block)}>
						{doc.config.format === 'flat' || block.line === block.endLine ? `line ${block.line + 1}` : `lines ${block.line + 1}–${block.endLine + 1}`}
					</button>
				</div>
			</header>
			{missing.length > 0 && (
				<section className="block warn">
					<h3>Not in this file<span className="count">{missing.length}</span></h3>
					{missing.map((m, i) => <Reference key={i} doc={doc} block={m.from} note={m.text} go={go} />)}
				</section>
			)}
			<section className="block">
				<Sheet doc={doc} block={block} go={go} />
				{!block.leaves?.length && !block.children?.length && <div className="none">Nothing set inside this block.</div>}
			</section>
			{uses.length > 0 && (
				<section className="block">
					<h3>Uses<span className="count">{distinct(uses, 'to').length}</span></h3>
					{distinct(uses, 'to').map((r) => <Reference key={r.to} doc={doc} block={doc.byId.get(r.to)!} note={via(r)} go={go} />)}
				</section>
			)}
			{usedBy.length > 0 && (
				<section className="block">
					<h3>Used by<span className="count">{distinct(usedBy, 'from').length}</span></h3>
					{distinct(usedBy, 'from').map((r) => <Reference key={r.from} doc={doc} block={doc.byId.get(r.from)!} note={via(r)} go={go} />)}
				</section>
			)}
		</>
	);
}

function Overview({ doc, lenses, name, about, go, open }: { doc: Doc; lenses: Lens[]; name: string; about: string; go: Go; open(lens: string): void }) {
	const unused = lenses.flatMap((l) => l.columns.flatMap((c) => c.groups.flatMap((g) => g.items.filter((i) => i.state === 'unused' && i.block).map((i) => i.block!))));
	return (
		<>
			<header>
				<h2>{name}</h2>
				<div className="facts"><span>{about}</span></div>
			</header>
			{!doc.config.model && (
				<p className="note">
					{doc.config.format === 'classic'
						? 'Classic CLI has no YANG model. References come from SR OS naming rules only, so some may be missing.'
						: 'The YANG model for this version is not loaded yet. Until it is, only name-based references are known.'}
				</p>
			)}
			<section className="block">
				<h3>At a glance</h3>
				{lenses.flatMap((lens) => lens.glance.map(([what, text], i) => (
					<button className="tally" key={`${lens.id}${i}`} onClick={() => open(lens.id)}>
						<span className="tally-of">{what}</span>
						<span className="tally-what">{text}</span>
					</button>
				)))}
			</section>
			{doc.config.missing.length > 0 && (
				<section className="block warn">
					<h3>Referred to, not in this file<span className="count">{doc.config.missing.length}</span></h3>
					{doc.config.missing.map((m, i) => doc.byId.has(m.from) && (
						<Reference key={i} doc={doc} block={doc.byId.get(m.from)!} note={`${m.leaf} ${m.value}`} go={go} />
					))}
				</section>
			)}
			{unused.length > 0 && (
				<section className="block">
					<h3>Defined, never used<span className="count">{unused.length}</span></h3>
					{unused.map((b) => <Reference key={b.id} doc={doc} block={b} note={summarize(b)} go={go} />)}
				</section>
			)}
		</>
	);
}

export function Inspector(props: {
	doc: Doc; lenses: Lens[]; name: string; about: string;
	block?: Block; item?: Item; go: Go; open(lens: string): void; clear(): void;
}) {
	const { doc, block, item, go } = props;
	return (
		<aside className="inspector">
			{(block || item) && (
				<button className="back" onClick={props.clear}>
					<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M10 4L6 8l4 4" /></svg>
					Overview
				</button>
			)}
			{block ? <Details doc={doc} block={block} go={go} />
				: item ? (
					<>
						<header><h2>{item.title}</h2></header>
						<p className="note warn">The config refers to this, but does not configure it in this file.</p>
					</>
				) : <Overview {...props} />}
		</aside>
	);
}

/** The System tab: every section no other tab draws, in full. */
export function Sections({ doc, blocks, go }: { doc: Doc; blocks: Block[]; go: Go }) {
	return (
		<div className="sections">
			{blocks.map((b) => (
				<section className="section" key={b.id}>
					<button className="section-title" onClick={() => go.show(b)}>{label(b)}</button>
					<Sheet doc={doc} block={b} go={go} />
				</section>
			))}
		</div>
	);
}
