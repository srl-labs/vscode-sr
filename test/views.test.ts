// The views on a small model: a VPRN on a LAG, with an interface into a VPLS that uses two SDPs.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import pkg from '../package.json';
import { guess } from '../src/detect';
import type { Model, Ref } from '../src/model';
import { atLine, refTo } from '../src/views/access';
import type { Board, Item } from '../src/views/board';
import type { Cards } from '../src/views/cards';
import { flowAt, flows } from '../src/views/flow';
import { chart, toDrawio, toSvg } from '../src/views/flowchart';
import { COPIES, enabled, inventory, menus, search, type InventoryNode } from '../src/views/inventory';
import { overview } from '../src/views/overview';
import { isIn, ports, prefix, simulate } from '../src/views/simulate';

const up = (line: number) => ({ state: 'up' as const, range: { line, endLine: line + 1 } });
const port = { card: '1', mda: '1/1', isConnector: false };
const service = { evpn: [], ipvpn: [], variants: [] };

const model: Model = {
	nos: 'sros', format: 'brace', modelled: true,
	system: { range: { line: 1, endLine: 3 }, name: { value: 'PE 1', line: 2 }, users: [], aaaServers: [], access: [], snmpCommunities: [], ntpServers: [] },
	cards: { 1: { type: 'iom-1', ...up(4) } },
	xioms: {},
	mdas: { '1/1': { card: '1', slot: '1', type: 'me6-100gb-qsfp28', ...up(6) } },
	ports: { '1/1/c1/1': { ...port, ...up(8) }, '1/1/c2/1': { ...port, ...up(10), state: 'down' } },
	lags: { 'lag-1': { ports: ['1/1/c1/1'], ...up(12) } },
	pxcs: {},
	routers: { Base: { range: { line: 14, endLine: 25 } } },
	services: {
		red: { ...service, name: 'red', type: 'vprn', serviceId: '100', ...up(30) },
		bridge: { ...service, name: 'bridge', type: 'vpls', serviceId: '20', ...up(40) },
		'mirror-dest red': { ...service, name: 'red', type: 'mirror-dest', serviceId: '700', ...up(50) },
	},
	interfaces: {
		'Base/system': { router: 'Base', type: 'interface', name: 'system', addresses: ['10.0.0.1/32'], ...up(15) },
		'red/to-ce': { service: 'red', type: 'interface', name: 'to-ce', addresses: [], ...up(32) },
		'red/irb': { service: 'red', type: 'interface', name: 'irb', addresses: [], vpls: 'bridge', ...up(36) },
	},
	saps: {
		'lag-1:100': { service: 'red', interface: 'red/to-ce', lag: 'lag-1', encap: '100', ...up(33) },
		'1/1/c2/1:20': { service: 'bridge', port: '1/1/c2/1', encap: '20', ...up(42) },
	},
	sdps: { 10: { farEnd: '10.0.0.2', deliveryType: 'mpls', lsps: [], ...up(60) } },
	sdpBindings: {
		'bridge/10:20': { service: 'bridge', type: 'spoke-sdp', sdp: '10', vcId: '20', ...up(44) },
		'bridge/11:20': { service: 'bridge', type: 'spoke-sdp', sdp: '11', vcId: '20', ...up(46) },
	},
	bgpGroups: {}, bgpNeighbors: {},
	protocols: {
		'Base/isis 0': { router: 'Base', type: 'isis', instance: '0', settings: [], sections: [{ part: 'interface system', type: 'interface', name: 'system', settings: [], sections: [], range: { line: 20, endLine: 21 } }], range: { line: 18, endLine: 22 } },
	},
	locators: {}, usidBlocks: {},
	policies: {
		out: {
			type: 'policy-statement', name: 'out', range: { line: 70, endLine: 78 },
			entries: [{ part: 'entry 10', name: '10', conditions: [{ path: ['prefix-list'], operator: '=', value: 'lo', line: 72, targets: [refTo('lists', 'prefix-list lo')] }], actions: [], verb: 'accept', outcome: 'accept', range: { line: 71, endLine: 74 } }],
			defaultAction: { part: 'default-action', name: '', conditions: [], actions: [], outcome: 'none', range: { line: 70, endLine: 78 } },
		},
	},
	filters: {},
	lists: { 'prefix-list lo': { type: 'prefix-list', name: 'lo', section: 'policies', members: [{ value: '10.0.0.0/24', lengths: 'longer', line: 81 }], range: { line: 80, endLine: 82 } } },
	qos: {}, others: {},
	references: [
		{ from: refTo('protocols', 'Base/isis 0'), path: [{ type: 'router', name: 'Base' }, { type: 'isis', name: '0' }], via: 'export', to: refTo('policies', 'out'), range: { line: 18, endLine: 22 } },
		{ from: refTo('protocols', 'Base/isis 0', 'interface system'), path: [{ type: 'router', name: 'Base' }, { type: 'isis', name: '0' }, { type: 'interface', name: 'system' }], to: refTo('interfaces', 'Base/system'), range: { line: 20, endLine: 21 } },
		{ from: refTo('policies', 'out', 'entry 10'), path: [{ type: 'policy-options' }, { type: 'policy-statement', name: 'out' }, { type: 'entry', name: '10' }], to: refTo('lists', 'prefix-list lo'), range: { line: 71, endLine: 74 } },
	],
	undefined: [],
	lines: [{ line: 4 }, { line: 33, of: refTo('saps', 'lag-1:100') }, { line: 60, of: refTo('sdps', '10') }, { line: 71, of: refTo('policies', 'out', 'entry 10') }],
};

