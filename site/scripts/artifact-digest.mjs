import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const utf8Order = (a, b) => Buffer.compare(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));

export function sha256Buffer(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

async function walkRegularFiles(root, current, out) {
  const entries = await readdir(current, { withFileTypes: true });
  for (const entry of entries) {
    const full = join(current, entry.name);
    const rel = relative(root, full).split(sep).join('/');
    if (entry.isSymbolicLink()) {
      throw new Error(`Refusing to hash symbolic link in artifact tree: ${rel}`);
    }
    if (entry.isDirectory()) {
      if (entry.name === '.git') {
        throw new Error(`Refusing to hash .git directory inside artifact tree: ${rel}`);
      }
      await walkRegularFiles(root, full, out);
      continue;
    }
    const st = await lstat(full);
    if (!st.isFile()) {
      throw new Error(`Refusing to hash non-regular file in artifact tree: ${rel}`);
    }
    out.push(rel);
  }
}

export async function directoryDigest(rootDir) {
  const absoluteRoot = resolve(rootDir);
  const relPaths = [];
  await walkRegularFiles(absoluteRoot, absoluteRoot, relPaths);
  relPaths.sort(utf8Order);

  const lines = [];
  let totalBytes = 0;
  for (const rel of relPaths) {
    const data = await readFile(join(absoluteRoot, rel));
    totalBytes += data.byteLength;
    lines.push(`${sha256Buffer(data)}  ${rel}\n`);
  }

  const manifest = lines.join('');
  const sha256 = sha256Buffer(Buffer.from(manifest, 'utf8'));
  return { root: absoluteRoot, fileCount: relPaths.length, totalBytes, sha256, manifest };
}

// Compute the exact OS-independent tree digest from committed Git blobs (matches Linux checkout
// even when run on Windows with core.autocrlf=true).
export function gitTreeDigest(repoDir, spec) {
  const colon = spec.indexOf(':');
  if (colon <= 0 || colon === spec.length - 1) {
    throw new Error(`Expected <ref>:<subdir> for --git-tree, got ${spec}`);
  }
  const ref = spec.slice(0, colon);
  const subdir = spec.slice(colon + 1).replace(/^\/+|\/+$/g, '');
  const listRaw = execFileSync('git', ['ls-tree', '-r', '-z', ref, '--', subdir], {
    cwd: repoDir,
    maxBuffer: 20 * 1024 * 1024,
  });
  const records = listRaw.toString('utf8').split('\0').filter(Boolean).map((line) => {
    const tab = line.indexOf('\t');
    const [mode, type, oid] = line.slice(0, tab).split(/\s+/);
    const fullPath = line.slice(tab + 1);
    if (mode === '120000' || type !== 'blob') {
      throw new Error(`Refusing non-blob or symlink entry in git tree: ${fullPath}`);
    }
    const rel = fullPath.startsWith(`${subdir}/`) ? fullPath.slice(subdir.length + 1) : fullPath;
    return { oid, rel };
  });
  records.sort((a, b) => utf8Order(a.rel, b.rel));

  const lines = [];
  let totalBytes = 0;
  for (const { oid, rel } of records) {
    const blob = execFileSync('git', ['cat-file', 'blob', oid], {
      cwd: repoDir,
      maxBuffer: 50 * 1024 * 1024,
    });
    totalBytes += blob.byteLength;
    lines.push(`${sha256Buffer(blob)}  ${rel}\n`);
  }
  const manifest = lines.join('');
  const sha256 = sha256Buffer(Buffer.from(manifest, 'utf8'));
  return { spec, fileCount: records.length, totalBytes, sha256, manifest };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  let json = false;
  let manifestPath;
  let gitTree;
  let target;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--json') json = true;
    else if (args[i] === '--write-manifest') manifestPath = args[++i];
    else if (args[i] === '--git-tree') gitTree = args[++i];
    else target = args[i];
  }

  const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
  const result = gitTree
    ? gitTreeDigest(repoRoot, gitTree)
    : await directoryDigest(target ?? fileURLToPath(new URL('../dist', import.meta.url)));

  if (manifestPath) await writeFile(manifestPath, result.manifest, 'utf8');

  if (json) {
    console.log(JSON.stringify({
      ...(result.spec ? { spec: result.spec } : { root: result.root }),
      fileCount: result.fileCount,
      totalBytes: result.totalBytes,
      sha256: result.sha256,
    }));
  } else {
    console.log(`${result.sha256}  (${result.fileCount} files, ${result.totalBytes} bytes)`);
  }
}
