// Tells SR OS and SR Linux configs from other files by how they start.

/** The files that are looked into: as VS Code opens them when nothing claims them. */
const LANGUAGES = new Set(['properties', 'plaintext']);

/** Only an SR OS config has these: the saved-config banner, `configure` (MD-CLI or classic), classic `exit all`. */
const SROS = /^(# TiMOS-|\/?configure(\s*\{|\s*$| [a-z])|exit all\s*$)/m;

/** An SR Linux config: a version directive, flat `set /` lines, or a top-level block of its own. */
const SRLINUX = /^(# version=|set \/ |(acl|interface|network-instance|routing-policy|tunnel-interface|qos|platform|system)\b.*\{\s*$)/m;

/** The same for files of any kind, as .conf and .txt: Junos has `system {` too, and a note may start with `configure the`. */
const SURELY_SROS = /^(# TiMOS-|\/?configure\s*\{|\/configure [a-z]|exit all\s*$)/m;
const SURELY_SRLINUX = /^(# version=|set \/ |network-instance\b.*\{\s*$)/m;

/** What a file looks to be. `head` gives its first lines. */
export function guess(languageId: string, fileName: string, head: () => string): 'sros' | 'srlinux' | undefined {
	const extension = /\.(cfg|conf|txt)$/i.exec(fileName)?.[1].toLowerCase();
	if (!extension || !LANGUAGES.has(languageId)) {
		return undefined;
	}
	const [sros, srlinux] = extension === 'cfg' ? [SROS, SRLINUX] : [SURELY_SROS, SURELY_SRLINUX];
	const text = head();
	return sros.test(text) ? 'sros' : srlinux.test(text) ? 'srlinux' : undefined;
}
