// What a webview shows when there is no config to draw.

import type { Notice } from '../src/canvas/protocol';
import { post } from './host';

const NOTICES: Record<Notice, [string, string]> = {
	loading: ['Reading the config…', ''],
	'no-server': ['Language server not running', 'See the srpls output, or run "SR Syntax: Restart Language Server".'],
	'old-server': ['srpls needs an update', ''],
	'no-model': ['Waiting for the YANG model', ''],
	closed: ['The config is closed', 'Open the file again to draw it.'],
	empty: ['No config', ''],
};

export function NoticeView({ notice, detail }: { notice: Notice; detail?: string }) {
	const [title, text] = NOTICES[notice];
	return (
		<div className="notice">
			<div className="notice-title">{notice === 'loading' && <span className="spinner" />}{title}</div>
			{text && <p>{text}</p>}
			{detail && <p className="detail">{detail}</p>}
			{notice !== 'loading' && <button onClick={() => post({ type: 'refresh' })}>Try again</button>}
		</div>
	);
}