const tab = <T extends Board | Cards>(model: Model, id: string) => overview(model).find((t) => t.id === id) as T;

const tree = (nodes: InventoryNode[], depth = 0): string =>
	nodes.map((n) => `${'  '.repeat(depth)}${n.label}${n.state ? ` [${n.state}]` : ''}${n.detail ? ` (${n.detail})` : ''}\n${tree(n.children ?? [], depth + 1)}`).join('');

/** The groups of each column with their rows, as `title [status] (facts)`, and the links. */
function drawn(board: Board): string {
	const names = new Map<string, string>();
	const row = (item: Item, depth: number): string => {
		names.set(item.id, item.title);
		return `${'  '.repeat(depth)}${item.title}${item.status ? ` [${item.status}]` : ''}${item.facts ? ` (${item.facts})` : ''}\n${(item.children ?? []).map((c) => row(c, depth + 1)).join('')}`;
	};
	const groups = board.columns.flatMap((c, n) => c.groups.map((g) => `${n} ${g.title}\n${g.items.map((i) => row(i, 1)).join('')}`));
	return groups.join('') + board.links.map((l) => `${names.get(l.from)} > ${names.get(l.to)}\n`).join('');
}

test('a search finds what is told of a thing, and shows what that is in', () => {
	const look = (text: string) => search(inventory(model), text);
	assert.equal(tree(look('10.0.0.2')), `Services
  VPLS
    20: bridge [up]
      SDPs
        10:20 (Spoke) [up]
  SDPs
    10 (MPLS) [up]
`);
	assert.equal(tree(look('MIRROR  red')), 'Services\n  Mirror\n    700: red [up]\n');
	assert.ok(look('bridge').at(-1)?.open);
	assert.deepEqual(look('nothing'), []);
	assert.equal(tree(look(' ')), tree(inventory(model)));
});

test('what is disabled can be left out', () => {
	const label = (of: InventoryNode[]): string[] => of.flatMap((node) => [node.label, ...label(node.children ?? [])]);
	assert.ok(label(inventory(model)).includes('1/1/c2/1') && !label(enabled(inventory(model))).includes('1/1/c2/1'));
});

