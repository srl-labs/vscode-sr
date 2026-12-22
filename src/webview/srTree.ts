// SR Tree webview: the search, the Policy Viewer button and the tree, drawn like
// VS Code's own tree. Built by ./tsconfig.json into out/webview; see src/inventory.ts and media/srTree.
/* The VS Code API's postMessage takes no target origin, unlike window.postMessage. */
/* oxlint-disable unicorn/require-post-message-target-origin */
import type { FromTree, ToTree, TreeRow } from './messages';

/** What the page keeps while the view is hidden: the search, the rows opened or closed by hand, the selected row. */
interface State {
	text: string;
	open: Record<string, boolean>;
	selected?: string;
}

declare function acquireVsCodeApi(): {
	getState(): State | undefined;
	setState(state: State): void;
	postMessage(message: FromTree): void;
};

// The codicons, as VS Code draws them.
const svg = (d: string, cls = '') => `<svg class="${cls}" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="${d}"/></svg>`;
const CHEVRON = 'M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z';
const COPY = 'M3 5V12.73C2.4 12.38 2 11.74 2 11V5C2 2.79 3.79 1 6 1H9C9.74 1 10.38 1.4 10.73 2H6C4.35 2 3 3.35 3 5ZM11 15H6C4.897 15 4 14.103 4 13V5C4 3.897 4.897 3 6 3H11C12.103 3 13 3.897 13 5V13C13 14.103 12.103 15 11 15ZM12 5C12 4.448 11.552 4 11 4H6C5.448 4 5 4.448 5 5V13C5 13.552 5.448 14 6 14H11C11.552 14 12 13.552 12 13V5Z';
const CHECK = 'M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z';
const CLOSE = 'M8.70701 8.00001L12.353 4.35401C12.548 4.15901 12.548 3.84201 12.353 3.64701C12.158 3.45201 11.841 3.45201 11.646 3.64701L8.00001 7.29301L4.35401 3.64701C4.15901 3.45201 3.84201 3.45201 3.64701 3.64701C3.45201 3.84201 3.45201 4.15901 3.64701 4.35401L7.29301 8.00001L3.64701 11.646C3.45201 11.841 3.45201 12.158 3.64701 12.353C3.74501 12.451 3.87301 12.499 4.00101 12.499C4.12901 12.499 4.25701 12.45 4.35501 12.353L8.00101 8.70701L11.647 12.353C11.745 12.451 11.873 12.499 12.001 12.499C12.129 12.499 12.257 12.45 12.355 12.353C12.55 12.158 12.55 11.841 12.355 11.646L8.70901 8.00001H8.70701Z';
const PULSE = 'M6.24 2.88L8.53 11.2L10.29 5.33Q10.29 5.23 10.43 5.12Q10.56 5.01 10.72 5.01Q10.88 5.01 11.01 5.09Q11.15 5.17 11.2 5.33L12.32 8L14.03 8Q14.19 8 14.35 8.13Q14.51 8.27 14.51 8.48Q14.51 8.69 14.35 8.85Q14.19 9.01 13.97 9.01L12 9.01Q11.68 9.01 11.52 8.69L10.83 6.99L8.96 13.12Q8.91 13.28 8.77 13.39Q8.64 13.49 8.48 13.49Q8.32 13.49 8.19 13.39Q8.05 13.28 8 13.12L5.71 4.75L4.48 8.64Q4.43 8.8 4.29 8.91Q4.16 9.01 4 9.01L1.97 9.01Q1.81 9.01 1.65 8.85Q1.49 8.69 1.49 8.48Q1.49 8.27 1.65 8.13Q1.81 8 1.97 8L3.63 8L5.28 2.83Q5.33 2.67 5.47 2.59Q5.6 2.51 5.76 2.51Q5.92 2.51 6.05 2.61Q6.19 2.72 6.24 2.88Z';

const vscode = acquireVsCodeApi();
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = byId<HTMLInputElement>('q');
const tree = byId<HTMLDivElement>('tree');
const state: State = vscode.getState() ?? { text: '', open: {} };
const save = () => vscode.setState(state);

let shown: ToTree = { rows: [], loaded: false, hideDisabled: false, policies: false, srlinux: false, found: false };
const rowsById = new Map<string, TreeRow>();

function element<K extends keyof HTMLElementTagNameMap>(name: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
	return Object.assign(document.createElement(name), { className: cls }, text === undefined ? {} : { textContent: text });
}

