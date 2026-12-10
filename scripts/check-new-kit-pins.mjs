#!/usr/bin/env node
// Verify the shared kits vendored for the Console + Agent/Evidence standard.
// Agent Run carries PR #1247's full-height columns; the other kits stay at the
// original standard. KIT_PIN_SOURCE_<KIT> overrides an individual source checkout.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const root = fileURLToPath(new URL('..', import.meta.url));
const basePin = 'c158c981435e20eaa5cad645f411a09dac91660e';
const agentRunPin = '6d0e6a7749a42176270ddfe58fc4a5d6d7a38b3d';
const pinFor = (kit) => kit === 'agent-run' ? agentRunPin : basePin;
const rawFor = (kit) => `https://raw.githubusercontent.com/curtismu7/AI-DEMO-Standalone/${pinFor(kit)}/`;
const kits = [
  ['agent-run', 'web/src/agent-run', 'agent-run.sha256'],
  ['evidence', 'web/src/evidence', 'evidence.sha256'],
  ['diagram-kit', 'web/src/diagram-kit', 'diagram-kit.sha256', ['animation', 'controls']],
  ['diagram-kit/animation', 'web/src/diagram-kit/animation', 'animation.sha256'],
  ['diagram-kit/controls', 'web/src/diagram-kit/controls', 'controls.sha256'],
  ['top-menu', 'web/src/top-menu', 'top-menu.sha256'],
  ['floating-dialog', 'web/src/floating-dialog', 'floating-dialog.sha256'],
  ['error-boundary', 'web/src/error-boundary', 'error-boundary.sha256'],
  ['json', 'web/src/components', 'JsonPane.sha256'],
  ['hop-detail', 'server/src/vendor', null, [], { 'hopDetail.mjs': 'hopDetail.mjs', 'hopDetail.test.mjs': 'hopDetail.test.mjs', 'hop-catalog.json': 'hop-catalog.json', 'README.md': 'README.md', 'hop-detail.sha256': 'hop-detail.sha256' }],
];
const failures = [];
const sha = (data) => createHash('sha256').update(data).digest('hex');
const local = (rel) => readFileSync(join(root, rel));
async function pinned(kit, file) {
  const pin = pinFor(kit);
  const source = process.env[`KIT_PIN_SOURCE_${kit.toUpperCase().replaceAll('-', '_')}`] || process.env.KIT_PIN_SOURCE;
  if (source) {
    const { execFileSync } = await import('node:child_process');
    const actual = execFileSync('git', ['-C', source, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    if (actual !== pin) throw new Error(`${kit} source is ${actual}, not the pinned ${pin}; use git -C <canonical> worktree add <path> ${pin}`);
    return readFileSync(join(source, 'shared', file));
  }
  const response = await fetch(`${rawFor(kit)}shared/${file}`);
  if (!response.ok) throw new Error(`${response.status} ${file}`);
  return Buffer.from(await response.arrayBuffer());
}
for (const [kit, target, manifest, nested = [], unpinned = {}] of kits) {
  for (const [name, rel] of Object.entries(unpinned)) {
    try {
      const destination = join(target, rel);
      if (sha(local(destination)) !== sha(await pinned(kit, `${kit}/${name}`))) failures.push(`${destination}: differs from the pinned source`);
    } catch (error) { failures.push(`${target}/${rel}: ${error.message}`); }
  }
  if (!manifest) continue;
  const pinPath = join(target, manifest);
  let expected;
  try { expected = kit === 'error-boundary' ? local(pinPath) : await pinned(kit, `${kit}/${manifest}`); } catch (error) { failures.push(`${pinPath}: ${error.message}`); continue; }
  if (kit === 'error-boundary') {
    for (const [rel, hash] of new Map(String(expected).split('\n').map((line) => line.match(/^([0-9a-f]{64})  (.+)$/)).filter(Boolean).map((m) => [m[2], m[1]]))) {
      try { if (sha(local(join(target, rel))) !== hash) failures.push(`${target}/${rel}: hash differs`); } catch { failures.push(`${target}/${rel}: missing`); }
    }
    try { if (sha(local(join(target, 'ErrorBoundary.jsx'))) !== sha(await pinned(kit, `${kit}/ErrorBoundary.jsx`))) failures.push(`${target}/ErrorBoundary.jsx: differs from the pinned source`); } catch (error) { failures.push(error.message); }
    continue;
  }
  const entries = new Map(String(expected).split('\n').map((line) => line.match(/^([0-9a-f]{64})  (.+)$/)).filter(Boolean).map((m) => [kit === 'json' ? m[2].replace('shared/json/', '') : m[2], m[1]]));
  if (kit === 'json') {
    try { if (sha(local(join(target, 'JsonPane.css'))) !== sha(await pinned(kit, 'json/JsonPane.css'))) failures.push(`${target}/JsonPane.css: differs from the pinned source`); } catch (error) { failures.push(error.message); }
  }
  const documentation = kit === 'json' || Object.keys(unpinned).length ? new Set() : new Set(['README.md', ...(kit.startsWith('diagram-kit/') ? [] : nested.filter((dir) => !dir.includes('/')).map((dir) => `${dir}/README.md`))]);
  for (const doc of documentation) {
    try { if (sha(local(join(target, doc))) !== sha(await pinned(kit, `${kit}/${doc}`))) failures.push(`${target}/${doc}: differs from the pinned source`); } catch (error) { failures.push(`${target}/${doc}: ${error.message}`); }
  }
  if (kit === 'top-menu') {
    for (const file of ['page-scroll-cursor.svg', 'pageScroll.test.jsx', 'topMenuResetContract.test.jsx']) {
      try { if (sha(local(join(target, file))) !== sha(await pinned(kit, `${kit}/${file}`))) failures.push(`${target}/${file}: differs from the pinned source`); } catch (error) { failures.push(`${target}/${file}: ${error.message}`); }
    }
  }
  if (!entries.size) failures.push(`${pinPath}: has no pinned files`);
  try { if (sha(local(pinPath)) !== sha(expected)) failures.push(`${pinPath}: differs from the pinned source`); } catch (error) { failures.push(`${pinPath}: ${error.message}`); }
  for (const [rel, hash] of entries) {
    try { if (sha(local(join(target, rel))) !== hash) failures.push(`${target}/${rel}: hash differs`); } catch { failures.push(`${target}/${rel}: missing`); }
  }
  for (const dir of nested.length || kit.startsWith('diagram-kit/') || kit === 'json' ? [''] : ['', ...nested]) {
    const where = join(target, dir);
    let files = [];
    try { files = readdirSync(join(root, where), { withFileTypes: true }); } catch { failures.push(`${where}: missing`); continue; }
    for (const file of files) if (file.isFile()) {
      if (kit === 'json' && !file.name.startsWith('JsonPane')) continue; // The lab owns the other components beside this imported pane.
      const rel = dir ? `${dir}/${file.name}` : file.name;
      const separatelyPinned = nested.includes(rel) || rel === manifest || documentation.has(rel)
        || (kit === 'json' && ['JsonPane.jsx', 'JsonPane.css', 'JsonPane.sha256', 'JsonPane.css.sha256'].includes(rel))
        || (kit === 'top-menu' && ['page-scroll-cursor.svg', 'pageScroll.test.jsx', 'topMenuResetContract.test.jsx'].includes(rel)) || rel in unpinned;
      if (!entries.has(rel) && !separatelyPinned) failures.push(`${where}/${file.name}: not pinned`);
    }
  }
}
if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
console.log('new kit pins ok: agent-run, evidence, diagram-kit (+ animation/controls), top-menu, floating-dialog, error-boundary, JsonPane, hop-detail');

// ConsoleViews.test.jsx's final byte-identity test reads a monorepo shared/
// sibling. The checks above are its standalone equivalent: every Console source
// and manifest is compared with the canonical commit. Run all 75 shared tests,
// including that monorepo wiring test, from a temporary <root>/lab/web copy with
// <root>/shared at the canonical commit; no lab file is edited to fit its path.
