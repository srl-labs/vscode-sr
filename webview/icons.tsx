// The SR Tree's own icons (assets/icons), bundled as text and drawn in the theme's colour.

import type { GroupKind } from '../src/views/board';
import cog from '../assets/icons/cog-light.svg';
import l2 from '../assets/icons/l2-light.svg';
import l3 from '../assets/icons/l3-light.svg';
import lag from '../assets/icons/lag-light.svg';
import mda from '../assets/icons/mda-light.svg';
import port from '../assets/icons/port-light.svg';
import pxc from '../assets/icons/pxc-light.svg';
import sdp from '../assets/icons/sdp-light.svg';

/** The icon for what is in a group, as the SR Tree has it. */
const KIND_ICONS: Record<GroupKind, string> = { pxc, port, lag, mda, router: cog, l2, l3, tunnel: sdp };

export function Icon({ kind }: { kind: GroupKind }) {
	return <span className="icon" aria-hidden="true" dangerouslySetInnerHTML={{ __html: KIND_ICONS[kind].replaceAll('#424242', 'currentColor') }} />;
}

/** The codicon chevron (as in the state paths tree), turned down when open. */
export function Chevron({ open }: { open?: boolean }) {
	return (
		<svg className={`chevron ${open ? 'open' : ''}`} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
			<path d="M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z" />
		</svg>
	);
}

/** The codicon close (x). */
/** A block of text with a cog: the row's lines in the config. The cog is the one in sysif. */
export function Stanza() {
	return (
		<svg className="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" aria-hidden="true">
			<path d="M1.5 3.5H14.5M1.5 6.5H14.5M1.5 9.5H7" />
			<path d="M10.91 9.31L10.98 7.92L13.02 7.92L13.09 9.31L13.79 9.71L15.02 9.08L16.04 10.84L14.87 11.6L14.87 12.4L16.04 13.16L15.02 14.92L13.79 14.29L13.09 14.69L13.02 16.08L10.98 16.08L10.91 14.69L10.21 14.29L8.98 14.92L7.96 13.16L9.13 12.4L9.13 11.6L7.96 10.84L8.98 9.08L10.21 9.71L10.91 9.31" />
			<circle cx="12" cy="12" r="1.3" />
		</svg>
	);
}

export function Close() {
	return (
		<svg className="icon" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
			<path d="M8 8.707l3.646 3.647.708-.707L8.707 8l3.647-3.646-.707-.708L8 7.293 4.354 3.646l-.707.708L7.293 8l-3.646 3.646.707.708L8 8.707z" />
		</svg>
	);
}

const CONTROLS = {
	add: 'M8 2.5v11M2.5 8h11',
	remove: 'M2.5 8h11',
	fit: 'M2.5 5.5v-3h3M10.5 2.5h3v3M13.5 10.5v3h-3M5.5 13.5h-3v-3',
};

/** A view control (zoom in, zoom out, fit), stroked like the icons above. */
export function Control({ name }: { name: keyof typeof CONTROLS }) {
	return (
		<svg className="icon" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1" aria-hidden="true">
			<path d={CONTROLS[name]} />
		</svg>
	);
}
