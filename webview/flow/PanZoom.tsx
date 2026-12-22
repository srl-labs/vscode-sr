// A view to pan (drag, or scroll) and zoom (ctrl or pinch + scroll, or the buttons) instead of
// scrollbars. It fits its content's width whenever `fit` changes; clicks still reach the content unless the
// pointer was dragged.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Control } from '../icons';

const MIN = 0.2;
const MAX = 3;
const clamp = (k: number) => Math.min(MAX, Math.max(MIN, k));
const EDGE = 40; // how far the content may leave its box: a bounding box, so it cannot be lost off-screen

interface View {
	x: number;
	y: number;
	k: number;
}

export function PanZoom({ children, fit }: { children: React.ReactNode; fit: unknown }) {
	const box = useRef<HTMLDivElement>(null);
	const inner = useRef<HTMLDivElement>(null);
	const [view, setRawView] = useState<View>({ x: 0, y: 0, k: 1 });

	/** Sets the view, kept so the content stays in the box: within EDGE of its sides, either way round. */
	const setView = useCallback((next: View | ((v: View) => View)) => {
		setRawView((v) => {
			const n = typeof next === 'function' ? next(v) : next;
			const b = box.current;
			const c = inner.current?.firstElementChild as HTMLElement | null;
			if (!b || !c) {
				return n;
			}
			const bound = (at: number, room: number, size: number) => {
				const a = EDGE;
				const z = room - size * n.k - EDGE;
				return Math.min(Math.max(a, z), Math.max(Math.min(a, z), at));
			};
			return { k: n.k, x: bound(n.x, b.clientWidth, c.offsetWidth), y: bound(n.y, b.clientHeight, c.offsetHeight) };
		});
	}, []);
	const drag = useRef<{ x: number; y: number; moved: boolean }>(undefined);
	const [dragging, setDragging] = useState(false);
	const dragged = useRef(false);

	/** Zooms by f about a point of the box (its middle by default). */
	const zoom = useCallback((f: number, px?: number, py?: number) => {
		const b = box.current!;
		setView((v) => {
			const k = clamp(v.k * f);
			const x = px ?? b.clientWidth / 2;
			const y = py ?? b.clientHeight / 2;
			return { k, x: x - ((x - v.x) * k) / v.k, y: y - ((y - v.y) * k) / v.k };
		});
	}, []);

	/** The content's width in view (all of it with whole), centred, never above full size; top-aligned when taller. */
	const fitView = useCallback((whole: boolean) => {
		const b = box.current;
		const c = inner.current?.firstElementChild as HTMLElement | null;
		if (!b || !c || !c.offsetWidth) {
			return;
		}
		const k = clamp(Math.min(1, b.clientWidth / c.offsetWidth, whole ? b.clientHeight / c.offsetHeight : 1));
		setView({ k, x: Math.max(0, (b.clientWidth - c.offsetWidth * k) / 2), y: Math.max(0, (b.clientHeight - c.offsetHeight * k) / 2) });
	}, []);
	useLayoutEffect(() => fitView(false), [fit, fitView]);

	// Native, not React's onWheel: that one is passive and cannot stop the page zooming on a pinch.
	useEffect(() => {
		const b = box.current!;
		const onWheel = (e: WheelEvent) => {
			e.preventDefault();
			if (e.ctrlKey || e.metaKey) {
				const r = b.getBoundingClientRect();
				zoom(Math.exp(-e.deltaY * 0.01), e.clientX - r.left, e.clientY - r.top);
			} else {
				setView((v) => ({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }));
			}
		};
		b.addEventListener('wheel', onWheel, { passive: false });
		return () => b.removeEventListener('wheel', onWheel);
	}, [zoom]);

	return (
		<div
			ref={box}
			className={`pan${dragging ? ' dragging' : ''}`}
			onClickCapture={(e) => {
				// The click that ends a drag is not a click on what is under it.
				if (dragged.current) {
					e.stopPropagation();
				}
			}}
			onPointerDown={(e) => {
				dragged.current = false;
				if (e.button === 0) {
					drag.current = { x: e.clientX, y: e.clientY, moved: false };
				}
			}}
			onPointerMove={(e) => {
				const d = drag.current;
				if (!d) {
					return;
				}
				if (!(e.buttons & 1)) { // let go outside the box
					drag.current = undefined;
					setDragging(false);
					return;
				}
				const dx = e.clientX - d.x;
				const dy = e.clientY - d.y;
				if (!d.moved && Math.hypot(dx, dy) < 4) {
					return; // a click, so far
				}
				if (!d.moved) {
					d.moved = true;
					setDragging(true);
					e.currentTarget.setPointerCapture(e.pointerId);
				}
				d.x = e.clientX;
				d.y = e.clientY;
				setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
			}}
			onPointerUp={() => {
				setDragging(false);
				dragged.current = drag.current?.moved ?? false;
				drag.current = undefined;
			}}
		>
			<div ref={inner} className="pan-inner" style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}>
				{children}
			</div>
			<div className="pan-controls" onPointerDown={(e) => { e.stopPropagation(); dragged.current = false; }}>
				<button className="toggle" onClick={() => zoom(1.25)} title="Zoom in" aria-label="Zoom in"><Control name="add" /></button>
				<button className="toggle" onClick={() => zoom(0.8)} title="Zoom out" aria-label="Zoom out"><Control name="remove" /></button>
				<button className="toggle" onClick={() => fitView(true)} title="Fit" aria-label="Fit"><Control name="fit" /></button>
			</div>
		</div>
	);
}