function button(cls: string, title: string, icon: string, data: Record<string, string>): HTMLButtonElement {
	const out = element('button', cls);
	Object.assign(out.dataset, data);
	out.title = title;
	out.ariaLabel = title;
	out.innerHTML = icon;
	return out;
}

const isOpen = (row: TreeRow) => state.open[row.id] ?? row.open;

function draw(row: TreeRow, level: number): HTMLElement {
	rowsById.set(row.id, row);
	const node = element('div', 'node');
	const line = element('div', 'row');
	line.dataset.id = row.id;
	line.role = 'treeitem';
	line.ariaLevel = String(level);
	line.classList.toggle('selected', row.id === state.selected);
	line.dataset.vscodeContext = JSON.stringify({ webviewSection: 'row', preventDefaultContextMenuItems: true, ...row.context });
	if (row.tooltip) {
		line.title = row.tooltip;
	}
	const open = isOpen(row);
	if (row.children.length) {
		line.ariaExpanded = String(open);
		line.insertAdjacentHTML('beforeend', svg(CHEVRON, `twistie${open ? ' open' : ''}`));
	} else {
		line.append(element('span', 'twistie'));
	}
	if (row.icon === 'check' || row.icon === 'close') {
		line.insertAdjacentHTML('beforeend', svg(row.icon === 'check' ? CHECK : CLOSE, `icon ${row.icon}`));
	} else if (row.icon) {
		for (const [theme, src] of Object.entries(row.icon)) {
			const img = Object.assign(element('img', `icon ${row.icon.light === row.icon.dark ? '' : theme}`), { src, alt: '' });
			line.append(img);
			if (row.icon.light === row.icon.dark) {
				break;
			}
		}
	}
	line.append(element('span', 'label', row.label));
	if (row.description) {
		line.append(element('span', 'description', row.description));
	}
	const actions = element('span', 'actions');
	if (row.address) {
		actions.append(button('action', 'Copy IP Address', svg(COPY), { copyAddress: row.id }));
	}
	if (row.statePaths) {
		actions.append(button('action', 'Show State Paths', svg(PULSE), { statePaths: row.id }));
	}
	if (actions.childElementCount) {
		line.append(actions);
	}
	node.append(line);
	if (row.children.length) {
		const kids = element('div', 'kids');
		kids.role = 'group';
		kids.hidden = !open;
		kids.append(...row.children.map((child) => draw(child, level + 1)));
		node.append(kids);
	}
	return node;
}

function render(): void {
	rowsById.clear();
	tree.replaceChildren(...shown.rows.map((row) => draw(row, 1)));
	if (state.selected && !rowsById.has(state.selected)) {
		state.selected = undefined;
		save();
	}
	document.querySelector('header')!.hidden = shown.srlinux;
	if (shown.srlinux) {
		const status = element('div', 'status alone');
		status.append(element('p', '', 'The SR Tree does not support SR Linux yet.'));
		tree.append(status);
	} else if (!shown.rows.length && shown.hideDisabled && shown.found) { // what is found is all admin-disabled
		const status = element('div', 'status');
		status.append(element('p', '', 'Admin-disabled items are hidden.'));
		tree.append(status);
	}
}

const lineOf = (id: string | undefined) => (id ? tree.querySelector<HTMLElement>(`.row[data-id="${CSS.escape(id)}"]`) : null);
const visible = () => [...tree.querySelectorAll<HTMLElement>('.row')].filter((line) => line.offsetParent !== null);

function select(id: string | undefined, go = false): void {
	lineOf(state.selected)?.classList.remove('selected');
	state.selected = id;
	save();
	const line = lineOf(id);
	line?.classList.add('selected');
	line?.scrollIntoView({ block: 'nearest' });
	if (go && id) {
		vscode.postMessage({ open: id });
	}
}

function toggle(id: string, open = !isOpen(rowsById.get(id)!)): void {
	state.open[id] = open;
	save();
	const line = lineOf(id);
	line?.querySelector('.twistie')?.classList.toggle('open', open);
	line?.setAttribute('aria-expanded', String(open));
	const kids = line?.nextElementSibling as HTMLElement | null;
	if (kids) {
		kids.hidden = !open;
	}
}

