/**
 * ggrep - like the built-in `grep` tool, but backed by `git grep`.
 *
 * `git grep` is often much faster than ripgrep for repo-wide searches in
 * large git repositories, since it can use the index and avoids re-walking
 * ignored directories on every call.
 *
 * Falls back with a clear error if the search path isn't inside a git
 * working tree (use the built-in `grep` tool there instead).
 */

import { stat } from "node:fs/promises";
import { resolve as resolvePath } from "node:path";
import { type ExtensionAPI, truncateHead, truncateLine } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

const DEFAULT_LIMIT = 100;

const ggrepSchema = Type.Object({
	pattern: Type.String({ description: "Search pattern (regex, or literal string if literal=true)" }),
	path: Type.Optional(
		Type.String({ description: "Directory or file to search in (default: current directory)" }),
	),
	glob: Type.Optional(
		Type.String({ description: "Filter files by glob pattern, e.g. '*.ts' or '**/*.spec.ts'" }),
	),
	ignoreCase: Type.Optional(Type.Boolean({ description: "Case-insensitive search (default: false)" })),
	literal: Type.Optional(
		Type.Boolean({ description: "Treat pattern as a literal string instead of regex (default: false)" }),
	),
	context: Type.Optional(
		Type.Number({ description: "Number of lines to show before and after each match" }),
	),
	limit: Type.Optional(Type.Number({ description: "Maximum number of matches to return (default: 100)" })),
});

function buildGrepFlags(ignoreCase: boolean | undefined, literal: boolean | undefined, context: number | undefined): string[] {
	const flags: string[] = [];
	if (ignoreCase) flags.push("-i");
	flags.push(literal ? "-F" : "-E");
	if (context !== undefined) flags.push("-C", String(context));
	return flags;
}

export default function ggrepExtension(pi: ExtensionAPI) {
	pi.registerTool({
		name: "ggrep",
		label: "ggrep",
		description:
			"Search file contents for a pattern using `git grep` (faster than ripgrep-based grep on large repos). " +
			"Only works inside a git working tree; respects .gitignore. Output limited to 100 matches or 50KB.",
		parameters: ggrepSchema,

		async execute(_toolCallId, params, signal, _onUpdate, ctx) {
			const { pattern, path, glob, ignoreCase, literal, context, limit } = params;
			const cwd = ctx.cwd;

			const args = ["--no-pager", "grep", "-n", "-I", "--untracked", ...buildGrepFlags(ignoreCase, literal, context)];
			args.push("-e", pattern);

			const pathspecs: string[] = [];
			if (path) pathspecs.push(path);
			if (glob) pathspecs.push(`:(glob)${glob}`);
			if (pathspecs.length > 0) args.push("--", ...pathspecs);

			// ponytail: pi.exec never rejects and buffers all output, so a missing git reads as
			// "No matches found." and huge outputs aren't capped; back to execFile + maxBuffer if either bites.
			let result = await pi.exec("git", args, { cwd, signal });

			// git grep exits 1 when there are no matches; >1 is a real error, including
			// running outside a git working tree ("fatal: not a git repository ...").
			if (result.code > 1) {
				const stderr = result.stderr.trim();
				const text = /not a git repository/i.test(stderr)
					? `ggrep: '${cwd}' is not inside a git working tree. Use the regular grep tool instead.`
					: `ggrep: ${stderr || "git grep failed"}`;
				throw new Error(text);
			}

			// ripgrep (and the built-in grep tool) always searches an explicitly named
			// *file* even if it's gitignored. `git grep` normally won't, so retry with
			// --no-index (scoped to just that file) when the given path is a single
			// file and the normal search found nothing. --no-index does a raw
			// filesystem walk with no ignore filtering, so this is intentionally NOT
			// done for directories (could be slow/unbounded on a large ignored tree,
			// e.g. node_modules or a build output directory) - directories keep
			// normal gitignore-respecting behavior, matching ripgrep's own semantics.
			if (result.code === 1 && path && !glob) {
				const isFile = await stat(resolvePath(cwd, path))
					.then((s) => s.isFile())
					.catch(() => false);
				if (isFile) {
					const noIndexArgs = ["--no-pager", "grep", "--no-index", "-n", "-I", ...buildGrepFlags(ignoreCase, literal, context)];
					noIndexArgs.push("-e", pattern, "--", path);
					const retry = await pi.exec("git", noIndexArgs, { cwd, signal });
					if (retry.code <= 1 && retry.stdout.trim().length > 0) {
						result = retry;
					}
				}
			}

			// An abort kills git, and pi.exec then resolves with code 0 and partial stdout.
			if (result.killed) throw new Error("ggrep: aborted");

			const rawLines = result.stdout.replace(/\n+$/, "").split("\n").filter((l) => l.length > 0);
			if (rawLines.length === 0) {
				return {
					content: [{ type: "text" as const, text: "No matches found." }],
					details: {},
				};
			}

			const maxLines = limit ?? DEFAULT_LIMIT;
			const truncatedByLimit = rawLines.length > maxLines;
			const lines = rawLines.slice(0, maxLines).map((line) => truncateLine(line).text);
			const truncation = truncateHead(lines.join("\n"), { maxLines });
			let output = truncation.content;
			const truncatedBySize = truncation.truncatedBy === "bytes";

			const notices: string[] = [];
			if (truncatedByLimit) notices.push(`showing first ${maxLines} of ${rawLines.length} matches`);
			if (truncatedBySize) notices.push("truncated to 50KB");
			if (notices.length > 0) output += `\n\n[${notices.join(". ")}]`;

			return {
				content: [{ type: "text" as const, text: output }],
				details: {},
			};
		},
	});
}
