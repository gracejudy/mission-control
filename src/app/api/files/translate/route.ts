/**
 * English → Korean translation for the File Browser preview (한/영 toggle).
 *
 * Engine: ~/bin/llm_call.py `chat()` (shared LLM helper; providers from
 * ~/.config/judy/secrets.json → llm.providers, currently served by OpenRouter
 * gpt-4o-mini). Document text is sent to that external provider — decided by
 * the user on 2026-11-28 over the local Ollama option (too slow: ~6 tok/s).
 *
 * llm_call.py has a fixed 30s HTTP timeout, so documents are split into
 * ~1500-char chunks at blank lines outside code fences and translated with
 * limited parallelism. Results are cached in memory by content hash.
 */
import { NextRequest, NextResponse } from 'next/server';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import os from 'os';
import path from 'path';
import { logActivity } from '@/lib/activities-db';

const LLM_HELPER_DIR = process.env.LLM_HELPER_DIR || path.join(os.homedir(), 'bin');
const PYTHON = process.env.LLM_PYTHON || '/usr/bin/python3';
const MAX_CHARS = 200_000;
const CHUNK_CHARS = 1500;
const CONCURRENCY = 6;
const CACHE_LIMIT = 50;

const cache = new Map<string, string>();

const SYSTEM_PROMPT = [
  'You translate documents into Korean.',
  'Translate English prose into natural, concise Korean.',
  'Keep the Markdown structure exactly: heading levels, list markers, tables, blockquotes, line breaks.',
  'Do not translate code blocks, inline code, file paths, URLs, command names, identifiers, or YAML/JSON keys.',
  'Text that is already Korean stays as it is.',
  'Output only the translated text — no preamble, no explanation, no surrounding code fence.',
].join(' ');

const PY_SNIPPET = `
import sys, json
sys.path.insert(0, sys.argv[1])
from llm_call import chat
d = json.load(sys.stdin)
print(json.dumps({"text": chat(d["messages"], max_tokens=d["max_tokens"], temperature=0.2)}))
`;

/** Split at blank lines that are not inside a fenced code block. */
function splitChunks(text: string): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current: string[] = [];
  let size = 0;
  let inFence = false;
  for (const line of lines) {
    if (/^\s*(```|~~~)/.test(line)) inFence = !inFence;
    if (!inFence && line.trim() === '' && size >= CHUNK_CHARS) {
      chunks.push(current.join('\n'));
      current = [];
      size = 0;
    }
    current.push(line);
    size += line.length + 1;
  }
  if (current.length) chunks.push(current.join('\n'));
  return chunks;
}

function callLlm(chunk: string, index: number, total: number): Promise<string> {
  const user = total > 1 ? `(Part ${index + 1} of ${total} of one document.)\n\n${chunk}` : chunk;
  const payload = JSON.stringify({
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: user },
    ],
    max_tokens: 4000,
  });
  return new Promise((resolve, reject) => {
    const child = spawn(PYTHON, ['-c', PY_SNIPPET, LLM_HELPER_DIR], { stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        const last = err.trim().split('\n').pop() || `exit ${code}`;
        return reject(new Error(last));
      }
      try {
        resolve(JSON.parse(out).text as string);
      } catch {
        reject(new Error('Unexpected translator output'));
      }
    });
    child.stdin.end(payload);
  });
}

/** Drop a code fence the model wrapped around the whole answer. */
function unwrapFence(original: string, translated: string): string {
  const t = translated.trim();
  if (!original.trim().startsWith('```') && /^```[\w-]*\n[\s\S]*\n```$/.test(t)) {
    return t.replace(/^```[\w-]*\n/, '').replace(/\n```$/, '');
  }
  return translated;
}

async function translate(text: string): Promise<string> {
  const chunks = splitChunks(text);
  const results: string[] = new Array(chunks.length);
  let next = 0;
  const worker = async () => {
    while (next < chunks.length) {
      const i = next++;
      if (!chunks[i].trim()) {
        results[i] = chunks[i];
        continue;
      }
      results[i] = unwrapFence(chunks[i], await callLlm(chunks[i], i, chunks.length));
    }
  };
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, worker));
  return results.join('\n');
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { content, workspace, path: filePath } = body as {
      content?: string;
      workspace?: string;
      path?: string;
    };

    if (typeof content !== 'string' || !content.trim()) {
      return NextResponse.json({ error: 'Nothing to translate' }, { status: 400 });
    }
    if (content.length > MAX_CHARS) {
      return NextResponse.json(
        { error: `Document too long to translate (${content.length.toLocaleString()} chars, max ${MAX_CHARS.toLocaleString()})` },
        { status: 413 },
      );
    }

    const key = createHash('sha256').update(content).digest('hex');
    const cached = cache.get(key);
    if (cached !== undefined) {
      return NextResponse.json({ translation: cached, cached: true });
    }

    const started = Date.now();
    const translation = await translate(content);

    cache.set(key, translation);
    if (cache.size > CACHE_LIMIT) cache.delete(cache.keys().next().value as string);

    logActivity('file_read', `Translated to Korean via llm_call: ${filePath || '(unsaved text)'}`, 'success', {
      duration_ms: Date.now() - started,
      metadata: { workspace, filePath, chars: content.length },
    });

    return NextResponse.json({ translation, cached: false });
  } catch (error) {
    console.error('[translate] Error:', error);
    const message = error instanceof Error ? error.message : 'Translation failed';
    return NextResponse.json({ error: `Translation failed: ${message}` }, { status: 502 });
  }
}
