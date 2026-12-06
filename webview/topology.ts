// The Topology lens: ports on the left, the services and routing instances they attach to in the
// middle, the peers and tunnels those talk to on the right. Unlike the other lenses it knows what
// the config means: that a SAP sits on a port, that an IRB joins a MAC-VRF to an IP-VRF.

import type { Block } from '../src/canvas/protocol';
import { LensBuilder, off, type Group, type Icon, type Item, type Lens } from './lens';
import { child, children, dig, dots, has, join, keyOf, leaf, type Doc } from './model';

/** `vlan 100 · 10.0.0.1/31`: what an SR Linux subinterface is about. */
function subinterfaceFacts(sub: Block | undefined): string | undefined {
	const vlan = leaf(dig(sub, 'vlan', 'encap', 'single-tagged'), 'vlan-id');
	const v4 = children(child(sub, 'ipv4'), 'address')[0]?.key;
	const v6 = children(child(sub, 'ipv6'), 'address')[0]?.key;
	return dots(
		vlan ? `vlan ${vlan}` : dig(sub, 'vlan', 'encap', 'untagged') && 'untagged',
		v4 ?? (dig(sub, 'ipv4', 'dhcp-client') ? 'dhcp' : v6 ?? (child(sub, 'ipv6') && 'ipv6')),
	) || undefined;
}

/** MD-CLI `ipv4 { primary { address 10.0.0.1 prefix-length 32 } }`, classic `address 10.0.0.1/32`. */
function srosAddress(iface: Block): string | undefined {
	const primary = dig(iface, 'ipv4', 'primary');
	const ip = leaf(primary, 'address');
	return ip ? `${ip}/${leaf(primary, 'prefix-length') ?? ''}`.replace(/\/$/, '') : leaf(iface, 'address')?.split(' ')[0];
}

/** The address of a routing-instance interface, for the Routing lens. */
export function interfaceFacts(doc: Doc): (iface: Block) => string | undefined {
	if (doc.nos === 'sros') {
		return srosAddress;
	}
	const byName = new Map(doc.roots.filter((b) => b.kw === 'interface').map((b) => [b.key ?? '', b]));
	return (bind) => {
		const [base, index] = splitDotted(bind.key ?? '');
		return subinterfaceFacts(child(byName.get(base), 'subinterface', index));
	};
}

function splitDotted(name: string): [string, string] {
	const dot = name.lastIndexOf('.');
	return dot > 0 ? [name.slice(0, dot), name.slice(dot + 1)] : [name, '0'];
}

/** BGP groups of a routing instance with their neighbors. MD-CLI and SR Linux list neighbors next to the groups, classic nests them. */
function bgpGroups(L: LensBuilder, owner: Item, name: string, bgp: Block | undefined, localAs?: string) {
	const groups = children(bgp, 'group');
	if (!groups.length) {
		return;
	}
	const flat = children(bgp, 'neighbor');
	const dynamic = children(child(bgp, 'dynamic-neighbors'), 'interface');
	const box = L.group(2, `bgp:${name}`, `BGP · ${name}`, 'router');
	for (const g of groups) {
		const neighbors = [...children(g, 'neighbor'), ...flat.filter((n) => (leaf(n, 'peer-group') ?? leaf(n, 'group')) === g.key)];
		const as = leaf(g, 'peer-as') ?? neighbors.map((n) => leaf(n, 'peer-as')).find(Boolean) ?? localAs;
		const item = L.item(`2:${keyOf(L.doc, g)}`, { title: g.key ?? '', block: g, state: off(g, bgp), meta: dots(as && `AS ${as}`, `${neighbors.length} peer${neighbors.length === 1 ? '' : 's'}`) });
		item.children = [
			...neighbors.map((n) => L.item(`2:${keyOf(L.doc, n)}`, { title: n.key ?? '', block: n, meta: leaf(n, 'description'), state: off(n) })),
			...dynamic.filter((d) => leaf(d, 'peer-group') === g.key).map((d) => L.item(`2:${keyOf(L.doc, d)}`, { title: 'dynamic', block: d, meta: `on ${d.key}` })),
		];
		box.items.push(item);
		L.link(owner.id, item.id);
	}
}

