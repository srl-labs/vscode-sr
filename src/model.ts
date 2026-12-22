// What srpls answers to `srpls/model`. Made by `cargo test` in srpls: do not edit.

export type AaaServer = { 
/**
 * `radius`, `tacplus`.
 */
type: string, index: string, address?: string, port?: string, state?: State, range: Range, };

/**
 * A way to manage the router. Where the config has nothing of it, its state is the default and
 * its range that of `system`.
 */
export type Access = { 
/**
 * `grpc`, `netconf`, `snmp`, `ssh`, `telnet`, `ftp`.
 */
type: string, state: State, range: Range, 
/**
 * gRPC: the TLS profile.
 */
tlsProfile?: string, 
/**
 * gRPC: whether connections without TLS are taken.
 */
unsecured?: boolean, 
/**
 * SNMP.
 */
packetSize?: string, };

/**
 * Keyed by its owner and its name: `Base/ibgp`.
 */
export type BgpGroup = { name: string, peerAs?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, 
/**
 * Key in `routers`.
 */
router?: string, 
/**
 * Key in `services`.
 */
service?: string, };

/**
 * Keyed by its owner and its address: `Base/10.0.0.2`.
 */
export type BgpNeighbor = { address: string, 
/**
 * Key in `bgpGroups`.
 */
group?: string, peerAs?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, 
/**
 * Key in `routers`.
 */
router?: string, 
/**
 * Key in `services`.
 */
service?: string, };

