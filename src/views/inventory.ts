// The SR Tree: the hardware, LAGs, routers and services of an SR OS config, in folders.

import type { Collection, Interface, Model, Port, SdpBinding, Service } from '../model';
import { get, inOrder, ownerOf, refId, refTo } from './access';
import { dots } from './text';

export interface InventoryNode {
	label: string;
	ref?: string; // the refId of the thing that it is the row of; not for links to things that have a row elsewhere
	line?: number; // not for folders, nor for hardware that only port ids tell of
	open?: boolean; // whether something in it was found
	path?: string; // its config path, if it has one
	detail?: string;
	kind?: string; // what it is, for its icon: card, port, sap, folder-l3, ...
	state?: 'up' | 'down'; // admin state, when known
	link?: boolean; // whether it stands for something that has a row of its own elsewhere, or is on it, as a SAP on its port
	to?: number; // for a link, the line of what it links to, if the config has that
	attrs?: Record<string, string | undefined>; // its id, and settings to tell of it
	children?: InventoryNode[];
}

interface Thing {
	description?: string;
	state?: 'up' | 'down';
	configPath?: string;
	range: { line: number };
}

const TRANSPORT = { mpls: 'MPLS', vxlan: 'VXLAN', srv6: 'SRv6' };

function flavour({ evpn, ipvpn, variants }: Service): string | undefined {
	return [...evpn.map((over) => `EVPN-${TRANSPORT[over]}`), ...ipvpn.map((over) => `IPVPN-${TRANSPORT[over]}`), ...variants.map((v) => v.toUpperCase())].join(', ') || undefined;
}

/** Where a thing is in the config. */
const place = (thing: Thing | undefined) => ({ line: thing?.range.line, path: thing?.configPath });

/** A row for a thing. `what` says more of it, after its id. */
function row(kind: string, title: string, id: string, what: string | undefined, thing: Thing | undefined, attrs: Record<string, string | undefined> = {}): InventoryNode {
	const full: Record<string, string | undefined> = { id, title: `${title} ${id}`.trim(), description: thing?.description, ...attrs };
	return {
		label: what && what !== id ? `${id}: ${what}` : id,
		detail: dots(thing?.description, full.breakout, full.flavour),
		kind,
		state: thing?.state,
		attrs: full,
		...place(thing),
	};
}

/** Says what it is in its label, for a row among others of other kinds. */
const titled = (title: string, node: InventoryNode): InventoryNode => ({ ...node, label: `${title} ${node.label}` });

const folder = (label: string, children: InventoryNode[], kind?: string): InventoryNode[] => (children.length ? [{ label, kind, children }] : []);

class Tree {
	constructor(private readonly model: Model) {}

	/** The things of a collection that a test takes, as rows. */
	private rows<C extends Collection>(collection: C, test: (thing: Model[C][string]) => boolean, make: (key: string, thing: Model[C][string]) => InventoryNode): InventoryNode[] {
		return inOrder(this.model[collection] as { [key in string]: Model[C][string] }).filter(([, thing]) => test(thing)).map(([key, thing]) => ({ ...make(key, thing), ref: refId(refTo(collection, key)) }));
	}

	private port(key: string, port: Port | undefined, label = key): InventoryNode {
		const node = row('port', 'Port', key, undefined, port, { mode: port?.mode, 'encap-type': port?.encapType, mtu: port?.mtu, breakout: port?.breakout });
		return { ...node, label: port ? key : label };
	}

	/** The line of a port or a LAG, if the config has it. */
	private on({ port, lag }: { port?: string; lag?: string }): number | undefined {
		return (port === undefined ? get(this.model.lags, lag) : get(this.model.ports, port))?.range.line;
	}

	/** A port in what takes it, which stands for a port that the config does not have. */
	private member(key: string, by: Thing): InventoryNode {
		const port = get(this.model.ports, key);
		return { ...this.port(key, port), ...place(port ?? by), link: true };
	}

