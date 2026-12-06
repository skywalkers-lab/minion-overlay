import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateMockQualifying } from '../src/mock/quali.ts';
import { OverlayEngine } from '../src/engine.ts';

test('FASTEST SECTORS: 운영자가 띄우면 태그만 → 1.4초 뒤 펼침, 7초 뒤 사라짐, 섹터별 최고', () => {
  const e = new OverlayEngine();
  let triggeredAt: number | null = null;
  const seen: { t: number; expanded: boolean; rows: { time: string | null; lastName: string | null }[] }[] = [];
  for (const p of generateMockQualifying()) {
    e.ingest(p.data);
    if (p.t >= 200_000 && triggeredAt === null) { e.control({ type: 'fastestSectors', on: true }); triggeredAt = p.t; }
    if (triggeredAt !== null && p.t % 200 === 0) {
      const v = e.viewModel().fastestSectors;
      if (v) seen.push({ t: (p.t - triggeredAt) / 1000, expanded: v.expanded, rows: v.rows });
    }
    if (triggeredAt !== null && p.t > triggeredAt + 10_000) break;
  }
  assert.ok(seen.length > 0);
  assert.equal(seen[0]!.expanded, false);
  assert.ok(seen.some((s) => s.expanded));
  assert.ok(seen.at(-1)!.t <= 7.2);
  const rows = seen.at(-1)!.rows;
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => r.time && /^\d+\.\d{3}$/.test(r.time) && r.lastName));
});
