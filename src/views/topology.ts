// The topology: ports on the left, the services and the routers on them in the middle, and on the
// right the peers and the tunnels that those talk to.

import type { Interface, Model, SdpBinding, Sap, Service } from '../model';
import { get, inOrder, ownerOf, refTo } from './access';
import { BoardMaker, status, type Board, type GroupKind, type Item } from './board';
import { count, dots, label, told } from './text';

const SERVICES: Array<[type: string, title: string, kind: GroupKind]> = [
	['vprn', 'VPRN', 'l3'], ['ies', 'IES', 'l3'],
	['vpls', 'VPLS', 'l2'], ['epipe', 'Epipe', 'l2'], ['ipipe', 'Ipipe', 'l2'],
];

const EVPN = { mpls: 'EVPN-MPLS', vxlan: 'EVPN-VXLAN', srv6: 'EVPN-SRv6' };

/** The things of a collection by something that they name. */
function by<T>(things: Array<[string, T]>, key: (thing: T) => string | undefined): Map<string, Array<[string, T]>> {
	const out = new Map<string, Array<[string, T]>>();
	for (const entry of things) {
		const at = key(entry[1]);
		if (at !== undefined) {
			out.set(at, [...(out.get(at) ?? []), entry]);
		}
	}
	return out;
}

class Topology {
	readonly board: BoardMaker;
	private readonly interfaces: Map<string, Array<[string, Interface]>>;
	private readonly saps: Map<string, Array<[string, Sap]>>;
	private readonly bindings: Map<string, Array<[string, SdpBinding]>>;
	/** The services that are drawn in another. */
	private readonly nested = new Set<string>();

	constructor(private readonly model: Model) {
		this.board = new BoardMaker(model, 'topology', 'Topology', ['Ports', 'Services & routing', 'Peers & tunnels']);
		this.interfaces = by(inOrder(model.interfaces), (i) => i.parent ?? ownerOf(i));
		this.saps = by(inOrder(model.saps), (sap) => sap.interface ?? sap.service);
		this.bindings = by(inOrder(model.sdpBindings), (bind) => bind.interface ?? ownerOf(bind));
	}

	draw(): Board | undefined {
		this.ports();
		this.tunnels();
		for (const [key, router] of inOrder(this.model.routers)) {
			const item = this.board.row(1, refTo('routers', key), key, router, { facts: dots(told('AS', router.autonomousSystem), router.routerId) });
			this.board.put(this.board.group(1, 'router', 'Routers', { kind: 'router' }), item);
			this.inside(item, key);
			this.peers(item, key, router.autonomousSystem);
		}
		// What routes comes first: it has the bridges that its interfaces are in.
		const services = inOrder(this.model.services);
		for (const [type, title, kind] of SERVICES) {
			for (const [key, service] of services.filter(([, s]) => s.type === type)) {
				if (!this.nested.has(key)) {
					this.board.put(this.board.group(1, type, title, { kind }), this.service(key, service));
				}
			}
		}
		return this.board.finish();
	}

	/** The LAGs with their members, and the other ports by what they are on. A connector only carries its ports, which are what is used. */
	private ports(): void {
		const { ports, lags } = this.model;
		const bundled = new Set(Object.values(lags).flatMap((lag) => lag.ports));
		inOrder(this.model.pxcs).forEach(([key]) => this.pxc(key));
		for (const [key, lag] of inOrder(lags)) {
			const item = this.board.row(0, refTo('lags', key), key, lag);
			for (const name of lag.ports) {
				const port = get(ports, name);
				this.board.inside(item, port ? this.board.row(0, refTo('ports', name), name, port) : this.board.ghost(0, refTo('ports', name), name));
			}
			this.board.put(this.board.group(0, 'lag', 'LAG', { kind: 'lag' }), item);
		}
		for (const [key, port] of inOrder(ports)) {
			if (port.isConnector || bundled.has(key)) {
				continue;
			}
			if (port.pxc !== undefined) {
				this.board.inside(this.pxc(port.pxc), this.board.row(0, refTo('ports', key), key, port));
				continue;
			}
			const group = port.mda === undefined
				? this.board.group(0, 'ports', 'Ports', { kind: 'port' })
				: this.board.group(0, `mda${port.mda}`, `MDA ${port.mda}`, { kind: 'mda', facts: get(this.model.mdas, port.mda)?.type });
			this.board.put(group, this.board.row(0, refTo('ports', key), key, port));
		}
	}

	/** A PXC, with the port that it takes beside its title and its sides inside it, as in the SR Tree. */
	private pxc(key: string): Item {
		const pxc = get(this.model.pxcs, key);
		const item = this.board.row(0, refTo('pxcs', key), `pxc ${key}`, pxc, pxc ? { facts: told('port', pxc.port) } : { status: 'undefined' });
		this.board.put(this.board.group(0, 'pxc', 'PXC', { kind: 'pxc' }), item);
		return item;
	}