	/** The cards, and apart from them the PXCs, with what is in them, and each port in what its id says, also if the config does not have that. */
	private hardware(): { cards: InventoryNode[]; pxcs: InventoryNode[] } {
		const { cards, xioms, mdas, ports, pxcs } = this.model;
		const out: InventoryNode[] = [];
		const looped: InventoryNode[] = [];
		const made = new Map<string, InventoryNode>();
		const slot = (collection: Collection, key: string, parent: InventoryNode[], make: () => InventoryNode): InventoryNode[] => {
			const ref = refId(refTo(collection, key));
			let node = made.get(ref);
			if (!node) {
				node = { ...make(), ref };
				made.set(ref, node);
				parent.push(node);
			}
			return (node.children ??= []);
		};
		const card = (key: string) => slot('cards', key, out, () => {
			const of = get(cards, key);
			return titled('Card', row('card', 'Card', key, of?.type, of, { 'card-type': of?.type }));
		});
		const xiom = (key: string) => slot('xioms', key, card(key.split('/')[0]), () => {
			const of = get(xioms, key);
			return titled('XIOM', row('xiom', 'XIOM', key.split('/')[1], of?.type, of, { 'xiom-type': of?.type }));
		});
		const mda = (key: string) => {
			const around = key.split('/').slice(0, -1).join('/');
			return slot('mdas', key, around.includes('/') ? xiom(around) : card(around), () => {
				const of = get(mdas, key);
				return titled('MDA', row('mda', 'MDA', key.split('/').at(-1)!, of?.type, of, { 'mda-type': of?.type }));
			});
		};
		const pxc = (key: string) => slot('pxcs', key, looped, () => {
			const of = get(pxcs, key);
			const children = of?.port === undefined ? [] : [this.member(of.port, of)];
			return { ...titled('PXC', row('pxc', 'PXC', key, undefined, of, { port: of?.port })), children };
		});
		inOrder(cards).forEach(([key]) => card(key));
		[...inOrder(mdas).map(([key]) => [key, mda] as const), ...inOrder(xioms).map(([key]) => [key, xiom] as const)].forEach(([key, make]) => make(key));
		inOrder(pxcs).forEach(([key]) => pxc(key));
		const into = (key: string, port: Port): InventoryNode[] => {
			if (port.pxc !== undefined) {
				return pxc(port.pxc);
			}
			const connector = get(ports, port.connector);
			const on = port.mda !== undefined && key.split('/').length > 2 ? mda(port.mda) : out;
			return connector ? slot('ports', port.connector!, on, () => this.port(port.connector!, connector)) : on;
		};
		for (const [key, port] of inOrder(ports)) {
			slot('ports', key, into(key, port), () => this.port(key, port));
		}
		return { cards: out, pxcs: looped };
	}

	private saps(test: (sap: Model['saps'][string]) => boolean): InventoryNode[] {
		return this.rows('saps', test, (key, sap) => ({ ...row('sap', 'SAP', key, undefined, sap, { port: sap.port ?? sap.lag, vlan: sap.encap }), link: true, to: this.on(sap) }));
	}

	private bindings(test: (bind: SdpBinding) => boolean): InventoryNode[] {
		return this.rows('sdpBindings', test, (_, bind) => {
			const spoke = bind.type === 'spoke-sdp';
			return { ...row(bind.type, spoke ? 'Spoke-SDP' : 'Mesh-SDP', bind.vcId ? `${bind.sdp}:${bind.vcId}` : bind.sdp, undefined, bind, { 'far-end': get(this.model.sdps, bind.sdp)?.farEnd }), link: true, to: get(this.model.sdps, bind.sdp)?.range.line };
		});
	}

	/** An interface with what it is on and what is in it. */
	private interface(key: string, inner: Interface): InventoryNode {
		const title = { 'subscriber-interface': 'Subscriber Interface', 'group-interface': 'Group Interface' }[inner.type] ?? 'Interface';
		const on = inner.port ?? inner.lag;
		const written = on && (inner.encap ? `${on}:${inner.encap}` : on);
		const service = get(this.model.services, inner.vpls);
		const children = [
			...(on !== undefined && inner.port === undefined ? [{ ...row('port', 'Port', written!, undefined, undefined), ...place(inner), link: true, to: this.on(inner) }] : []),
			...(inner.port !== undefined ? [{ ...place(inner), ...this.defined(this.port(inner.port, get(this.model.ports, inner.port), written)), link: true }] : []),
			...(inner.vpls === undefined ? [] : [{ ...titled('VPLS', service ? this.name(service) : { ...row('vpls', 'VPLS', inner.vpls, undefined, undefined), ...place(inner) }), link: true }]),
			...this.saps((sap) => sap.interface === key).map((sap) => titled('SAP', sap)),
			...this.bindings((bind) => bind.interface === key).map((bind) => titled(bind.kind === 'spoke-sdp' ? 'Spoke-SDP' : 'Mesh-SDP', bind)),
			...this.rows('interfaces', (i) => i.parent === key, (name, i) => titled('Group Interface', this.interface(name, i))),
		];
		return { ...row(inner.type, title, inner.name, undefined, inner, { address: inner.addresses.join(', ') || undefined, port: written }), children };
	}

