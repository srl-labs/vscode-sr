// Bundles the SR Canvas webview (React) into out/webview/canvas.{js,css}.
// The extension host itself is compiled by tsc.
import * as esbuild from 'esbuild';

const watch = process.argv.includes('--watch');

const options = {
	entryPoints: { canvas: 'webview/main.tsx' },
	outdir: 'out/webview',
	bundle: true,
	format: 'iife',
	platform: 'browser',
	target: 'es2022',
	jsx: 'automatic',
	minify: !watch,
	sourcemap: watch ? 'inline' : false,
	define: { 'process.env.NODE_ENV': watch ? '"development"' : '"production"' },
	logLevel: 'info',
};

if (watch) {
	const ctx = await esbuild.context(options);
	await ctx.watch();
} else {
	await esbuild.build(options);
}