test('links are told from what they lead to', () => {
	const all = (of: InventoryNode[]): InventoryNode[] => of.flatMap((node) => [node, ...all(node.children ?? [])]);
	const links = all(inventory(model)).filter((node) => node.link).map((node) => node.label);
	assert.deepEqual(links, ['1/1/c1/1', 'SAP lag-1:100', 'VPLS 20: bridge', '1/1/c2/1:20', '10:20 (Spoke)', '11:20 (Spoke)']);
});

test('the hovers have all addresses, the far end of a binding and the prefix of a block', () => {
	const nodes = inventory({
		...model,
		interfaces: { ...model.interfaces, 'Base/system': { ...model.interfaces['Base/system'], addresses: ['10.0.0.1/32', '2001:db8::1/128'] } },
		locators: { u1: { router: 'Base', name: 'u1', microSegment: true, block: 'b1', ...up(1) } },
		usidBlocks: { b1: { router: 'Base', prefix: 'fc00::/32', ...up(2) } },
	});
	const all = (of: InventoryNode[]): InventoryNode[] => of.flatMap((node) => [node, ...all(node.children ?? [])]);
	const attr = (id: string, name: string) => all(nodes).find((node) => node.attrs?.id === id)?.attrs?.[name];
	assert.equal(attr('system', 'address'), '10.0.0.1/32, 2001:db8::1/128');
	assert.equal(attr('10:20', 'far-end'), '10.0.0.2');
	assert.equal(attr('11:20', 'far-end'), undefined);
	assert.equal(attr('u1', 'block'), 'b1');
	assert.equal(attr('u1', 'block-prefix'), 'fc00::/32');
});

test('SRv6 has its names, and the prefixes are in the hovers', () => {
	const prefixed = (name: string, microSegment: boolean, prefix?: string) => ({ router: 'Base', name, microSegment, prefix, ...up(1) });
	const srv6 = inventory({
		...model,
		locators: { main: prefixed('main', false, '2001:db8:a::/64'), umain: prefixed('umain', true) },
		usidBlocks: { b1: { router: 'Base', prefix: 'fc00::/32', ...up(2) } },
	}).find((node) => node.label === 'SRv6');
	assert.deepEqual(srv6?.children?.map(({ label, children }) => [label, children?.map((node) => [node.label, node.attrs?.['ip-prefix']])]), [
		['Locators', [['main', '2001:db8:a::/64'], ['umain', undefined]]], ['Blocks', [['b1', 'fc00::/32']]],
	]);
});

test('a PXC has the port that it takes and its sides, in the tree and on the canvas', () => {
	const side = { pxc: '1', isConnector: false };
	const looped: Model = {
		...model, cards: {}, mdas: {}, lags: {}, routers: {}, services: {}, interfaces: {}, saps: {}, sdps: {}, sdpBindings: {},
		ports: { 'pxc-1.a': { ...side, ...up(1) }, 'pxc-1.b': { ...side, ...up(2) }, 'pxc-7.a': { ...side, pxc: '7', ...up(3) } },
		pxcs: { 1: { port: '1/1/c4/1', ...up(4) }, 2: { ...up(5), state: 'down' } },
	};
	const [pxcs] = inventory(looped);
	assert.equal(drawn(tab(looped, 'topology')), `0 PXC
  pxc 1 [up] (port 1/1/c4/1)
    pxc-1.a [up]
    pxc-1.b [up]
  pxc 2 [down]
  pxc 7 [undefined]
    pxc-7.a [up]
`);
	assert.equal(pxcs.label, 'PXCs');
	assert.deepEqual(pxcs.children?.map((pxc) => [pxc.label, pxc.line, pxc.children?.map((port) => [port.label, port.line])]), [
		['PXC 1', 4, [['1/1/c4/1', 4], ['pxc-1.a', 1], ['pxc-1.b', 2]]],
		['PXC 2', 5, []],
		['PXC 7', undefined, [['pxc-7.a', 3]]],
	]);
});

