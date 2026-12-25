import { execFileSync } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import inventory from '../src/content/published-inventory.json' with { type: 'json' };
import { gitTreeDigest, sha256Buffer } from './artifact-digest.mjs';
import { rollbackManifestFile } from './check-parity.mjs';
import { modules } from './pilot-source.mjs';

// Verifies that the tagged Quarto rollback snapshot is still restorable exactly as recorded:
// the tag's docs/ Git-blob digest matches published-inventory.json, the committed manifest matches
// the tag, and the snapshot carries the routes and PR 0 logbook fix the rollback workflow requires.
// Needs the tag locally: git fetch --no-tags --depth=1 origin +refs/tags/<tag>:refs/tags/<tag>
const repoDir = fileURLToPath(new URL('../../', import.meta.url));
const { tag, sha256, fileCount, totalBytes } = inventory.rollbackSnapshot ?? {};
if (!tag || !/^[0-9a-f]{64}$/.test(sha256 ?? '')) throw new Error('published-inventory.json is missing rollbackSnapshot.');

const git = (...args) => execFileSync('git', args, { cwd: repoDir, maxBuffer: 50 * 1024 * 1024 });
try {
  git('rev-parse', '--verify', '--quiet', `refs/tags/${tag}^{commit}`);
} catch {
  throw new Error(`Rollback tag ${tag} is not available locally. Fetch it with:\n  git fetch --no-tags --depth=1 origin +refs/tags/${tag}:refs/tags/${tag}`);
}

const errors = [];
const result = gitTreeDigest(repoDir, `refs/tags/${tag}:docs`);
if (result.sha256 !== sha256 || result.fileCount !== fileCount || result.totalBytes !== totalBytes) {
  errors.push(`${tag}:docs digests to ${result.sha256} (${result.fileCount} files, ${result.totalBytes} bytes); recorded ${sha256} (${fileCount} files, ${totalBytes} bytes).`);
}
if (process.argv.includes('--write')) {
  if (errors.length) throw new Error(errors.join('\n'));
  await writeFile(rollbackManifestFile, result.manifest, 'utf8');
  console.log(`Wrote ${fileURLToPath(rollbackManifestFile)} from ${tag}:docs.`);
  process.exit(0);
}
const committed = await readFile(rollbackManifestFile);
if (!committed.equals(Buffer.from(result.manifest, 'utf8')) || sha256Buffer(committed) !== sha256) {
  errors.push('src/content/rollback-baseline.sha256.txt differs from the rollback tag. Restore it with npm run check:rollback -- --write.');
}

const paths = new Set(result.manifest.split('\n').filter(Boolean).map((line) => line.slice(66)));
const required = ['index.html', 'about.html', 'credits.html', 'case-logbook.html', 'competency-dashboard.html',
  ...modules.map(({ stem }) => `modules/${stem}.html`)];
for (const path of required) {
  if (!paths.has(path)) errors.push(`Rollback snapshot is missing ${path}.`);
}
const logbook = git('show', `refs/tags/${tag}:docs/case-logbook.html`).toString('utf8');
for (const marker of ['nufsm-lb-held-v3', 'nufsm-lb-session-v3', 'nufsm-lb-cache-v3:', 'mutationId', 'Retry-After']) {
  if (!logbook.includes(marker)) errors.push(`Rollback case-logbook.html is missing PR 0 held-queue marker ${marker}.`);
}
if (errors.length) throw new Error(`Rollback check failed:\n- ${errors.join('\n- ')}`);
console.log(`Rollback OK: ${tag}:docs matches the recorded SHA-256 ${sha256} (${fileCount} files) and the committed manifest; required routes and the PR 0 logbook fix are present.`);
