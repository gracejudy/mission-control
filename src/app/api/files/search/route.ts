/**
 * Folder search for the File Browser.
 *
 * GET /api/files/search?workspace=<id>&path=<rel dir>&q=<text>&mode=name|content
 *   mode=name    → file/folder names containing q (case-insensitive)
 *   mode=content → names containing q OR file contents containing q
 *
 * Searches the given folder recursively with ripgrep. Ignore files (.gitignore)
 * are NOT honoured — this mirrors what is on disk, like Finder — but heavy
 * dependency/build folders are always skipped. Symlinks are not followed.
 */
import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import path from 'path';
import { resolveWorkspacePath } from '@/lib/hermes-workspace';

const RG = process.env.RG_PATH || '/opt/homebrew/bin/rg';
const MAX_RESULTS = 200;
const MAX_LISTED_FILES = 300_000;
const MAX_LINES_PER_FILE = 3;
const TIMEOUT_MS = 15_000;
const SNIPPET_CHARS = 160;

const EXCLUDED_DIRS = [
  'node_modules', '.git', '.next', '.venv', 'venv', '__pycache__',
  '.cache', '.turbo', '.pnpm-store', '.mypy_cache', '.pytest_cache', 'site-packages',
];

interface LineMatch {
  line: number;
  text: string;
}

interface SearchResult {
  path: string; // relative to workspace root
  name: string;
  type: 'file' | 'folder';
  nameMatch: boolean;
  matches: LineMatch[];
}

function excludeArgs(): string[] {
  // gitignore-style: "name/" with no other slash matches that directory at any depth
  return EXCLUDED_DIRS.flatMap((d) => ['-g', `!${d}/`]);
}

interface RunResult {
  lines: string[];
  truncated: boolean;
  timedOut: boolean;
}

/** Run rg and collect stdout lines; stops early once `stopAfter` returns true. */
function runRg(args: string[], cwd: string, stopAfter: (line: string) => boolean): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const child = spawn(RG, args, { cwd, stdio: ['ignore', 'pipe', 'ignore'] });
    const lines: string[] = [];
    let buffer = '';
    let truncated = false;
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGTERM');
    }, TIMEOUT_MS);

    child.stdout.on('data', (chunk: Buffer) => {
      if (truncated) return;
      buffer += chunk.toString('utf8');
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (!line) continue;
        lines.push(line);
        if (stopAfter(line)) {
          truncated = true;
          child.kill('SIGTERM');
          return;
        }
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', () => {
      clearTimeout(timer);
      if (!truncated && buffer.trim()) lines.push(buffer);
      resolve({ lines, truncated, timedOut });
    });
  });
}