function undefinedPort(L: LensBuilder, name: string): string {
	const id = `0:undefined:${name}`;
	const ghost = L.item(id, { title: name, state: 'undefined' });
	const group = L.group(0, '0:undefined', 'Referred to');
	if (!group.items.includes(ghost)) {
		group.items.push(ghost);
	}
	return id;
}

function srlinux(doc: Doc): Lens {
	const L = new LensBuilder(doc, ['Ports', 'Services & routing', 'Peers & tunnels']);
	const ifaces = doc.roots.filter((b) => b.kw === 'interface');
	const byName = new Map(ifaces.map((b) => [b.key ?? '', b]));
	const lagOf = (b: Block | undefined) => {
		const lag = leaf(child(b, 'ethernet'), 'aggregate-id');
		return lag && byName.has(lag) ? lag : undefined;
	};
	const port = (b: Block): Item => L.item(`0:${keyOf(doc, b)}`, { title: b.key ?? '', block: b, meta: leaf(b, 'description'), state: off(b) });

	// Ports: LAGs with their members, then the rest by line card.
	const slots = new Set(ifaces.map((b) => /^ethernet-(\d+)\//.exec(b.key ?? '')?.[1]).filter(Boolean));
	for (const b of ifaces) {
		const name = b.key ?? '';
		if (/^(irb|system|lo)\d/.test(name) || lagOf(b)) {
			continue; // logical interfaces show where they are used; LAG members inside their LAG
		}
		const item = port(b);
		if (/^lag\d/.test(name)) {
			item.children = ifaces.filter((m) => lagOf(m) === name).map(port);
			L.group(0, '0:lag', 'LAG', 'lag').items.push(item);
		} else {
			const slot = /^ethernet-(\d+)\//.exec(name)?.[1];
			const [id, title] = !slot ? ['0:other', 'Management'] : slots.size > 1 ? [`0:slot${slot}`, `Line card ${slot}`] : ['0:eth', 'Ethernet'];
			L.group(0, id, title, 'port').items.push(item);
		}
	}

	// VXLAN tunnel endpoints, on the far side.
	const vxlan = new Map<string, string>();
	for (const tunnel of doc.roots.filter((b) => b.kw === 'tunnel-interface')) {
		for (const v of children(tunnel, 'vxlan-interface')) {
			const name = `${tunnel.key}.${v.key}`;
			const vni = leaf(child(v, 'ingress'), 'vni');
			const item = L.item(`2:${keyOf(doc, v)}`, { title: name, block: v, meta: dots(vni && `VNI ${vni}`, leaf(v, 'type')) });
			L.group(2, '2:vxlan', 'VXLAN', 'sdp').items.push(item);
			vxlan.set(name, item.id);
		}
	}

	// An IRB subinterface sits in a MAC-VRF and an IP-VRF at once: the MAC-VRF is drawn inside the IP-VRF, under that IRB.
	const instances = doc.roots.filter((b) => b.kw === 'network-instance');
	const typeOf = (ni: Block) => leaf(ni, 'type') ?? 'default';
	const l2Of = new Map<string, Block>();
	for (const ni of instances.filter((n) => typeOf(n) === 'mac-vrf')) {
		for (const bind of children(ni, 'interface')) {
			if (bind.key?.startsWith('irb')) {
				l2Of.set(bind.key, ni);
			}
		}
	}
	const nested = new Set<Block>();

	const instance = (ni: Block, under?: string): Item => {
		const name = ni.key ?? '';
		const protocols = child(ni, 'protocols');
		const evi = leaf(child(child(protocols, 'bgp-evpn'), 'bgp-instance'), 'evi');
		const as = leaf(child(protocols, 'bgp'), 'autonomous-system');
		const item = L.item(`1:${keyOf(doc, ni)}`, {
			title: name, block: ni, state: off(ni),
			meta: dots(under && typeOf(ni), evi && `EVI ${evi}`, as && `AS ${as}`, leaf(child(protocols, 'bgp'), 'router-id') ?? leaf(ni, 'router-id')),
		});
		item.children = [];
		for (const bind of children(ni, 'interface')) {
			const full = bind.key ?? '';
			if (full === under) {
				continue; // the IRB this MAC-VRF hangs under already says it
			}
			const [base, index] = splitDotted(full);
			const iface = byName.get(base);
			const sub = child(iface, 'subinterface', index);
			const row = L.item(`1:${keyOf(doc, bind)}`, {
				title: full, block: sub ?? bind, state: iface && !sub ? 'undefined' : off(iface, sub),
				meta: iface && !sub ? 'subinterface not configured' : subinterfaceFacts(sub),
			}, bind);
			item.children.push(row);
			if (base.startsWith('irb')) {
				const l2 = typeOf(ni) !== 'mac-vrf' ? l2Of.get(full) : undefined;
				if (l2 && !nested.has(l2)) {
					nested.add(l2);
					row.children = [instance(l2, full)];
				}
			} else if (!/^(system|lo)\d/.test(base)) {
				L.link(iface ? L.find(byName.get(lagOf(iface) ?? base)) : undefinedPort(L, base), row.id);
			}
		}
		for (const v of children(ni, 'vxlan-interface')) {
			const row = L.item(`1:${keyOf(doc, v)}`, { title: v.key ?? '', block: v, meta: L.get(vxlan.get(v.key ?? '') ?? '')?.meta?.split(' · ')[0] });
			item.children.push(row);
			L.link(row.id, vxlan.get(v.key ?? ''));
		}
		bgpGroups(L, item, name, child(protocols, 'bgp'), as);
		return item;
	};

	const KINDS: Array<[string, string, Icon]> = [['default', 'Routers', 'router'], ['ip-vrf', 'IP-VRF', 'l3'], ['mac-vrf', 'MAC-VRF', 'l2']];
	const groupFor = (ni: Block): Group => {
		const kind = KINDS.find(([type]) => type === typeOf(ni));
		return L.group(1, `1:${typeOf(ni)}`, kind?.[1] ?? typeOf(ni), kind?.[2]);
	};
	// Routed instances first, so they can take their MAC-VRFs in.
	for (const ni of instances.filter((n) => typeOf(n) !== 'mac-vrf')) {
		groupFor(ni).items.push(instance(ni));
	}
	for (const ni of instances.filter((n) => typeOf(n) === 'mac-vrf' && !nested.has(n))) {
		groupFor(ni).items.push(instance(ni));
	}
	return L.lens('topology', 'Topology');
}

/** Classic `lag 1` is MD-CLI `lag "lag-1"`, and SAPs name it that way in both. */
const lagName = (b: Block) => (b.key?.startsWith('lag-') ? b.key : `lag-${b.key}`);

function sros(doc: Doc): Lens {
	const L = new LensBuilder(doc, ['Ports', 'Services & routing', 'Peers & tunnels']);
	const ports = doc.roots.filter((b) => b.kw === 'port');
	const lags = doc.roots.filter((b) => b.kw === 'lag');
	const cards = new Map(doc.roots.filter((b) => b.kw === 'card').map((b) => [b.key ?? '', b]));
	// MD-CLI: `port 1/1/c1/1 { }` blocks. Classic: `port 1/1/c1/1` lines.
	const membersOf = (lag: Block) => [...children(lag, 'port').map((p) => p.key ?? ''), ...(lag.leaves ?? []).filter((l) => l.name === 'port').map((l) => l.value?.split(' ')[0] ?? '')];
	const bundled = new Set(lags.flatMap(membersOf));
	const byPort = new Map<string, string>(); // `1/1/c1/1` or `lag-1` → its row
	const port = (b: Block): Item => {
		const item = L.item(`0:${keyOf(doc, b)}`, { title: b.key ?? '', block: b, meta: leaf(b, 'description'), state: off(b) });
		byPort.set(b.key ?? '', item.id);
		return item;
	};

	for (const lag of lags) {
		const item = L.item(`0:${keyOf(doc, lag)}`, { title: lagName(lag), block: lag, meta: leaf(lag, 'description'), state: off(lag) });
		byPort.set(lagName(lag), item.id);
		item.children = membersOf(lag).map((id) => {
			const p = ports.find((x) => x.key === id);
			return p ? port(p) : L.item(`0:undefined:${id}`, { title: id, state: 'undefined' });
		});
		L.group(0, '0:lag', 'LAG', 'lag').items.push(item);
	}
	for (const p of ports) {
		// A connector (1/1/c1) only carries its breakout ports (1/1/c1/1), which are the ones that get used.
		if (bundled.has(p.key ?? '') || child(p, 'connector')) {
			continue;
		}
		const [card, mda] = (p.key ?? '').split('/');
		const known = /^\d+$/.test(card) && mda !== undefined;
		const type = known ? leaf(child(cards.get(card), 'mda', mda), 'mda-type') : undefined;
		L.group(0, known ? `0:mda${card}/${mda}` : '0:ports', known ? `MDA ${card}/${mda}` : 'Ports', 'port', type).items.push(port(p));
	}
	/** The row a SAP or interface sits on: `1/1/c1/1:100` → port 1/1/c1/1, `lag-1:100` → the LAG. */
	const on = (sap: string): string => byPort.get(sap.split(':')[0]) ?? undefinedPort(L, sap.split(':')[0]);

	const services = doc.roots.find((b) => b.kw === 'service');
	for (const b of children(services, 'sdp')) {
		const farEnd = leaf(child(b, 'far-end'), 'ip-address') ?? leaf(b, 'far-end')?.split(' ')[0];
		const delivery = leaf(b, 'delivery-type') ?? (has(b, 'mpls') ? 'mpls' : 'gre');
		const item = L.item(`2:${keyOf(doc, b)}`, { title: `sdp ${b.key}`, block: b, state: off(b), meta: dots(farEnd && `to ${farEnd}`, delivery) });
		item.children = children(b, 'lsp').map((l) => L.item(`2:${keyOf(doc, l)}`, { title: `lsp ${l.key}`, block: l }));
		L.group(2, '2:sdp', 'SDP', 'sdp').items.push(item);
	}
	const sdp = (bind: Block): string | undefined => {
		const id = (bind.key ?? '').split(':')[0];
		const b = child(services, 'sdp', id);
		if (b) {
			return L.find(b);
		}
		const ghost = L.item(`2:undefined:sdp ${id}`, { title: `sdp ${id}`, state: 'undefined' });
		const group = L.group(2, '2:sdp', 'SDP', 'sdp');
		if (!group.items.includes(ghost)) {
			group.items.push(ghost);
		}
		return ghost.id;
	};

	// A VPLS bound to a VPRN interface (R-VPLS) is drawn inside that VPRN, under the interface.
	const KINDS: Record<string, [string, Icon]> = { vprn: ['VPRN', 'l3'], ies: ['IES', 'l3'], vpls: ['VPLS', 'l2'], epipe: ['Epipe', 'l2'], ipipe: ['Ipipe', 'l2'] };
	const vplsByName = new Map<string, Block>();
	for (const svc of children(services, 'vpls')) {
		// MD-CLI keys a service by name; classic keys it by id and has the name as an argument.
		vplsByName.set(svc.key ?? '', svc).set(leaf(svc, 'name') ?? svc.key ?? '', svc);
	}
	const nested = new Set<Block>();

	const binding = (bind: Block): Item => {
		const row = L.item(`1:${keyOf(doc, bind)}`, { title: `${bind.kw} ${bind.key}`, block: bind, state: off(bind) });
		L.link(row.id, sdp(bind));
		return row;
	};

	const l2 = (svc: Block, under?: boolean): Item => {
		const evpn = child(svc, 'bgp-evpn');
		const item = L.item(`1:${keyOf(doc, svc)}`, {
			title: leaf(svc, 'service-id') ? svc.key ?? '' : leaf(svc, 'name') ?? svc.key ?? '', block: svc, state: off(svc),
			meta: dots(under && KINDS[svc.kw][0], leaf(svc, 'service-id') ?? svc.key, evpn && join(child(evpn, 'vxlan') ? 'EVPN-VXLAN' : 'EVPN-MPLS')),
		});
		item.children = [
			...children(svc, 'sap').map((sap) => {
				const row = L.item(`1:${keyOf(doc, sap)}`, { title: `sap ${sap.key}`, block: sap, state: off(sap) });
				L.link(on(sap.key ?? ''), row.id);
				return row;
			}),
			...[...children(svc, 'spoke-sdp'), ...children(svc, 'mesh-sdp')].map(binding),
		];
		return item;
	};

	/** The interfaces of a router, VPRN or IES: on a port, on a SAP, on a VPLS (R-VPLS) or a loopback. */
	const interfaces = (owner: Block): Item[] => children(owner, 'interface').map((iface) => {
		const onPort = leaf(iface, 'port')?.split(' ')[0];
		const saps = children(iface, 'sap');
		const vpls = vplsByName.get(child(iface, 'vpls')?.key ?? '');
		const row = L.item(`1:${keyOf(doc, iface)}`, {
			title: iface.key ?? '', block: iface, state: off(iface, ...saps),
			meta: dots(saps.length ? `sap ${saps.map((s) => s.key).join(', ')}` : onPort, srosAddress(iface)),
		}, ...saps);
		for (const at of [...saps.map((s) => s.key ?? ''), ...(onPort ? [onPort] : [])]) {
			L.link(on(at), row.id);
		}
		row.children = children(iface, 'spoke-sdp').map(binding);
		if (vpls && !nested.has(vpls)) {
			nested.add(vpls);
			row.children.push(l2(vpls, true));
		}
		return row;
	});

	for (const router of doc.roots.filter((b) => b.kw === 'router')) {
		const name = router.key ?? 'Base';
		const as = leaf(router, 'autonomous-system');
		const item = L.item(`1:${keyOf(doc, router)}`, { title: name, block: router, state: off(router), meta: dots(as && `AS ${as}`, leaf(router, 'router-id')) });
		item.children = interfaces(router);
		L.group(1, '1:router', 'Routers', 'router').items.push(item);
		bgpGroups(L, item, name, child(router, 'bgp'), as);
	}
	for (const kw of ['vprn', 'ies']) {
		for (const svc of children(services, kw)) {
			// MD-CLI keys a service by name and carries the id as a leaf; classic does the opposite.
			const name = leaf(svc, 'service-id') ? svc.key ?? '' : leaf(svc, 'name') ?? svc.key ?? '';
			const rd = leaf(dig(svc, 'bgp-ipvpn', 'mpls') ?? dig(svc, 'bgp-ipvpn', 'segment-routing-v6'), 'route-distinguisher') ?? leaf(svc, 'route-distinguisher');
			const item = L.item(`1:${keyOf(doc, svc)}`, { title: name, block: svc, state: off(svc), meta: dots(leaf(svc, 'service-id') ?? svc.key, rd && `RD ${rd}`) });
			item.children = interfaces(svc);
			L.group(1, `1:${kw}`, KINDS[kw][0], KINDS[kw][1]).items.push(item);
			bgpGroups(L, item, name, child(svc, 'bgp'), leaf(svc, 'autonomous-system'));
		}
	}
	for (const kw of ['vpls', 'epipe', 'ipipe']) {
		for (const svc of children(services, kw).filter((s) => !nested.has(s))) {
			L.group(1, `1:${kw}`, KINDS[kw][0], KINDS[kw][1]).items.push(l2(svc));
		}
	}
	return L.lens('topology', 'Topology');
}

export function topologyLens(doc: Doc): Lens {
	return doc.nos === 'sros' ? sros(doc) : srlinux(doc);
}