test('every Copy of the SR Tree has its command and its menu item', () => {
	const menu = new Set(pkg.contributes.menus['webview/context'].map((item) => `${item.command} ${item.when}`));
	for (const label of COPIES) {
		const command = `srSyntax.tree.copy${label.replaceAll(' ', '')}`;
		assert.ok(pkg.contributes.commands.some((c) => c.command === command && c.title === `Copy ${label}`), command);
		assert.ok(menu.has(`${command} (webviewId == 'srInventory' || webviewId == 'srCanvas') && srCopy${label.replaceAll(' ', '')}`), command);
	}
});

test('the canvas finds the SR Tree\'s menu of a thing', () => {
	const found = menus(model);
	assert.deepEqual(found.get('ports:1/1/c1/1'), { srLabel: '1/1/c1/1', srGo: true, srLine: 8, srCopyName: '1/1/c1/1' }); // the port, not the LAG's link to it
	assert.deepEqual(found.get('saps:lag-1:100'), { srLabel: 'SAP lag-1:100', srGo: true, srLine: 33, srLinked: true, srTo: 12, srCopyPort: 'lag-1', srCopyVLAN: '100', srCopyName: 'lag-1:100' });
	assert.equal(found.get('interfaces:Base/system')?.srCopyIPv4Address, '10.0.0.1/32');
});

test('a link goes to what it links to, when the config has that', () => {
	const links = (nodes: InventoryNode[]): Array<[string, number | undefined, number | undefined]> =>
		nodes.flatMap((node) => [...(node.link ? [[node.label, node.line, node.to] as [string, number | undefined, number | undefined]] : []), ...links(node.children ?? [])]);
	assert.deepEqual(links(inventory(model)), [
		['1/1/c1/1', 8, undefined], // a LAG's port is the port itself
		['SAP lag-1:100', 33, 12],
		['VPLS 20: bridge', 40, undefined],
		['1/1/c2/1:20', 42, 10],
		['10:20 (Spoke)', 44, 60],
		['11:20 (Spoke)', 46, undefined], // there is no SDP 11
	]);
});

test('the tree has the hardware, the routers and the services', () => {
	assert.equal(tree(inventory(model)), `Hardware
  Card 1: iom-1 [up]
    MDA 1: me6-100gb-qsfp28 [up]
      1/1/c1/1 [up]
      1/1/c2/1 [down]
LAGs
  LAG 1 [up]
    1/1/c1/1 [up]
Routing Instances
  Base
    Interfaces
      system [up]
Services
  VPRN
    100: red [up]
      Interfaces
        to-ce [up]
          SAP lag-1:100 [up]
        irb [up]
          VPLS 20: bridge [up]
  VPLS
    20: bridge [up]
      SAPs
        1/1/c2/1:20 [up]
      SDPs
        10:20 (Spoke) [up]
        11:20 (Spoke) [up]
  Mirror
    700: red [up]
  SDPs
    10 (MPLS) [up]
`);
});

test('services are between their ports and their tunnels', () => {
	assert.equal(drawn(tab(model, 'topology')), `0 LAG
  lag-1 [up]
    1/1/c1/1 [up]
0 MDA 1/1
  1/1/c2/1 [down]
1 Routers
  Base
    system [up] (10.0.0.1/32)
1 VPRN
  red [up] (100)
    to-ce [up] (sap lag-1:100)
    irb [up]
      bridge [up] (20)
        sap 1/1/c2/1:20 [up]
        spoke-sdp 10:20 [up]
        spoke-sdp 11:20 [up]
2 SDP
  sdp 10 [up] (to 10.0.0.2 · mpls)
  sdp 11 [undefined]
lag-1 > to-ce
1/1/c2/1 > sap 1/1/c2/1:20
spoke-sdp 10:20 > sdp 10
spoke-sdp 11:20 > sdp 11
`);
});

