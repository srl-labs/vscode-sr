// Draws a Flow as a flowchart, where src/views/flowchart.ts puts its shapes and arrows.

import type { ReactNode } from 'react';
import type { Range } from '../../src/model';
import type { Flow, FlowTerm } from '../../src/views/flow';
import { brace, BRACE, chart, LINE, pathOf, TEXT, type On } from '../../src/views/flowchart';
import type { Trace } from '../../src/views/simulate';
import './flow.css';

export interface FlowchartProps {
	flow: Flow;
	selected?: string; // id of the step the editor cursor is in
	show(range: Range): void; // show lines in the editor
	trace?: Trace; // a simulated route or packet: its path lit, the rest dimmed
	simulate?(): void; // the start was clicked: try a route or packet
}

/** A condition, where only the names of lists are links: `prefix-list = ` then `loopbacks`. */
function Condition({ term, show }: { term: FlowTerm; show(range: Range): void }) {
	const { text, targets } = term;
	const parts: ReactNode[] = [];
	// The names come after the path, which may have the same word: `community = community`.
	let done = 0;
	let from = text.indexOf(' = ') + 1;
	for (const target of targets) {
		const at = text.indexOf(target.name, from);
		if (at < 0) {
			continue;
		}
		parts.push(
			text.slice(done, at),
			<button key={at} className="flow-ref" title={target.contents ? `${target.title}: ${target.contents}` : target.title} onClick={() => show(target.range)}>{target.name}</button>,
		);
		done = from = at + target.name.length;
	}
	return <div title={text}>{parts}{text.slice(done)}</div>;
}

export function Flowchart({ flow, selected, show, trace, simulate }: FlowchartProps) {
	const { shapes, arrows, width, height } = chart(flow);
	const lit = (on: On) => on === 'start' || (on === 'fallback' ? trace?.end === flow.steps.length : trace?.matched[on.step] === on.matched);
	const cls = (on: On) => (trace ? (lit(on) ? ' lit' : ' off') : '');

	return (
		<div className="flow" style={{ width, height }}>
			<svg className="flow-arrows" width={width} height={height} aria-hidden="true">
				<defs>
					<marker id="flow-head" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
						<path d="M1,1 L7,4 L1,7" />
					</marker>
					<marker id="flow-head-lit" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
						<path d="M1,1 L7,4 L1,7" />
					</marker>
				</defs>
				{arrows.map(({ points, head, label, on }, key) => (
					<g key={key} className={`flow-arrow${cls(on)}`}>
						<path d={pathOf(points)} markerEnd={head ? `url(#flow-head${trace && lit(on) ? '-lit' : ''})` : undefined} />
						{label && <text x={label.x} y={label.y}>{label.text}</text>}
					</g>
				))}
			</svg>
			{shapes.map((s, key) => {
				switch (s.kind) {
					case 'start':
						return (
							<button key={key} className={`flow-term start${cls('start')}`} style={{ left: s.x, top: s.y, width: s.w, height: s.h }} onClick={simulate} title="Simulate">
								{s.text}
							</button>
						);
					case 'end':
						return <div key={key} className={`flow-term ${s.outcome}${cls(s.on)}`} style={{ left: s.x, top: s.y, width: s.w, height: s.h }}>{s.text}</div>;
					case 'action': {
						const a = s.term;
						return (
							<button key={key} className={`flow-box${cls(s.on)}`} style={{ left: s.x, top: s.y, width: s.w, height: s.h }} onClick={() => show(a.range)} title={[a.text, ...a.targets.flatMap((target) => target.contents ?? [])].join(': ')}>
								<span className="flow-box-text">{a.text}</span>
							</button>
						);
					}
					case 'entry':
						return [
							<div key={key} className="flow-entry" style={{ left: s.x, top: s.y, width: s.w, height: s.h }}>
								<button onClick={() => show(s.step.range)} title={s.step.title}>{s.step.name}</button>
								{s.step.description && <span title={s.step.description}>{s.step.description}</span>}
							</div>,
							<svg key={`${key}b`} className="flow-brace" style={{ left: s.x + s.w, top: s.y }} width={BRACE} height={s.h} aria-hidden="true">
								<path d={brace(s.h)} />
							</svg>,
						];
					case 'question': {
						const { step, index, w, h } = s;
						const matched = trace?.matched[index];
						const reached = !trace || index < trace.matched.length;
						return [
							<svg key={key} className={`flow-diamond${step.id === selected ? ' selected' : ''}${!trace ? '' : !reached ? ' off' : matched === null ? ' stuck' : ' lit'}`} style={{ left: s.x, top: s.y }} width={w} height={h} onClick={() => show(step.range)}>
								{matched === null && trace?.why && <title>{trace.why}</title>}
								<polygon points={`${w / 2},1 ${w - 1},${h / 2} ${w / 2},${h - 1} 1,${h / 2}`} />
							</svg>,
							<div key={`${key}q`} className={`flow-question${trace && !reached ? ' off' : ''}`} style={{ left: s.x + w / 2 - TEXT / 2, top: s.y + h / 2 - (step.conditions.length * LINE) / 2, width: TEXT }}>
								{step.conditions.map((c, j) => <Condition key={j} term={c} show={show} />)}
							</div>,
						];
					}
				}
			})}
		</div>
	);
}