function snippetAround(text: string, start: number): string {
  const clean = text.replace(/\r?\n$/, '');
  if (clean.length <= SNIPPET_CHARS) return clean;
  const from = Math.max(0, Math.min(start - 40, clean.length - SNIPPET_CHARS));
  return (from > 0 ? '…' : '') + clean.slice(from, from + SNIPPET_CHARS) + (from + SNIPPET_CHARS < clean.length ? '…' : '');
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const workspace = searchParams.get('workspace');
  const dirPath = searchParams.get('path') || '';
  const query = (searchParams.get('q') || '').trim();
  const mode = searchParams.get('mode') === 'content' ? 'content' : 'name';

  if (!query) {
    return NextResponse.json({ error: 'Missing query' }, { status: 400 });
  }

  const base = resolveWorkspacePath(workspace);
  if (!base) {
    return NextResponse.json({ error: 'Unknown workspace' }, { status: 400 });
  }
  const root = path.resolve(base);
  const searchDir = path.resolve(root, dirPath);
  if (searchDir !== root && !searchDir.startsWith(root + path.sep)) {
    return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
  }

  const needle = query.toLowerCase();
  const results = new Map<string, SearchResult>();
  const toWorkspaceRel = (relToSearchDir: string) =>
    path.relative(root, path.join(searchDir, relToSearchDir));

  // In content mode, keep half the slots for content matches so common words
  // that also appear in many file names still surface content hits.
  const nameLimit = mode === 'content' ? MAX_RESULTS / 2 : MAX_RESULTS;

  const addResult = (
    relToSearchDir: string,
    type: 'file' | 'folder',
    nameMatch: boolean,
    cap = MAX_RESULTS,
  ): SearchResult | null => {
    const rel = toWorkspaceRel(relToSearchDir);
    let entry = results.get(rel);
    if (!entry) {
      if (results.size >= cap) return null;
      entry = { path: rel, name: path.basename(rel), type, nameMatch, matches: [] };
      results.set(rel, entry);
    }
    entry.nameMatch = entry.nameMatch || nameMatch;
    return entry;
  };

  let truncated = false;
  let timedOut = false;

  try {
    // 1) Name matches (files + the folders on their paths).
    const seenDirs = new Set<string>();
    let nameHits = 0;
    let listed = 0;
    const nameRun = await runRg(
      ['--files', '--hidden', '--no-ignore', '--no-messages', ...excludeArgs(), '.'],
      searchDir,
      // Stop once enough names match, or the tree is unreasonably large.
      (line) => {
        listed++;
        if (line.toLowerCase().includes(needle)) nameHits++;
        return nameHits > MAX_RESULTS * 2 || listed > MAX_LISTED_FILES;
      },
    );
    let nameOverflow = false;
    for (const raw of nameRun.lines) {
      if (nameOverflow) break;
      const rel = raw.replace(/^\.\//, '');
      const parts = rel.split('/');
      for (let i = 1; i < parts.length; i++) {
        const dir = parts.slice(0, i).join('/');
        if (seenDirs.has(dir)) continue;
        seenDirs.add(dir);
        if (parts[i - 1].toLowerCase().includes(needle) && !addResult(dir, 'folder', true, nameLimit)) nameOverflow = true;
      }
      if (parts[parts.length - 1].toLowerCase().includes(needle) && !addResult(rel, 'file', true, nameLimit)) nameOverflow = true;
    }
    truncated = truncated || nameRun.truncated || nameOverflow;
    timedOut = timedOut || nameRun.timedOut;

    // 2) Content matches.
    if (mode === 'content' && results.size < MAX_RESULTS) {
      const contentRun = await runRg(
        [
          '--json', '--hidden', '--no-ignore', '--no-messages',
          '--fixed-strings', '--ignore-case',
          '--max-count', String(MAX_LINES_PER_FILE),
          '--max-filesize', '5M',
          ...excludeArgs(),
          '--', query, '.',
        ],
        searchDir,
        // Each matching file emits one "begin" event; stop once enough files matched.
        (() => {
          let files = 0;
          return (line: string) => line.startsWith('{"type":"begin"') && ++files >= MAX_RESULTS;
        })(),
      );
      for (const raw of contentRun.lines) {
        let evt: { type?: string; data?: { path?: { text?: string }; line_number?: number; lines?: { text?: string }; submatches?: { start: number }[] } };
        try {
          evt = JSON.parse(raw);
        } catch {
          continue;
        }
        if (evt.type !== 'match' || !evt.data?.path?.text) continue;
        const rel = evt.data.path.text.replace(/^\.\//, '');
        const entry = addResult(rel, 'file', path.basename(rel).toLowerCase().includes(needle));
        if (!entry) {
          truncated = true;
          break;
        }
        if (entry.matches.length < MAX_LINES_PER_FILE) {
          entry.matches.push({
            line: evt.data.line_number ?? 0,
            text: snippetAround(evt.data.lines?.text ?? '', evt.data.submatches?.[0]?.start ?? 0),
          });
        }
      }
      truncated = truncated || contentRun.truncated;
      timedOut = timedOut || contentRun.timedOut;
    }
  } catch (error) {
    console.error('[files/search] Error:', error);
    return NextResponse.json({ error: 'Search failed (ripgrep unavailable?)' }, { status: 500 });
  }

  const list = [...results.values()].sort((a, b) => {
    if (a.type !== b.type) return a.type === 'folder' ? -1 : 1;
    return a.path.localeCompare(b.path);
  });

  return NextResponse.json({
    results: list,
    truncated,
    timedOut,
    limit: MAX_RESULTS,
  });
}