test('interfaces run protocols that use policies', () => {
	assert.equal(drawn(tab(model, 'routing')), `0 router Base
  system [up] (10.0.0.1/32)
0 vprn red
  to-ce [up]
  irb [up]
1 router Base
  isis 0 (1 interface)
    interface system
2 policy-statement
  out
isis 0 > out
system > interface system
`);
});

test('policies are between what applies them and their lists', () => {
	assert.equal(drawn(tab(model, 'policies')), `0 router Base
  isis 0 (export)
1 policy-statement
  out (1 entry)
    entry 10 (prefix-list = lo → accept)
2 prefix-list
  lo (10.0.0.0/24 longer)
    10.0.0.0/24 longer
isis 0 > out
entry 10 > lo
`);
});

test('a line has a row, or that of what it is in', () => {
	const topology = tab<Board>(model, 'topology');
	assert.equal(topology.rowOf(atLine(model, 34)), '1:interfaces:red/to-ce');
	assert.equal(topology.rowOf(atLine(model, 0)), undefined);
	// Not what every object has.
	assert.equal(topology.rowOf(refTo('services', 'constructor')), undefined);
});

test('the system is cards and a lab node', () => {
	const system = tab<Cards>(model, 'system');
	assert.equal(system.cards[0].children![0].value, 'PE 1');
	assert.equal(system.clab!.chassis, 'sr-1');
	assert.equal(system.clab!.nodes[0].yaml, 'pe-1:\n  kind: nokia_srsim\n  type: sr-1\n  components:\n    - mda:\n        - slot: 1\n          type: me6-100gb-qsfp28\n');
});

test('a policy is a flow', () => {
	const [flow] = flows(model);
	assert.deepEqual([flow.title, flow.steps[0].conditions[0].targets[0].contents, flow.fallback.title], ['policy-statement out', '10.0.0.0/24 and longer', 'no entry matched']);
	assert.deepEqual(flowAt(model, 72), { flow: flow.id, step: 'entry 10' });
});

test('a flow exports as SVG and as draw.io, with the shapes and arrows of the flowchart', () => {
	const [flow] = flows(model);
	const { shapes, arrows } = chart(flow);
	const count = (text: string, part: string) => text.split(part).length - 1;
	const questions = shapes.filter((s) => s.kind === 'question').length;
	const svg = toSvg(flow);
	assert.equal(count(svg, '<polygon'), questions);
	assert.ok(svg.includes('<title>policy-statement out</title>'));
	const drawio = toDrawio(flow);
	assert.equal(count(drawio, 'style="rhombus;'), questions);
	assert.equal(count(drawio, 'edge="1"'), arrows.length);
});

test('a route runs to where it ends', () => {
	const run = (input: Record<string, string>) => simulate(model, refTo('policies', 'out'), input);
	assert.deepEqual(run({ prefix: '10.0.0.1/32' }), { matched: [true], end: 0 });
	assert.deepEqual(run({ prefix: '10.0.0.0/16' }), { matched: [false], end: 1 });
	assert.deepEqual(run({}), { matched: [null], why: 'needs the prefix' });
	assert.equal(simulate(model, refTo('policies', 'none'), {}), undefined);
});

test('prefixes hold addresses', () => {
	const within = (a: string, b: string) => isIn(prefix(a)!, prefix(b)!);
	assert.ok(within('10.0.0.1', '10.0.0.0/24') && within('10.0.0.1', '0.0.0.0/0') && within('2001:db8::1', '2001:db8::/32'));
	assert.ok(!within('10.0.1.1', '10.0.0.0/24') && !within('10.0.0.0/16', '10.0.0.0/24') && !within('::1', '0.0.0.0/0'));
	assert.deepEqual(['10.0.0.0/33', 'ten', '1::2::3', '1:2:3', '10.0.0.0/'].map(prefix), Array(5).fill(undefined));
});

