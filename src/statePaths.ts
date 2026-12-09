import * as vscode from 'vscode';

/** A state leaf and its YANG type, as srpls.statePaths returns them. */
export interface StatePath {
	path: string;
	type: string;
}

/**
 * Shows the state paths of one config object as a searchable tree, with each leaf's type;
 * each row has a button that copies its full path. The rows down to the object start open.
 * Clicking a type shows what it accepts, from describe (srpls.stateLeaf).
 * The panel opens at once and shows a spinner until load (parsing the state YANG) is done.
 */
export function showStatePaths(
	title: string,
	load: Thenable<StatePath[]>,
	describe: (path: string) => Thenable<unknown>,
	icon: vscode.Uri,
): void {
	const panel = vscode.window.createWebviewPanel('srStatePaths', `State: ${title}`, vscode.ViewColumn.Active, {
		enableScripts: true,
		enableFindWidget: true,
		retainContextWhenHidden: true, // else switching tabs reloads the page and the paths are gone
	});
	panel.iconPath = icon;
	panel.webview.onDidReceiveMessage(async (msg: { copy?: string; describe?: string; tip?: boolean }) => {
		if (msg.copy) {
			await vscode.env.clipboard.writeText(msg.copy);
			void vscode.window.showInformationMessage(`Copied ${msg.copy}`);
		} else if (msg.describe) {
			try {
				void panel.webview.postMessage({ path: msg.describe, tip: msg.tip, info: await describe(msg.describe) });
			} catch (err) {
				void panel.webview.postMessage({ path: msg.describe, tip: msg.tip, error: err instanceof Error ? err.message : String(err) });
			}
		}
	});
	const nonce = Math.random().toString(36).slice(2);
	panel.webview.html = `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
	:root { --radius: 4px; } /* every rounded corner: icon hovers, filter, dropdown; the modal at twice it */
	body { padding: 0; font-family: var(--vscode-font-family); font-size: var(--vscode-font-size); color: var(--vscode-foreground); }
	header { position: sticky; top: 0; z-index: 1; padding: 10px 12px; background: var(--vscode-editor-background, var(--vscode-sideBar-background)); }
	input { box-sizing: border-box; min-width: 0; padding: 4px 6px; color: var(--vscode-input-foreground);
		background: var(--vscode-input-background); border: 1px solid var(--vscode-input-border, var(--vscode-widget-border, var(--vscode-contrastBorder, #8888)));
		border-radius: var(--radius); outline: none; }
	input:focus, select:focus { border-color: var(--vscode-focusBorder); }
	header { display: flex; gap: 6px; }
	input { flex: 1; }
	select { appearance: none; padding: 4px 26px 4px 6px; color: var(--vscode-dropdown-foreground); background: var(--vscode-dropdown-background);
		border: 1px solid var(--vscode-dropdown-border, var(--vscode-widget-border, #8888)); border-radius: var(--radius); outline: none; }
	/* Filter and dropdown: same height and corners; the native select arrow is replaced by a codicon. */
	input, select { box-sizing: border-box; height: 26px; font: inherit; }
	.dropdown { position: relative; display: flex; }
	.dropdown svg { position: absolute; right: 5px; top: 5px; pointer-events: none; color: var(--vscode-icon-foreground); transform: rotate(90deg); }
	/* Like VS Code's tree (workbench defaults): 13px font, 22px rows, a 16px chevron and 6px gap before
	   the label, 8px indent, guides while the mouse is over it, the description at 0.9em and 0.7 opacity,
	   inline actions at the row's right end. */
	#tree { position: relative; z-index: 0; padding: 0 0 12px 8px; } /* + the row's 4px: lines up with the filter box at 12px */
	/* Guides: inactive colour while hovered; the focused row's parent gets the active one, always. */
	details > div { margin-left: 7px; border-left: 1px solid transparent; }
	#tree:hover details > div { border-left-color: var(--vscode-tree-inactiveIndentGuidesStroke, var(--vscode-tree-indentGuidesStroke)); }
	#tree details > div:has(> details > summary:focus, > .leaf:focus) { border-left-color: var(--vscode-tree-indentGuidesStroke); }
	summary, .leaf { position: relative; display: flex; align-items: center; height: 22px; line-height: 22px; padding: 0 8px 0 4px;
		white-space: nowrap; outline: none; }
	/* Row backgrounds reach the panel's left edge, under the indent guides (z-index -1 in #tree). */
	summary::before, .leaf::before { content: ''; position: absolute; z-index: -1; top: 0; bottom: 0; left: -100vw; right: 0; }
	summary:hover::before, .leaf:hover::before { background: var(--vscode-list-hoverBackground); }
	summary:focus::before, .leaf:focus::before { background: var(--vscode-list-activeSelectionBackground);
		outline: 1px solid var(--vscode-list-focusOutline); outline-offset: -1px; }
	summary:focus, .leaf:focus { color: var(--vscode-list-activeSelectionForeground); }
	summary { list-style: none; cursor: pointer; }
	summary::-webkit-details-marker { display: none; }
	.leaf { padding-left: 26px; }
	.chev { flex: none; margin-right: 6px; color: var(--vscode-icon-foreground); transition: transform 0.1s; }
	details[open] > summary > .chev { transform: rotate(90deg); }
	.type { margin-left: 0.5em; font-size: 0.9em; opacity: 0.7; color: var(--vscode-foreground); cursor: pointer; }
	.type:hover { opacity: 1; text-decoration: underline; }
	dialog { max-width: min(640px, 90vw); max-height: 80vh; padding: 14px 16px; border-radius: calc(var(--radius) * 2); color: var(--vscode-foreground);
		background: var(--vscode-editorWidget-background); border: 1px solid var(--vscode-editorWidget-border, var(--vscode-widget-border));
		box-shadow: 0 4px 16px var(--vscode-widget-shadow); }
	dialog::backdrop { background: #0006; }
	dialog h3 { margin: 0 28px 4px 0; font-size: 1.1em; }
	dialog .close { position: absolute; top: 8px; right: 8px; }
	dialog .path { font-size: 0.9em; color: var(--vscode-descriptionForeground); word-break: break-all; }
	dialog p { white-space: pre-wrap; }
	dialog table { border-collapse: collapse; }
	dialog td { padding: 2px 12px 2px 0; vertical-align: top; }
	dialog td:first-child { color: var(--vscode-descriptionForeground); white-space: nowrap; }
	dialog code { font-family: var(--vscode-editor-font-family); word-break: break-all; }
	.union { margin: 4px 0; padding-left: 8px; border-left: 2px solid var(--vscode-tree-indentGuidesStroke); }
	.icon { margin-left: 6px; padding: 1px; vertical-align: middle; line-height: 0;
		color: var(--vscode-icon-foreground, var(--vscode-foreground)); background: none; border: none; border-radius: var(--radius); cursor: pointer; }
	.icon:hover { background: var(--vscode-toolbar-hoverBackground); }
	.copy { visibility: hidden; }
	summary > .copy, .leaf > .copy { margin-left: auto; }
	summary:hover > .copy, .leaf:hover > .copy, .val > .copy, .copy:focus { visibility: visible; } /* always shown in the modal */
	.val { display: block; }
	.status { display: flex; align-items: center; gap: 8px; padding: 8px 4px; color: var(--vscode-descriptionForeground); }
	.spinner { width: 12px; height: 12px; border: 2px solid var(--vscode-progressBar-background); border-right-color: transparent;
		border-radius: 50%; animation: spin 0.8s linear infinite; }
	@keyframes spin { to { transform: rotate(360deg); } }
	.t-p { color: var(--vscode-descriptionForeground); }
	.t-k { color: var(--vscode-debugTokenExpression-name); }
	.t-v { color: var(--vscode-debugTokenExpression-string); }
	.t-w { color: var(--vscode-debugTokenExpression-number); font-style: italic; }
	mark { color: inherit; background: var(--vscode-editor-findMatchHighlightBackground); }
</style></head>
<body>
<header>
	<input id="q" placeholder="Filter, e.g. statistics octets" autofocus>
	<span class="dropdown"><select id="mode" title="Path format">
		<option value="gnmi">gNMI path</option>
		<option value="cli">MD-CLI path</option>
	</select><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z"/></svg></span>
</header>
<div id="tree"><div class="status"><span class="spinner"></span>Loading the state model…</div></div>
<dialog id="info"><button class="icon close" title="Close"><svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M8.70701 8.00001L12.353 4.35401C12.548 4.15901 12.548 3.84201 12.353 3.64701C12.158 3.45201 11.841 3.45201 11.646 3.64701L8.00001 7.29301L4.35401 3.64701C4.15901 3.45201 3.84201 3.45201 3.64701 3.64701C3.45201 3.84201 3.45201 4.15901 3.64701 4.35401L7.29301 8.00001L3.64701 11.646C3.45201 11.841 3.45201 12.158 3.64701 12.353C3.74501 12.451 3.87301 12.499 4.00101 12.499C4.12901 12.499 4.25701 12.45 4.35501 12.353L8.00101 8.70701L11.647 12.353C11.745 12.451 11.873 12.499 12.001 12.499C12.129 12.499 12.257 12.45 12.355 12.353C12.55 12.158 12.55 11.841 12.355 11.646L8.70901 8.00001H8.70701Z"/></svg></button><div id="body"></div></dialog>
<script nonce="${nonce}">${SCRIPT}</script>
</body></html>`;
	load.then(
		(paths) => panel.webview.postMessage({ paths }),
		(err: unknown) => panel.webview.postMessage({ loadError: err instanceof Error ? err.message : String(err) }),
	);
}

