// State paths webview: a searchable tree of gNMI or MD-CLI state paths. Runs in the webview, so it
// is built by its own project (./tsconfig.json, DOM types) into out/webview; see src/statePaths.ts.
/* The VS Code API's postMessage takes no target origin, unlike window.postMessage. */
/* oxlint-disable unicorn/require-post-message-target-origin */
import type { FromWebview, LeafInfo, StatePath, ToWebview, TypeInfo } from './messages';

declare function acquireVsCodeApi(): {
	getState(): { mode?: string } | undefined;
	setState(state: { mode: string }): void;
	postMessage(message: FromWebview): void;
};

interface TreeNode {
	path: string;
	type?: string;
	kids: Map<string, TreeNode>;
}

/** A label piece: [class, text, what it describes]. Classes: p punctuation, n name, k key, v value, w wildcard. */
type Token = [cls: '' | 'p' | 'n' | 'k' | 'v' | 'w', text: string, tip?: string];

const vscode = acquireVsCodeApi();
const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const q = byId<HTMLInputElement>('q');
const tree = byId<HTMLDivElement>('tree');
const select = byId<HTMLSelectElement>('mode');
const dialog = byId<HTMLDialogElement>('info');
const body = byId<HTMLDivElement>('body');

let paths: StatePath[] | undefined; // until the extension sends them
let mark = esc; // the current search's marker
let objectDepth = 0; // how many elements of every path lead to the object itself

// The codicon copy, chevron and check glyphs (@vscode/codicons), as VS Code draws them.
const COPY = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M3 5V12.73C2.4 12.38 2 11.74 2 11V5C2 2.79 3.79 1 6 1H9C9.74 1 10.38 1.4 10.73 2H6C4.35 2 3 3.35 3 5ZM11 15H6C4.897 15 4 14.103 4 13V5C4 3.897 4.897 3 6 3H11C12.103 3 13 3.897 13 5V13C13 14.103 12.103 15 11 15ZM12 5C12 4.448 11.552 4 11 4H6C5.448 4 5 4.448 5 5V13C5 13.552 5.448 14 6 14H11C11.552 14 12 13.552 12 13V5Z"/></svg>';
const CHEVRON = '<svg class="chev" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z"/></svg>';
const CHECK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg>';

function esc(s: string): string {
	return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
}

/** "/state/port[port-id=1/1/c1/1]/oper-state" → state, port[port-id=1/1/c1/1], oper-state: keys may hold slashes. */
function split(path: string): string[] {
	return (path.match(/\/[^/[]+(\[[^\]]*\])*/g) ?? []).map((s) => s.slice(1));
}

function build(list: StatePath[]): TreeNode {
	const root: TreeNode = { path: '', kids: new Map() };
	for (const { path, type } of list) {
		let node = root;
		let at = '';
		for (const part of split(path)) {
			at += '/' + part;
			let kid = node.kids.get(part);
			if (!kid) {
				kid = { path: at, kids: new Map() };
				node.kids.set(part, kid);
			}
			node = kid;
		}
		node.type = type;
	}
	return root;
}

/**
 * A path or tree label as tokens in the chosen format, for highlighting:
 * gNMI   /state/router[router-name=Base]/oper-state
 * MD-CLI /state router Base oper-state, where a * key becomes <router-name> (no wildcards there).
 * Names carry "" (the element itself) and keys their key name, for the description tooltip.
 */
