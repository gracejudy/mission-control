import { NextRequest, NextResponse } from 'next/server';
import { promises as fs } from 'fs';
import path from 'path';
import { logActivity } from '@/lib/activities-db';
import { resolveWorkspacePath } from '@/lib/hermes-workspace';

// Renames a folder in place (same parent directory). Moving between folders is not supported.
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { workspace, path: itemPath, newName } = body as {
      workspace?: string;
      path?: string;
      newName?: string;
    };

    if (!itemPath || typeof newName !== 'string') {
      return NextResponse.json({ error: 'Missing path or newName' }, { status: 400 });
    }

    const name = newName.trim();
    if (!name || name === '.' || name === '..' || /[\/\\\0]/.test(name)) {
      return NextResponse.json({ error: 'Invalid folder name' }, { status: 400 });
    }

    const base = resolveWorkspacePath(workspace);
    if (!base) {
      return NextResponse.json({ error: 'Unknown workspace' }, { status: 400 });
    }

    const root = path.resolve(base);
    const source = path.resolve(root, itemPath);
    if (source === root || !source.startsWith(root + path.sep)) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }

    const target = path.join(path.dirname(source), name);
    if (target === source) {
      return NextResponse.json({ success: true, path: path.relative(root, target) });
    }

    const stat = await fs.lstat(source).catch(() => null);
    if (!stat) {
      return NextResponse.json({ error: 'Folder not found' }, { status: 404 });
    }
    if (!stat.isDirectory()) {
      return NextResponse.json({ error: 'Only folders can be renamed' }, { status: 400 });
    }

    // Never overwrite. A case-only rename (foo → Foo) on a case-insensitive volume
    // resolves to the same inode, so allow that one.
    const existing = await fs.lstat(target).catch(() => null);
    if (existing && !(existing.ino === stat.ino && existing.dev === stat.dev)) {
      return NextResponse.json({ error: `'${name}' already exists` }, { status: 409 });
    }

    await fs.rename(source, target);

    const from = path.relative(root, source);
    const to = path.relative(root, target);
    logActivity('file_write', `Renamed folder: ${from} → ${to}`, 'success', {
      metadata: { workspace, from, to },
    });

    return NextResponse.json({ success: true, path: to });
  } catch (error) {
    console.error('[rename] Error:', error);
    return NextResponse.json({ error: 'Rename failed' }, { status: 500 });
  }
}
