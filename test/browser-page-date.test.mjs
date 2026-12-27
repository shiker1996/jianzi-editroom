import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeBrowserDate } from '../plugins/browser-web-page/date.mjs';

test('浏览器采集转换独立的中文年月日', () => {
  assert.equal(normalizeBrowserDate('2026年12月26日'), '2026-12-26');
  assert.equal(normalizeBrowserDate('2026年1月2日'), '2026-01-02');
});

test('其他日期和缺失值保持原样', () => {
  for (const value of ['2026-12-26', '2026年12月26日 10:30', '昨天', '', null]) {
    assert.equal(normalizeBrowserDate(value), value);
  }
});