document.addEventListener('click', (event) => {
	const target = event.target as Element;
	const action = target.closest<HTMLElement>('button');
	if (action) {
		const { copyAddress, statePaths } = action.dataset;
		if (copyAddress) {
			vscode.postMessage({ copyAddress });
		} else if (statePaths) {
			vscode.postMessage({ statePaths });
		} else if (action.id === 'overview') {
			vscode.postMessage({ overview: true });
		} else if (action.id === 'policy') {
			vscode.postMessage({ policyViewer: true });
		} else if (action.id === 'disabled') {
			vscode.postMessage({ hideDisabled: !shown.hideDisabled });
		}
		return;
	}
	const line = target.closest<HTMLElement>('.row');
	const id = line?.dataset.id;
	if (!id) {
		return;
	}
	const row = rowsById.get(id)!;
	// The chevron opens and closes; elsewhere a row goes to its line, and one with no line of its own opens and closes.
	if (target.closest('.twistie') || (!row.line && row.children.length)) {
		toggle(id);
	}
	select(id, !target.closest('.twistie'));
});

// A right click selects the row that its menu is for.
tree.addEventListener('contextmenu', (event) => {
	const id = (event.target as Element).closest<HTMLElement>('.row')?.dataset.id;
	if (id) {
		select(id);
	}
});

tree.addEventListener('dblclick', (event) => {
	const id = (event.target as Element).closest<HTMLElement>('.row')?.dataset.id;
	if (id && rowsById.get(id)?.line && rowsById.get(id)?.children.length && !(event.target as Element).closest('.twistie, button')) {
		toggle(id);
	}
});

// The keys of VS Code's trees: the arrows move, left and right also close and open, Enter and Space go to the line.
tree.addEventListener('keydown', (event) => {
	const lines = visible();
	const at = lines.findIndex((line) => line.dataset.id === state.selected);
	const id = state.selected;
	const row = id ? rowsById.get(id) : undefined;
	const to = (index: number) => select(lines[Math.max(0, Math.min(lines.length - 1, index))]?.dataset.id);
	switch (event.key) {
		case 'ArrowDown': to(at + 1); break;
		case 'ArrowUp': to(at < 0 ? lines.length - 1 : at - 1); break;
		case 'Home': to(0); break;
		case 'End': to(lines.length - 1); break;
		case 'PageDown': to(at + Math.floor(tree.clientHeight / 22)); break;
		case 'PageUp': to(at - Math.floor(tree.clientHeight / 22)); break;
		case 'ArrowRight':
			if (row?.children.length) {
				if (isOpen(row)) {
					to(at + 1);
				} else {
					toggle(row.id, true);
				}
			}
			break;
		case 'ArrowLeft':
			if (row?.children.length && isOpen(row)) {
				toggle(row.id, false);
			} else {
				select(lines[at]?.parentElement?.closest('.kids')?.previousElementSibling?.getAttribute('data-id') ?? undefined);
			}
			break;
		case 'Enter':
		case ' ':
			if ((event.target as Element).closest('button')) {
				return; // presses the button
			}
			if (id) {
				select(id, true);
			}
			break;
		default:
			return;
	}
	event.preventDefault();
});

// VS Code would do these in the editor when that had the focus a moment ago, and what is typed next would replace the config.
q.addEventListener('keydown', (event) => {
	if ((event.ctrlKey || event.metaKey) && event.key === 'a') {
		event.preventDefault();
		event.stopPropagation();
		q.select();
	} else if (event.ctrlKey && (event.key === 'z' || event.key === 'y')) {
		event.stopPropagation();
	} else if (event.key === 'ArrowDown') {
		event.preventDefault();
		tree.focus();
		select(state.selected ?? visible()[0]?.dataset.id);
	}
});

let timer: number | undefined;
q.addEventListener('input', () => {
	clearTimeout(timer);
	timer = setTimeout(() => {
		state.text = q.value;
		state.open = {}; // what is found starts open
		save();
		vscode.postMessage({ search: q.value });
	}, 120);
});

window.addEventListener('message', ({ data }: MessageEvent<ToTree>) => {
	shown = data;
	byId<HTMLButtonElement>('overview').disabled = !data.loaded;
	Object.assign(byId<HTMLButtonElement>('policy'), { disabled: !data.policies, title: data.policies ? '' : 'No policies or filters in this file' });
	byId<HTMLButtonElement>('disabled').disabled = !data.found;
	Object.assign(byId('disabled'), data.hideDisabled
		? { textContent: 'Show Disabled', title: 'Show admin-disabled items' }
		: { textContent: 'Hide Disabled', title: 'Hide admin-disabled items' });
	render();
});

q.value = state.text;
vscode.postMessage({ search: state.text });