function tokens(label: string): Token[] {
	const root = label.startsWith('/');
	const gnmi = select.value === 'gnmi';
	const out: Token[] = root ? [['p', '/']] : [];
	split(root ? label : '/' + label).forEach((elem, i) => {
		const [, name, keys] = /^([^[]+)(.*)$/.exec(elem) ?? ['', elem, ''];
		if (i > 0) {
			out.push(gnmi ? ['p', '/'] : ['', ' ']);
		}
		out.push(['n', name, '']);
		for (const [, k, v] of keys.matchAll(/\[([^=\]]+)=([^\]]*)\]/g)) {
			if (gnmi) {
				out.push(['p', '['], ['k', k, k], ['p', '='], [v === '*' ? 'w' : 'v', v, k], ['p', ']']);
			} else {
				out.push(['', ' '], v === '*' ? ['w', '<' + k + '>', k] : ['v', /[\s"]/.test(v) ? JSON.stringify(v) : v, k]);
			}
		}
	});
	return out;
}

const show = (label: string) => tokens(label).map(([, t]) => t).join('');

// Search marks go inside each token, so a match across tokens isn't marked (it still filters).
const paint = (label: string, marker: (s: string) => string) => tokens(label)
	.map(([c, t, tip]) => !c ? marker(t)
		: '<span class="t-' + c + '"' + (tip === undefined ? '' : ' data-tip="' + esc(tip) + '"') + '>' + marker(t) + '</span>')
	.join('');

// The label's gNMI form rides along, so a format change can repaint it without a rebuild.
const labelHtml = (label: string, marker: (s: string) => string) =>
	'<span class="label" data-label="' + esc(label) + '">' + paint(label, marker) + '</span>';

const copyButton = (path: string) => '<button class="icon copy" title="Copy path" data-path="' + esc(path) + '">' + COPY + '</button>';

const isFolder = (n: TreeNode) => n.kids.size > 0;

/** Rows down to the object (state › service › vprn[...]) start open; a search (all) opens them all. */
function render(node: TreeNode, label: string, all: boolean, marker: (s: string) => string, depth: number): string {
	if (!isFolder(node)) {
		return '<div class="leaf" tabindex="-1">' + labelHtml(label, marker)
			+ '<span class="type" title="Accepted values" data-path="' + esc(node.path) + '">' + esc(node.type ?? '') + '</span>'
			+ copyButton(node.path) + '</div>';
	}
	// Leaves first, then folders by name: a list's entries follow its [key=*].
	const kids = [...node.kids].toSorted(([an, a], [bn, b]) =>
		Number(isFolder(a)) - Number(isFolder(b)) || (isFolder(a) ? an.localeCompare(bn) : 0));
	return '<details' + (all || depth <= objectDepth ? ' open' : '') + '><summary>' + CHEVRON + labelHtml(label, marker)
		+ copyButton(node.path) + '</summary><div>'
		+ kids.map(([name, kid]) => render(kid, name, all, marker, depth + 1)).join('') + '</div></details>';
}

function update(): void {
	if (!paths) {
		return;
	}
	const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
	const hits = paths.filter((p) => terms.every((t) => show(p.path).toLowerCase().includes(t)));
	// Match on the raw text and escape each piece, so a term can't land inside an entity like &amp;.
	const re = terms.length
		? new RegExp('(' + terms.map((t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|') + ')', 'gi')
		: undefined;
	mark = (s) => re ? s.split(re).map((part, i) => i % 2 ? '<mark>' + esc(part) + '</mark>' : esc(part)).join('') : esc(s);
	tree.innerHTML = [...build(hits).kids].map(([name, kid]) => render(kid, name, terms.length > 0, mark, 1)).join('');
}

/** How many elements all paths share: the path down to the object, e.g. state, port[port-id=1/1/c1/1]. */
function sharedDepth(list: StatePath[]): number {
	const first = split(list[0].path);
	let depth = first.length - 1;
	for (const p of list) {
		const elems = split(p.path);
		let i = 0;
		while (i < depth && elems[i] === first[i]) {
			i++;
		}
		depth = i;
	}
	return depth;
}

// Hovering a name or key shows its YANG description. Each row is one element, so the row's path
// is the element's; a key is a leaf of its list, e.g. .../port[port-id=*]/port-id.
const tips = new Map<string, string | HTMLElement[]>(); // path → description, or the spans waiting for it
tree.addEventListener('mouseover', (e) => {
	const span = (e.target as Element).closest<HTMLElement>('[data-tip]');
	const row = span?.closest('summary, .leaf')?.querySelector<HTMLElement>('.copy');
	if (!span || span.title || !row) {
		return;
	}
	const path = row.dataset.path + (span.dataset.tip ? '/' + span.dataset.tip : '');
	const tip = tips.get(path);
	if (typeof tip === 'string') {
		span.title = tip;
	} else if (tip) {
		tip.push(span);
	} else {
		tips.set(path, [span]);
		vscode.postMessage({ describe: path, tip: true });
	}
});

document.addEventListener('click', (e) => {
	const target = e.target as Element;
	const button = target.closest<HTMLElement>('.copy');
	if (button) {
		e.preventDefault(); // inside a summary: copy without opening or closing it
		// Tree rows copy their path in the chosen format; modal values copy their text.
		vscode.postMessage({ copy: button.dataset.text ?? show(button.dataset.path ?? '') });
		button.innerHTML = CHECK;
		setTimeout(() => {
			button.innerHTML = COPY;
		}, 1000);
		return;
	}
	const type = target.closest<HTMLElement>('.type');
	if (type?.dataset.path) {
		vscode.postMessage({ describe: type.dataset.path });
	}
});

dialog.querySelector('.close')?.addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => {
	if (e.target === dialog) { // the backdrop
		dialog.close();
	}
});

const tableRow = (k: string, v: string) => v ? '<tr><td>' + k + '</td><td>' + v + '</td></tr>' : '';
// Every value is code with a copy button; several (enum values, patterns, defaults) go one per line.
const code = (s?: string | number, copyAs = s) => s === undefined || s === '' ? '' : '<span class="val"><code>' + esc(String(s))
	+ '</code><button class="icon copy" title="Copy" data-text="' + esc(String(copyAs)) + '">' + COPY + '</button></span>';
const list = (xs?: string[]) => (xs ?? []).map((x) => code(x)).join('');

function typeHtml(t: TypeInfo, extra = ''): string {
	return '<table>'
		+ tableRow('Type', code(t.name + (t.base && t.base !== t.name ? ' (' + t.base + ')' : ''), t.name))
		+ tableRow('Range', code(t.range))
		+ tableRow('Length', code(t.length))
		+ tableRow('Fraction digits', code(t.fractionDigits))
		+ tableRow(t.base === 'bits' ? 'Bits' : 'Values', list(t.enums))
		+ tableRow('Pattern', list(t.patterns))
		+ tableRow('Refers to', code(t.leafref))
		+ tableRow('Identity base', code(t.identity))
		+ extra + '</table>'
		+ (t.union ?? []).map((u) => '<div class="union">' + typeHtml(u) + '</div>').join('');
}

function showInfo(path: string, info?: LeafInfo | null, error?: string): void {
	const name = /[^/]+$/.exec(path)?.[0] ?? path;
	let html = '<h3>' + esc(name) + '</h3><div class="path">' + esc(path) + '</div>';
	if (error || !info) {
		html += '<p>' + esc(error || 'Not in the state model') + '</p>';
	} else {
		html += (info.description ? '<p>' + esc(info.description) + '</p>' : '')
			+ (info.type ? typeHtml(info.type, tableRow('Units', code(info.units)) + tableRow('Default', list(info.default))) : '');
	}
	body.innerHTML = html;
	if (!dialog.open) {
		dialog.showModal();
	}
}

window.addEventListener('message', ({ data }: MessageEvent<ToWebview>) => {
	if ('paths' in data) {
		paths = data.paths;
		if (!paths.length) {
			tree.innerHTML = '<div class="status">No state paths for this object</div>';
			return;
		}
		objectDepth = sharedDepth(paths);
		update();
	} else if ('loadError' in data) {
		tree.innerHTML = '<div class="status">No state paths: ' + esc(data.loadError) + '</div>';
	} else if (data.tip) {
		const text = data.info?.description ?? '';
		const waiting = tips.get(data.path);
		for (const span of Array.isArray(waiting) ? waiting : []) {
			span.title = text;
		}
		tips.set(data.path, text);
	} else {
		showInfo(data.path, data.info, data.error);
	}
});

select.value = vscode.getState()?.mode ?? 'gnmi';
select.addEventListener('change', () => {
	vscode.setState({ mode: select.value });
	if (q.value.trim()) {
		update(); // the matches depend on the format
		return;
	}
	for (const el of tree.querySelectorAll<HTMLElement>('.label')) {
		el.innerHTML = paint(el.dataset.label ?? '', mark);
	}
});

let timer: number | undefined;
q.addEventListener('input', () => {
	clearTimeout(timer);
	timer = setTimeout(update, 120);
});