test('ports are ranges', () => {
	const all = [['=', '22'], ['port', 'eq 22'], ['<', '1024'], ['>', '1023'], ['range', '1 5'], ['value', '1..5'], ['value', 'ssh'], ['<=', '1024'], ['>=', '1024']];
	assert.deepEqual(all.map(([sign, value]) => ports(sign, value)), [[22, 22], [22, 22], [0, 1023], [1024, 65535], [1, 5], [1, 5], undefined, [0, 1024], [1024, 65535]]);
});

test('things on one line of a flat config have menus of their own', () => {
	const flat: Model = {
		...model, format: 'flat',
		services: { red: { ...model.services.red, ...up(1) } },
		interfaces: { 'red/a': { ...model.interfaces['red/to-ce'], name: 'a', ...up(1) } },
		saps: { '1/1/c1/1:5': { service: 'red', interface: 'red/a', port: '1/1/c1/1', encap: '5', ...up(1) } },
	};
	const found = menus(flat);
	assert.deepEqual(['services:red', 'interfaces:red/a', 'saps:1/1/c1/1:5'].map((ref) => found.get(ref)?.srCopyName), ['red', 'a', '1/1/c1/1:5']);
	const rows = (items: Item[]): Item[] => items.flatMap((item) => [item, ...rows(item.children ?? [])]);
	const drawnRows = rows(tab<Board>(flat, 'topology').columns.flatMap((c) => c.groups.flatMap((g) => g.items)));
	assert.deepEqual(['red', 'a'].map((title) => found.get(drawnRows.find((row) => row.title === title)!.ref!)?.srCopyName), ['red', 'a']);
});

/** Runs an input through one entry that accepts what its condition takes. */
function accepts(kind: 'policies' | 'filters', path: string[], operator: string, value: string, targets: Ref[], input: Record<string, string>, nos: Model['nos'] = 'sros') {
	const { out } = model.policies;
	const set = { ...out, entries: [{ ...out.entries[0], conditions: [{ path, operator, value, line: 1, targets }] }] };
	const list = model.lists['prefix-list lo'];
	const lists = { ...model.lists, 'prefix-list b': { ...list, name: 'b', members: [{ value: '20.0.0.0/8', line: 1 }] } };
	const { matched, why } = simulate({ ...model, nos, lists, [kind]: { out: set } }, refTo(kind, 'out'), input)!;
	return why ?? matched[0];
}

test('a packet is held against ranges of ports', () => {
	const port = (path: string[], operator: string, value: string, dport: string) => accepts('filters', path, operator, value, [], { dport });
	assert.deepEqual(['3', '6'].map((dport) => port(['dst-port'], '=', '1..5', dport)), [true, false]);
	assert.deepEqual(['1023', '2000'].map((dport) => port(['transport', 'destination-port'], '>=', '1024', dport)), [false, true]);
	// The name of a list is no port.
	assert.equal(port(['dst-port', 'port-list'], '=', '100', '3'), 'cannot simulate dst-port port-list');
});

test('a route is held against all the lists of a condition, and not against those of a neighbor', () => {
	const [lo, b] = [refTo('lists', 'prefix-list lo'), refTo('lists', 'prefix-list b')];
	const route = (path: string[], targets: Ref[], prefix: string) => accepts('policies', path, '=', 'lo b', targets, { prefix });
	assert.deepEqual(['10.0.0.0/24', '20.0.0.0/8', '30.0.0.0/8'].map((prefix) => route(['prefix-list'], [lo, b], prefix)), [true, true, false]);
	assert.equal(route(['prefix-list'], [lo, refTo('lists', 'prefix-list c')], '20.0.0.0/8'), 'prefix-list c is not in the config');
	assert.equal(route(['neighbor', 'prefix-list'], [lo], '10.0.0.0/24'), 'cannot simulate neighbor prefix-list');
	assert.equal(route(['prefix', 'prefix-set'], [lo], '10.0.0.0/24'), true);
});

