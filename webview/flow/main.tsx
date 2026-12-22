// The policy flow panel: one policy or filter of the config as a flowchart, picked by the editor
// cursor when the panel opens or from the list of every policy and filter in the file.

import { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import type { HostMessage, Notice } from '../../src/canvas/protocol';
import type { Model } from '../../src/model';
import { flowAt, flows, type Flow } from '../../src/views/flow';
import { toDrawio, toSvg } from '../../src/views/flowchart';
import { simulate, type Input } from '../../src/views/simulate';
import { post, show } from '../host';
import { Close } from '../icons';
import { NoticeView } from '../NoticeView';
import { Flowchart } from './Flowchart';
import { PanZoom } from './PanZoom';
import '../base.css';

interface View {
	model: Model;
	flows: Flow[];
}

function App() {
	const [view, setView] = useState<View>();
	const [notice, setNotice] = useState<{ notice: Notice; detail?: string }>({ notice: 'loading' });
	const [current, setCurrent] = useState<string>(); // the id of the policy shown: the same while the file is edited
	const [marked, setMarked] = useState<string>(); // the entry the editor cursor is in
	const [input, setInput] = useState<Input>({}); // the simulated route or packet
	const [asking, setAsking] = useState(false); // the simulator is open
	const live = useRef({ view, current });
	live.current = { view, current };

	useEffect(() => {
		const onMessage = ({ data: message }: MessageEvent<HostMessage>) => {
			switch (message.type) {
				case 'notice':
					setNotice(message);
					setView(undefined);
					break;
				case 'model': {
					const next = { model: message.model, flows: flows(message.model) };
					live.current.view = next; // the focus message follows at once, before a render updates live
					setView(next);
					break;
				}
				default: {
					const { view: v, current: shown } = live.current;
					const at = v && flowAt(v.model, message.line);
					// Opening on a line picks what is there; moving the cursor elsewhere leaves the flow as it is.
					if (at && (message.type === 'focus' || at.flow === (shown ?? v.flows[0]?.id))) {
						setCurrent(at.flow);
						setMarked(at.step);
					}
				}
			}
		};
		window.addEventListener('message', onMessage);
		post({ type: 'ready' });
		return () => window.removeEventListener('message', onMessage);
	}, []);

	const flow = view?.flows.find((p) => p.id === current) ?? view?.flows[0];
	const trace = useMemo(
		() => (view && flow?.fields.some((f) => input[f.name]?.trim()) ? simulate(view.model, flow.ref, input) : undefined),
		[view, flow, input],
	);

	if (!view) {
		return <NoticeView {...notice} />;
	}
	if (!flow) {
		return (
			<div className="notice">
				<div className="notice-title">No policies or filters in this file</div>
			</div>
		);
	}

	return (
		<div className="flow-app">
			<header className="top">
				<div className="identity">
					<h1>Policy &amp; Filter Flow</h1>
				</div>
				<div className="tools">
					<select className="picker" value={flow.id} onChange={(e) => { setCurrent(e.target.value); setMarked(undefined); }} title="Policy or filter">
						{view.flows.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
					</select>
					<button className="toggle" onClick={() => post({ type: 'export', name: flow.title, svg: toSvg(flow), drawio: toDrawio(flow) })} title="Export as SVG or draw.io">
						<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 2.5v8M4.5 7L8 10.5 11.5 7M3 13.5h10" /></svg>
					</button>
				</div>
			</header>
			<div className="flow-stage">
				<PanZoom fit={flow.id}>
					<Flowchart flow={flow} selected={marked} show={show} trace={trace} simulate={() => setAsking(!asking)} />
				</PanZoom>
				{asking && (
					// Floats over the flowchart, which stays live behind it: pan, zoom and click while tracing.
					<form className="flow-float" onSubmit={(e) => e.preventDefault()} onKeyDown={(e) => e.key === 'Escape' && setAsking(false)}>
						<header>
							<h2>Incoming {flow.kind === 'policy' ? 'route' : 'packet'}</h2>
							<button type="button" className="toggle" onClick={() => setAsking(false)} title="Close" aria-label="Close"><Close /></button>
						</header>
						{flow.fields.map((f, n) => (
							<label key={f.name}>
								<span>{f.label}</span>
								<input className="search" autoFocus={n === 0} placeholder={f.example} value={input[f.name] ?? ''} spellCheck={false} onChange={(e) => setInput({ ...input, [f.name]: e.target.value })} />
							</label>
						))}
						<footer>
							<button type="button" onClick={() => setInput({})}>Clear</button>
						</footer>
					</form>
				)}
			</div>
		</div>
	);
}

createRoot(document.getElementById('root')!).render(<App />);