	/** The row of the port or the LAG that something is on. */
	private on({ port, lag }: { port?: string; lag?: string }): Item | undefined {
		const key = lag ?? port;
		if (key === undefined) {
			return undefined;
		}
		const ref = refTo(lag === undefined ? 'ports' : 'lags', key);
		const found = this.board.find(ref);
		if (found) {
			return found;
		}
		const ghost = this.board.ghost(0, ref, key);
		this.board.put(this.board.group(0, 'undefined', 'Referred to'), ghost);
		return ghost;
	}

	private tunnels(): void {
		for (const [key, sdp] of inOrder(this.model.sdps)) {
			const item = this.sdp(key);
			item.facts = dots(told('to', sdp.farEnd), sdp.deliveryType);
			for (const lsp of sdp.lsps) {
				this.board.inside(item, this.board.row(2, refTo('sdps', key, lsp.part), label(lsp), lsp));
			}
		}
	}

	private sdp(key: string): Item {
		const sdp = get(this.model.sdps, key);
		const item = this.board.row(2, refTo('sdps', key), `sdp ${key}`, sdp, sdp ? {} : { status: 'undefined' });
		this.board.put(this.board.group(2, 'sdp', 'SDP', { kind: 'tunnel' }), item);
		return item;
	}

	private service(key: string, service: Service): Item {
		const evpn = service.evpn.map((over) => EVPN[over]).join(', ') || (service.variants.includes('r-vpls') && 'R-VPLS');
		const facts = dots(
			service.serviceId, told('RD', service.routeDistinguisher), told('EVI', service.evi),
			told('AS', service.autonomousSystem), service.routerId, evpn,
		);
		const item = this.board.row(1, refTo('services', key), service.name, service, { facts });
		this.inside(item, key);
		this.peers(item, key, service.autonomousSystem);
		return item;
	}

	/** Puts the interfaces, the SAPs and the SDPs of something in its row, each linked to what it is on. */
	private inside(item: Item, key: string): void {
		for (const [name, inner] of this.interfaces.get(key) ?? []) {
			this.board.inside(item, this.interface(name, inner));
		}
		for (const [name, sap] of get(this.model.interfaces, key) ? [] : this.saps.get(key) ?? []) {
			const row = this.board.row(1, refTo('saps', name), `sap ${name}`, sap);
			this.board.link(this.on(sap), row);
			this.board.inside(item, row);
		}
		for (const [name, bind] of this.bindings.get(key) ?? []) {
			const row = this.board.row(1, refTo('sdpBindings', name), `${bind.type} ${[bind.sdp, bind.vcId].filter(Boolean).join(':')}`, bind);
			this.board.link(row, this.sdp(bind.sdp));
			this.board.inside(item, row);
		}
	}

	private interface(key: string, inner: Interface): Item {
		const ref = refTo('interfaces', key);
		const saps = this.saps.get(key) ?? [];
		const at = saps.length ? `sap ${saps.map(([name]) => name).join(', ')}` : inner.port ?? inner.lag;
		const row = this.board.row(1, ref, inner.name, inner, {
			facts: dots(at, inner.addresses[0]),
			status: status(inner, ...saps.map(([, sap]) => sap)),
		});
		for (const [name, sap] of saps) {
			this.board.stands(row, refTo('saps', name));
			this.board.link(this.on(sap), row);
		}
		this.board.link(this.on(inner), row);
		this.inside(row, key);
		// The VPLS that it routes for.
		const bridge = inner.vpls;
		const service = get(this.model.services, bridge);
		if (bridge !== undefined && service && !this.nested.has(bridge)) {
			this.nested.add(bridge);
			this.board.inside(row, this.service(bridge, service));
		}
		return row;
	}

	/** The BGP groups of a router or a service with their neighbors. */
	private peers(item: Item, key: string, localAs: string | undefined): void {
		const bgp = get(this.model.protocols, `${key}/bgp`);
		for (const [name, group] of inOrder(this.model.bgpGroups).filter(([, g]) => ownerOf(g) === key)) {
			const neighbors = inOrder(this.model.bgpNeighbors).filter(([, n]) => n.group === name);
			const peerAs = group.peerAs ?? neighbors.find(([, n]) => n.peerAs)?.[1].peerAs ?? localAs;
			const row = this.board.row(2, refTo('bgpGroups', name), group.name, group, { status: status(group, bgp), facts: dots(told('AS', peerAs), count(neighbors.length, 'peer')) });
			for (const [address, neighbor] of neighbors) {
				this.board.inside(row, this.board.row(2, refTo('bgpNeighbors', address), neighbor.address, neighbor));
			}
			this.board.put(this.board.group(2, `bgp:${key}`, 'BGP', { owner: get(this.model.services, key)?.name ?? key }), row);
			this.board.link(item, row);
		}
	}
}

export const topology = (model: Model): Board | undefined => new Topology(model).draw();