export type Card = { type?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * A collection of the model, by its name there.
 */
export type Collection = "cards" | "xioms" | "mdas" | "ports" | "lags" | "pxcs" | "routers" | "services" | "interfaces" | "saps" | "sdps" | "sdpBindings" | "bgpGroups" | "bgpNeighbors" | "protocols" | "locators" | "usidBlocks" | "policies" | "filters" | "lists" | "qos" | "others";

/**
 * Something that has no type of its own here. Keyed by its type and its name.
 */
export type Definition = { 
/**
 * The keywords that lead to it: `sap-ingress`, `subscriber-mgmt sla-profile`.
 */
type: string, name: string, settings: Array<Setting>, sections: Array<Section>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * An entry of a policy or a filter. When all its conditions hold, its actions apply in order, and
 * it ends or goes on to the next.
 */
export type Entry = { 
/**
 * What tells it from the others: `entry 10`.
 */
part: string, 
/**
 * Its key. Empty for the default action.
 */
name: string, 
/**
 * An entry without any takes everything.
 */
conditions: Array<Term>, actions: Array<Term>, 
/**
 * The action that says how it ends, as it is written.
 */
verb?: string, outcome: Outcome, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * What is in a router or a service with an address, or is bound to it. Keyed by its owner and its
 * name: `red/to-ce`.
 */
export type Interface = { 
/**
 * `interface`, `subscriber-interface`, `group-interface`.
 */
type: string, name: string, 
/**
 * Key in `interfaces`, of the subscriber interface that a group interface is in.
 */
parent?: string, addresses: Array<string>, 
/**
 * Key in `ports`.
 */
port?: string, 
/**
 * Key in `lags`.
 */
lag?: string, 
/**
 * The VLAN on its port: `100`, `100.10`.
 */
encap?: string, 
/**
 * Key in `services`, of the VPLS that it routes for.
 */
vpls?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, 
/**
 * Key in `routers`.
 */
router?: string, 
/**
 * Key in `services`.
 */
service?: string, };

/**
 * Keyed as a SAP names it: `lag-1`, also where the classic CLI has `lag 1`.
 */
export type Lag = { 
/**
 * The name that the classic CLI gives it beside its number.
 */
name?: string, mode?: string, encapType?: string, 
/**
 * Keys in `ports`.
 */
ports: Array<string>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * What the lines from one on are of, up to the next of these.
 */
export type LineOf = { line: number, of?: Ref, };

/**
 * What policies and filters are made of: a prefix list, a community. Keyed by its type and its
 * name: `prefix-list loopbacks`.
 */
export type List = { type: string, name: string, 
/**
 * What it is for: `policies` or `filters`.
 */
section: Collection, members: Array<Member>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * An SRv6 locator, plain or of micro-segments. Keyed by its name. When one of the other kind has the
 * name already, the key is `micro-segment-locator L1`.
 */
export type Locator = { 
/**
 * Key in `routers`.
 */
router: string, name: string, microSegment: boolean, prefix?: string, algorithm?: string, 
/**
 * Key in `usidBlocks`.
 */
block?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Keyed by card, XIOM and slot: `1/1`, `1/x1/1`.
 */
export type Mda = { 
/**
 * Key in `cards`.
 */
card: string, 
/**
 * Key in `xioms`.
 */
xiom?: string, slot: string, type?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * `10.0.0.0/24` and what is longer, a community.
 */
export type Member = { value: string, 
/**
 * The lengths that a prefix in it may have: `longer`, `24..32`.
 */
lengths?: string, 
/**
 * `true` for a `prefix-exclude`: the list does not hold what is in it. Absent for the others.
 */
exclude?: boolean, line: number, };

export type Model = { nos: "sros" | "srlinux", format: "brace" | "flat" | "classic", 
/**
 * Whether the config was read with its YANG model. Without it there are references that are
 * not known of, and of a flat config only the main things are found.
 */
modelled: boolean, system?: System, 
/**
 * The type of the switch fabric modules.
 */
sfm?: string, cards: { [key in string]: Card }, xioms: { [key in string]: Xiom }, mdas: { [key in string]: Mda }, ports: { [key in string]: Port }, lags: { [key in string]: Lag }, pxcs: { [key in string]: Pxc }, routers: { [key in string]: Router }, services: { [key in string]: Service }, interfaces: { [key in string]: Interface }, saps: { [key in string]: Sap }, sdps: { [key in string]: Sdp }, sdpBindings: { [key in string]: SdpBinding }, bgpGroups: { [key in string]: BgpGroup }, bgpNeighbors: { [key in string]: BgpNeighbor }, protocols: { [key in string]: Protocol }, locators: { [key in string]: Locator }, usidBlocks: { [key in string]: UsidBlock }, policies: { [key in string]: RuleSet }, filters: { [key in string]: RuleSet }, lists: { [key in string]: List }, 
/**
 * QoS policies and what they are made of.
 */
qos: { [key in string]: Definition }, 
/**
 * What something refers to and none of the other collections has.
 */
others: { [key in string]: Definition }, references: Array<Reference>, undefined: Array<Undefined>, lines: Array<LineOf>, };

export type NtpServer = { 
/**
 * As the config has it, which in the classic CLI may be with more than the address.
 */
address: string, prefer: boolean, state?: State, range: Range, };

/**
 * How an entry ends.
 */
export type Outcome = "accept" | "reject" | "next" | "next-policy" | "other" | "none";

export type Place = { type: string, name?: string, };

/**
 * A port, or a connector that has ports.
 */
export type Port = { 
/**
 * Key in `cards`, of the card that the name of the port tells of.
 */
card?: string, 
/**
 * Key in `xioms`.
 */
xiom?: string, 
/**
 * Key in `mdas`.
 */
mda?: string, 
/**
 * Key in `pxcs`, of the one that it is a side of: `pxc-1.a`.
 */
pxc?: string, 
/**
 * Key in `ports`, of the connector that it is a port of.
 */
connector?: string, 
/**
 * Whether it is a connector, which only carries its ports.
 */
isConnector: boolean, breakout?: string, mode?: string, encapType?: string, mtu?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Keyed by its owner and what it is: `Base/isis 0`.
 */
export type Protocol = { type: string, instance?: string, settings: Array<Setting>, 
/**
 * What is in it, less the groups and the neighbors of BGP, which have collections.
 */
sections: Array<Section>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, 
/**
 * Key in `routers`.
 */
router?: string, 
/**
 * Key in `services`.
 */
service?: string, };

/**
 * A port that is looped to itself: what goes out of `pxc-1.a` comes in at `pxc-1.b`. Keyed by its
 * number.
 */
export type Pxc = { 
/**
 * Key in `ports`, of the port that it takes.
 */
port?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Lines of the document, counted from 0, for an editor to show.
 */
export type Range = { line: number, endLine: number, };

/**
 * One thing of the model, or a part of it.
 */
export type Ref = { collection: Collection, key: string, 
/**
 * The `part` of an entry or a section in it.
 */
part?: string, };

/**
 * Something uses a policy, a filter, a list, QoS, a locator or one of `others`, or a protocol runs
 * on an interface.
 */
export type Reference = { 
/**
 * The thing that does. Absent if it is in none of the collections.
 */
from?: Ref, 
/**
 * Where in the config it does, from the top.
 */
path: Array<Place>, 
/**
 * The setting that does, unless it is the block that has the name.
 */
via?: string, to: Ref, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * A router that is no service: `Base`, `management`.
 */
export type Router = { autonomousSystem?: string, routerId?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * A routing policy or a filter.
 */
export type RuleSet = { 
/**
 * `policy-statement`, `ip-filter`, `acl-filter`.
 */
type: string, name: string, 
/**
 * The name that the classic CLI gives a filter beside its number.
 */
alias?: string, 
/**
 * In the order that they are tried in.
 */
entries: Array<Entry>, 
/**
 * What applies when no entry matched.
 */
defaultAction: Entry, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Keyed by its id: `lag-1:100`.
 */
export type Sap = { 
/**
 * Key in `services`.
 */
service: string, 
/**
 * Key in `interfaces`.
 */
interface?: string, 
/**
 * Key in `ports`.
 */
port?: string, 
/**
 * Key in `lags`.
 */
lag?: string, encap?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

export type Sdp = { farEnd?: string, 
/**
 * `gre`, `mpls`.
 */
deliveryType: string, lsps: Array<Section>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Keyed by what it is in and its id: `bridge/11:20`, `red/to-ce/11:20`.
 */
export type SdpBinding = { 
/**
 * `spoke-sdp`, `mesh-sdp`.
 */
type: string, 
/**
 * Key in `interfaces`.
 */
interface?: string, 
/**
 * Key in `sdps`.
 */
sdp: string, vcId?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, 
/**
 * Key in `routers`.
 */
router?: string, 
/**
 * Key in `services`.
 */
service?: string, };

/**
 * A block as the config has it, for what has no type of its own here.
 */
export type Section = { 
/**
 * What tells it from the others in the same thing: `interface to-p1/level 2`.
 */
part: string, type: string, 
/**
 * Absent for a container.
 */
name?: string, settings: Array<Setting>, sections: Array<Section>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * Keyed by name, also where the classic CLI keys it by number. When a router or a service of another
 * type has the name already, the key is `mirror-dest red`.
 */
export type Service = { name: string, 
/**
 * `vprn`, `vpls`, `epipe`, `ies`, `ipipe`, `mirror-dest`.
 */
type: string, serviceId?: string, customer?: string, autonomousSystem?: string, routerId?: string, routeDistinguisher?: string, evi?: string, 
/**
 * What its EVPN runs over.
 */
evpn: Array<Transport>, 
/**
 * What its IP VPN runs over.
 */
ipvpn: Array<Transport>, variants: Array<Variant>, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

export type Setting = { 
/**
 * As it is written: `mtu`, `no shutdown`.
 */
name: string, values: Array<string>, line: number, 
/**
 * The values that name something else in the config.
 */
targets: Array<Target>, };

/**
 * An SNMP community without its name, which is a secret.
 */
export type SnmpCommunity = { version?: string, access?: string, range: Range, };

export type State = "up" | "down";

export type System = { range: Range, name?: Value, contact?: Value, location?: Value, coordinates?: Value, clliCode?: Value, loginBanner?: Value, messageOfTheDay?: Value, 
/**
 * Minutes, or `none`.
 */
idleTimeout?: Value, timeZone?: Value, users: Array<User>, aaaServers: Array<AaaServer>, access: Array<Access>, snmpCommunities: Array<SnmpCommunity>, ntpServers: Array<NtpServer>, };

export type Target = { value: string, range: Range, 
/**
 * Absent if it is in none of the collections.
 */
to?: Ref, };

/**
 * A condition or an action: `protocol = tcp`.
 */
export type Term = { 
/**
 * What it is of: `src-ip`, `ip-prefix-list`.
 */
path: Array<string>, 
/**
 * `=`, `<`, `>`, `<=` or `>=`.
 */
operator: string, 
/**
 * Empty if there is nothing to say but the path.
 */
value: string, line: number, 
/**
 * The lists that the value names, in order. Empty if it names none that the config has.
 */
targets: Array<Ref>, };

export type Transport = "mpls" | "vxlan" | "srv6";

/**
 * What a key of `policies`, `filters`, `lists` or `qos` stands for that is not there.
 */
export type Undefined = { to: Ref, type: string, name: string, };

export type User = { name: string, 
/**
 * `console`, `netconf`, `grpc`.
 */
access: Array<string>, profiles: Array<string>, state?: State, range: Range, };

export type UsidBlock = { 
/**
 * Key in `routers`.
 */
router: string, prefix?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };

/**
 * A setting that is known by what it is.
 */
export type Value = { value: string, line: number, };

export type Variant = "b-vpls" | "i-vpls" | "m-vpls" | "r-vpls";

/**
 * Keyed by card and slot: `1/x1`.
 */
export type Xiom = { 
/**
 * Key in `cards`.
 */
card: string, slot: string, type?: string, description?: string, 
/**
 * The admin state: as configured, or else the default. Absent if it has none.
 */
state?: State, 
/**
 * Its config path, `/configure port 1/1/c1/1`. Absent in a classic config.
 */
configPath?: string, range: Range, };