	/** Without what is not known, so that it does not hide what is. */
	private defined(node: InventoryNode): InventoryNode {
		return node.line === undefined ? { label: node.label, kind: node.kind, attrs: node.attrs } : node;
	}

	private name(service: Service): InventoryNode {
		const title = { vprn: 'VPRN', vpls: 'VPLS', epipe: 'Epipe', ies: 'IES', ipipe: 'Ipipe', 'mirror-dest': 'Mirror' }[service.type] ?? service.type;
		return row(service.type, title, service.serviceId ?? service.name, service.name, service, {
			name: service.name, customer: service.customer, flavour: flavour(service), evi: service.evi,
			'autonomous-system': service.autonomousSystem, 'router-id': service.routerId, 'route-distinguisher': service.routeDistinguisher,
		});
	}

	/** What is in a router or a service, in folders. */
	private contents(key: string): InventoryNode[] {
		const bound = this.bindings((bind) => ownerOf(bind) === key && bind.interface === undefined);
		return [
			...folder('Interfaces', this.rows('interfaces', (i) => ownerOf(i) === key && i.type === 'interface' && !i.parent, (name, i) => this.interface(name, i))),
			...folder('Subscriber Interfaces', this.rows('interfaces', (i) => ownerOf(i) === key && i.type === 'subscriber-interface', (name, i) => this.interface(name, i))),
			...folder('SAPs', this.saps((sap) => sap.service === key && sap.interface === undefined), 'folder-sap'),
			...folder('SDPs', bound.map((bind) => ({ ...bind, label: `${bind.label} (${bind.kind === 'spoke-sdp' ? 'Spoke' : 'Mesh'})` })), 'folder-sdp'),
		];
	}

	private services(type: string): InventoryNode[] {
		return this.rows('services', (s) => s.type === type, (key, s) => ({ ...this.name(s), children: this.contents(key) }));
	}

	draw(): InventoryNode[] {
		const { model } = this;
		const { cards, pxcs } = this.hardware();
		const sdps = this.rows('sdps', () => true, (key, sdp) => {
			const node = row('sdp', 'SDP', key, undefined, sdp, { 'far-end': sdp.farEnd, 'delivery-type': sdp.deliveryType });
			return { ...node, label: `${key} (${sdp.deliveryType.toUpperCase()})` };
		});
		const locators = this.rows('locators', () => true, (_, l) =>
			row(l.microSegment ? 'micro-segment-locator' : 'locator', l.microSegment ? 'uSID Locator' : 'Locator', l.name, undefined, l, { 'ip-prefix': l.prefix, algorithm: l.algorithm, block: l.block, 'block-prefix': get(model.usidBlocks, l.block)?.prefix }));
		const blocks = this.rows('usidBlocks', () => true, (key, block) => row('block', 'uSID Block', key, undefined, block, { 'ip-prefix': block.prefix }));
		return [
			...folder('Hardware', cards),
			...folder('PXCs', pxcs),
			...folder('LAGs', this.rows('lags', () => true, (key, lag) => ({
				...titled('LAG', row('lag', 'LAG', key.replace(/^lag-/, ''), lag.name, lag, { id: key, mode: lag.mode, 'encap-type': lag.encapType })),
				children: lag.ports.map((port) => this.member(port, lag)),
			}))),
			...folder('Routing Instances', this.rows('routers', () => true, (key, router) => ({ ...row('router', 'Router', key, undefined, router, { 'autonomous-system': router.autonomousSystem, 'router-id': router.routerId }), children: this.contents(key) })), 'folder-routers'),
			...folder('SRv6', [
				...folder('Locators', locators),
				...folder('Blocks', blocks),
			]),
			...folder('Services', [
				...folder('VPRN', this.services('vprn'), 'folder-l3'),
				...folder('VPLS', this.services('vpls'), 'folder-l2'),
				...folder('IES', this.services('ies'), 'folder-l3'),
				...folder('Epipe', this.services('epipe'), 'folder-l2'),
				...folder('Ipipe', this.services('ipipe'), 'folder-l2'),
				...folder('Mirror', this.services('mirror-dest'), 'folder-mirror'),
				...folder('SDPs', sdps, 'folder-sdp'),
			]),
		];
	}
}

export const inventory = (model: Model): InventoryNode[] => new Tree(model).draw();

/** What a row's context menu copies, as `Copy <label>`: srSyntax.tree.copy<label without spaces> in package.json. */
export const COPIES = [
	'Name', 'IPv4 Address', 'IPv6 Address', 'Description', 'Type', 'Port', 'VLAN', 'Breakout', 'Prefix', 'Block', 'Block Prefix', 'Far End',
	'Delivery Type', 'Customer', 'Router ID', 'AS', 'RD', 'EVI', 'Mode', 'Encapsulation', 'MTU', 'Algorithm', 'Config Path',
];

