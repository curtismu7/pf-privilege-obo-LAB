// Run the copied shared Node test in its documented directory layout, without changing its bytes.
import { cpSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { spawnSync } from 'node:child_process';

const dir = mkdtempSync(join(tmpdir(), 'pfo-hop-detail-test-'));
mkdirSync(join(dir, 'shared'));
const scratch = join(dir, 'shared');
try {
  cpSync('server/src/vendor', join(scratch, 'hop-detail'), { recursive: true });
  cpSync('server/test/hopDetail.test.mjs', join(scratch, 'hop-detail', 'hopDetail.test.mjs'));
  cpSync('web/src/evidence', join(scratch, 'evidence'), { recursive: true });
  const result = spawnSync(process.execPath, ['--test', '--test-reporter=spec', 'hopDetail.test.mjs'], { cwd: join(scratch, 'hop-detail'), stdio: 'inherit' });
  process.exitCode = result.status ?? 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