test('files are taken for configs by how they start', () => {
	const of = (name: string, text: string, language = 'plaintext') => guess(language, name, () => text);
	assert.deepEqual([of('a.cfg', 'system {\n', 'properties'), of('a.cfg', 'configure\n', 'properties')], ['srlinux', 'sros']);
	assert.deepEqual([of('a.txt', '# TiMOS-C-26.7.R1\n'), of('a.conf', 'configure {\n'), of('a.conf', 'set / system\n'), of('a.txt', 'network-instance default {\n')], ['sros', 'sros', 'srlinux', 'srlinux']);
	for (const [name, text] of [['router.conf', 'system {\n'], ['named.conf', 'acl trusted {\n'], ['dhcpcd.conf', 'interface eth0 {\n'], ['notes.txt', 'configure the switch first\n']]) {
		assert.equal(of(name, text), undefined, name);
	}
	assert.equal(of('a.txt', 'configure {\n', 'markdown'), undefined);
});

test('a packet is held against protocols by number, and against masks', () => {
	const protocol = (value: string, given: string) => accepts('filters', ['protocol'], '=', value, [], { protocol: given });
	assert.deepEqual([protocol('tcp-udp', 'tcp'), protocol('tcp-udp', '17'), protocol('tcp-udp', 'icmp')], [true, true, false]);
	assert.deepEqual([protocol('icmp6', '58'), protocol('89', 'ospf'), protocol('6', 'udp')], [true, true, false]);
	assert.equal(protocol('tcp', 'constructor'), 'does not know the protocol constructor');
	const route = (given: string) => accepts('policies', ['protocol'], '=', 'direct bgp', [], { protocol: given });
	assert.deepEqual([route('bgp'), route('static')], [true, false]);

	const from = (nos: Model['nos'], value: string, src: string) => accepts('filters', ['src-ip', 'address'], '=', value, [], { src }, nos);
	assert.deepEqual(['10.0.0.5', '10.0.1.5'].map((src) => from('sros', '10.0.0.0 mask 255.255.255.0', src)), [true, false]);
	assert.deepEqual(['10.0.0.5', '10.0.1.5'].map((src) => from('sros', '10.0.0.0 255.255.255.0', src)), [true, false]);
	assert.deepEqual(['10.0.0.5', '10.0.1.5'].map((src) => from('srlinux', '10.0.0.0 mask 0.0.0.255', src)), [true, false]);
	assert.deepEqual(['2001:db8::5', '2001:db9::5'].map((src) => from('srlinux', '2001:db8:: mask ::ffff', src)), [true, false]);
	assert.equal(from('sros', '10.0.0.0/24', '10.0.0.5'), true);
});

test('a prefix that a list excludes is not in it', () => {
	const members = [{ value: '10.0.0.0/8', line: 1 }, { value: '10.1.0.0/16', exclude: true, line: 2 }];
	const target = refTo('lists', 'match-list ip-prefix-list x');
	const range = { line: 1, endLine: 2 };
	const entry = { part: 'entry 10', name: '10', conditions: [{ path: ['src-ip', 'ip-prefix-list'], operator: '=' as const, value: 'x', line: 1, targets: [target] }], actions: [], verb: 'accept', outcome: 'accept' as const, range };
	const filtered: Model = {
		...model,
		lists: { [target.key]: { type: 'match-list ip-prefix-list', name: 'x', section: 'filters', members, range } },
		filters: { f: { type: 'ip-filter', name: 'f', range, entries: [entry], defaultAction: { ...entry, part: 'default-action', conditions: [], verb: 'drop', outcome: 'reject' } } },
	};
	const end = (src: string) => simulate(filtered, refTo('filters', 'f'), { src })?.end;
	assert.deepEqual(['10.2.0.1', '10.1.0.1', '11.0.0.1'].map(end), [0, 1, 1]);
});