/** The context key that holds what `Copy <label>` copies; package.json's menus show the item while it is set. */
export const copyKey = (label: string) => `srCopy${label.replaceAll(' ', '')}`;

/** Without what is disabled, and without the folders that this leaves empty. */
export function enabled(nodes: InventoryNode[]): InventoryNode[] {
	return nodes.map((node) => ({ ...node, children: node.children && enabled(node.children) }))
		.filter((node) => node.state !== 'down' && (node.line !== undefined || node.children?.length));
}

/** The nodes that have every word of a text in what is told of them, with all that is in them, and what those are in. */
export function search(nodes: InventoryNode[], text: string): InventoryNode[] {
	const words = text.toLowerCase().split(/\s+/).filter(Boolean);
	const within = (of: InventoryNode[]): InventoryNode[] => of.flatMap((node) => {
		const told = [node.label, node.detail, ...Object.values(node.attrs ?? {})].join('\n').toLowerCase();
		if (words.every((word) => told.includes(word))) {
			return [node];
		}
		const children = within(node.children ?? []);
		return children.length ? [{ ...node, open: true, children }] : [];
	});
	return words.length ? within(nodes) : nodes;
}

const ATTR_LABELS: Array<[string, string]> = [
	['name', 'Name'], ['card-type', 'Type'], ['mda-type', 'Type'], ['xiom-type', 'Type'],
	['description', 'Description'], ['address', 'Address'], ['port', 'Port'], ['vlan', 'VLAN'], ['far-end', 'Far End'], ['delivery-type', 'Delivery Type'], ['customer', 'Customer'],
	['breakout', 'Breakout'], ['mode', 'Mode'], ['encap-type', 'Encapsulation'], ['mtu', 'MTU'],
	['flavour', 'Type'], ['ip-prefix', 'Prefix'], ['block', 'Block'], ['block-prefix', 'Block Prefix'], ['algorithm', 'Algorithm'],
	['autonomous-system', 'AS'], ['router-id', 'Router ID'], ['route-distinguisher', 'RD'], ['evi', 'EVI'],
];

/** What is told of a row: its title, its admin state and its settings. */
export interface Details {
	title: string;
	state?: 'up' | 'down';
	rows: Array<{ label: string; value: string }>;
}

/** "MDA 2" and its known settings, a row for each value. Folders have none. */
export function details(node: InventoryNode): Details | undefined {
	const rows = ATTR_LABELS.flatMap(([key, label]): Details['rows'] => {
		const value = node.attrs?.[key];
		if (!value) {
			return [];
		}
		if (key === 'address') {
			return value.split(', ').map((ip) => ({ label: ip.includes(':') ? 'IPv6 Address' : 'IPv4 Address', value: ip }));
		}
		if (key === 'flavour') {
			return value.split(', ').map((one) => ({ label, value: one }));
		}
		return [{ label, value }];
	});
	return node.attrs && { title: node.attrs.title ?? node.label, state: node.state, rows };
}

/** A row's context menu (its data-vscode-context, see package.json's webview/context): where it goes, and what it can copy. */
export type Menu = Record<string, string | number | boolean>;

export function menu(node: InventoryNode): Menu {
	const out: Menu = { srLabel: node.label };
	const add = (label: string, value: string | undefined) => {
		const key = copyKey(label);
		if (value) {
			out[key] = typeof out[key] === 'string' ? `${out[key]}\n${value}` : value;
		}
	};
	if (node.line !== undefined) {
		Object.assign(out, { srGo: true, srLine: node.line });
	}
	if (node.to !== undefined) {
		Object.assign(out, { srLinked: true, srTo: node.to });
	}
	if (node.path !== undefined) {
		Object.assign(out, { srStatePaths: true, srPath: node.path });
	}
	const told = details(node);
	told?.rows.forEach(({ label, value }) => add(label, value));
	if (told && !out[copyKey('Name')]) {
		add('Name', node.attrs?.id);
	}
	add('Config Path', node.path);
	return out;
}

/** The menus of the SR Tree's rows by the refId of their thing, for the rows of other views (the canvas) that stand for the same things. */
export function menus(model: Model): Map<string, Menu> {
	const out = new Map<string, Menu>();
	const walk = (nodes: InventoryNode[]) => nodes.forEach((node) => {
		if (node.ref !== undefined && node.line !== undefined) {
			out.set(node.ref, menu(node));
		}
		walk(node.children ?? []);
	});
	walk(inventory(model));
	return out;
}