const SCRIPT = String.raw`
const vscode = acquireVsCodeApi();
let paths; // until the extension sends them
const q = document.getElementById('q'), tree = document.getElementById('tree');
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
// "/state/port[port-id=1/1/c1/1]/oper-state" → ["state", "port[port-id=1/1/c1/1]", "oper-state"]: keys may hold slashes.
const split = (p) => p.match(/\/[^/[]+(\[[^\]]*\])*/g).map((s) => s.slice(1));

function build(list) {
	const root = { kids: new Map() };
	for (const { path, type } of list) {
		let node = root, at = '';
		for (const part of split(path)) {
			at += '/' + part;
			if (!node.kids.has(part)) { node.kids.set(part, { path: at, kids: new Map() }); }
			node = node.kids.get(part);
		}
		node.type = type;
	}
	return root;
}

// The codicon copy, chevron and check glyphs (@vscode/codicons), as VS Code draws them.
const COPY = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M3 5V12.73C2.4 12.38 2 11.74 2 11V5C2 2.79 3.79 1 6 1H9C9.74 1 10.38 1.4 10.73 2H6C4.35 2 3 3.35 3 5ZM11 15H6C4.897 15 4 14.103 4 13V5C4 3.897 4.897 3 6 3H11C12.103 3 13 3.897 13 5V13C13 14.103 12.103 15 11 15ZM12 5C12 4.448 11.552 4 11 4H6C5.448 4 5 4.448 5 5V13C5 13.552 5.448 14 6 14H11C11.552 14 12 13.552 12 13V5Z"/></svg>';
const CHEVRON = '<svg class="chev" width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z"/></svg>';
const CHECK = '<svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor"><path d="M13.6572 3.13573C13.8583 2.9465 14.175 2.95614 14.3643 3.15722C14.5535 3.35831 14.5438 3.675 14.3428 3.86425L5.84277 11.8642C5.64597 12.0494 5.33756 12.0446 5.14648 11.8535L1.64648 8.35351C1.45121 8.15824 1.45121 7.84174 1.64648 7.64647C1.84174 7.45121 2.15825 7.45121 2.35351 7.64647L5.50976 10.8027L13.6572 3.13573Z"/></svg>';
// A path or tree label as [class, text] tokens in the chosen format, for highlighting:
// gNMI  /state/router[router-name=Base]/oper-state
// MD-CLI /state router Base oper-state, where a * key becomes <router-name> (no wildcards there).
const select = document.getElementById('mode');
select.value = vscode.getState()?.mode || 'gnmi';
function tokens(label) {
	const root = label.startsWith('/'), gnmi = select.value === 'gnmi';
	const out = root ? [['p', '/']] : [];
	split(root ? label : '/' + label).forEach((elem, i) => {
		const [, name, keys] = elem.match(/^([^[]+)(.*)$/);
		if (i > 0) { out.push(gnmi ? ['p', '/'] : ['', ' ']); }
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
const show = (label) => tokens(label).map(([, t]) => t).join('');
// Search marks go inside each token, so a match across tokens isn't marked (it still filters).
// The label's gNMI form rides along, so a format change can repaint it without a rebuild.
const labelHtml = (label, mark) => '<span class="label" data-label="' + esc(label) + '">' + paint(label, mark) + '</span>';
// Names and keys carry what they describe, for the tooltip (see the mouseover handler):
// "" for the element itself, a key name for that key's leaf.
const paint = (label, mark) => tokens(label).map(([c, t, tip]) => !c ? mark(t)
	: '<span class="t-' + c + '"' + (tip !== undefined ? ' data-tip="' + esc(tip) + '"' : '') + '>' + mark(t) + '</span>').join('');

const copy = (path) => '<button class="icon copy" title="Copy path" data-path="' + esc(path) + '">' + COPY + '</button>';

// Rows down to the object (state › service › vprn[...]) start open; a search opens them all.
function render(node, label, all, mark, depth) {
	if (!node.kids.size) {
		return '<div class="leaf" tabindex="-1">' + labelHtml(label, mark) + '<span class="type" title="Accepted values" data-path="' + esc(node.path) + '">' + esc(node.type) + '</span>' + copy(node.path) + '</div>';
	}
	// Leaves first, then folders by name: a list's entries follow its [key=*].
	const kids = [...node.kids].sort((a, b) => (a[1].kids.size > 0) - (b[1].kids.size > 0) || (a[1].kids.size > 0 && a[0].localeCompare(b[0])));
	return '<details' + (all || depth <= objectDepth ? ' open' : '') + '><summary>' + CHEVRON + labelHtml(label, mark) + copy(node.path) + '</summary><div>'
		+ kids.map(([name, kid]) => render(kid, name, all, mark, depth + 1)).join('') + '</div></details>';
}

let mark = esc; // the current search's marker
let objectDepth = 0;
function update() {
	if (!paths) {
		return;
	}
	const terms = q.value.toLowerCase().split(/\s+/).filter(Boolean);
	const hits = paths.filter((p) => terms.every((t) => show(p.path).toLowerCase().includes(t)));
	const re = terms.length && new RegExp(terms.map((t) => esc(t).replace(/[.*+?^$\{}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
	mark = (s) => re ? esc(s).replace(re, (m) => '<mark>' + m + '</mark>') : esc(s);
	tree.innerHTML = [...build(hits).kids].map(([name, kid]) => render(kid, name, terms.length > 0, mark, 1)).join('');
}

// Hovering a name or key shows its YANG description. Each row is one element, so the row's path
// is the element's; a key is a leaf of its list, e.g. .../port[port-id=*]/port-id.
const tips = new Map(); // key leaf path → description, or the spans waiting for it
tree.addEventListener('mouseover', (e) => {
	const span = e.target.closest('[data-tip]');
	if (!span || span.title) { return; }
	const path = span.closest('summary, .leaf').querySelector('.copy').dataset.path + (span.dataset.tip ? '/' + span.dataset.tip : '');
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
	const button = e.target.closest('.copy');
	if (button) {
		e.preventDefault(); // inside a summary: copy without opening or closing it
		// Tree rows copy their path in the chosen format; modal values copy their text.
		vscode.postMessage({ copy: button.dataset.text ?? show(button.dataset.path) });
		button.innerHTML = CHECK;
		setTimeout(() => { button.innerHTML = COPY; }, 1000);
		return;
	}
	const type = e.target.closest('.type');
	if (type) {
		vscode.postMessage({ describe: type.dataset.path });
	}
});
const dialog = document.getElementById('info'), body = document.getElementById('body');
dialog.querySelector('.close').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', (e) => { if (e.target === dialog) { dialog.close(); } }); // the backdrop

const row = (k, v) => v ? '<tr><td>' + k + '</td><td>' + v + '</td></tr>' : '';
// Every value is code; several (enum values, patterns, defaults) go one per line.
const code = (s, copyAs = s) => s ? '<span class="val"><code>' + esc(String(s)) + '</code><button class="icon copy" title="Copy" data-text="'
	+ esc(String(copyAs)) + '">' + COPY + '</button></span>' : '';
const list = (xs) => (xs || []).map((x) => code(x)).join('');
function typeHtml(t, extra = '') {
	return '<table>'
		+ row('Type', code(t.name + (t.base && t.base !== t.name ? ' (' + t.base + ')' : ''), t.name))
		+ row('Range', code(t.range))
		+ row('Length', code(t.length))
		+ row('Fraction digits', code(t.fractionDigits))
		+ row(t.base === 'bits' ? 'Bits' : 'Values', list(t.enums))
		+ row('Pattern', list(t.patterns))
		+ row('Refers to', code(t.leafref))
		+ row('Identity base', code(t.identity))
		+ extra + '</table>'
		+ (t.union || []).map((u) => '<div class="union">' + typeHtml(u) + '</div>').join('');
}
window.addEventListener('message', ({ data }) => {
	if (data.tip) {
		const text = data.info?.description || '';
		for (const span of tips.get(data.path) || []) { span.title = text; }
		tips.set(data.path, text);
		return;
	}
	if (data.paths) {
		paths = data.paths;
		// The object's depth: the elements all its paths share, e.g. state, port[port-id=1/1/c1/1].
		const first = split(paths[0].path);
		objectDepth = first.length - 1;
		for (const p of paths) {
			const elems = split(p.path);
			let i = 0;
			while (i < objectDepth && elems[i] === first[i]) { i++; }
			objectDepth = i;
		}
		update();
		return;
	}
	if (data.loadError) {
		tree.innerHTML = '<div class="status">No state paths: ' + esc(data.loadError) + '</div>';
		return;
	}
	const name = data.path.match(/[^/]+$/)[0];
	body.innerHTML = '<h3>' + esc(name) + '</h3><div class="path">' + esc(data.path) + '</div>'
		+ (data.error ? '<p>' + esc(data.error) + '</p>'
			: (data.info.description ? '<p>' + esc(data.info.description) + '</p>' : '')
			+ typeHtml(data.info.type, row('Units', code(data.info.units)) + row('Default', list(data.info.default))));
	if (!dialog.open) { dialog.showModal(); }
});

let timer;
select.addEventListener('change', () => {
	vscode.setState({ mode: select.value });
	if (q.value.trim()) {
		update(); // the matches depend on the format
		return;
	}
	for (const el of tree.querySelectorAll('.label')) {
		el.innerHTML = paint(el.dataset.label, mark);
	}
});
q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(update, 120); });
`;
