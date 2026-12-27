import test from 'node:test';
import assert from 'node:assert/strict';
import { radarRelevance } from '../server/features/collection/application/radar-relevance.mjs';
import { Radar } from '../server/features/collection/application/radar.mjs';
import { Store } from '../server/platform/core/store.mjs';

const categories = ['职场与组织变化', '开源项目与开发者生态'];
const event = (score, audienceFit, category = categories[0]) => ({
  value: { score, category, dimensions: { audienceFit } },
});

test('仅过滤有效评估中明确低匹配的事件', () => {
  assert.equal(radarRelevance(event(25, 15, '未分类'), categories).state, 'excluded');
  assert.equal(radarRelevance(event(50, 25, '未分类'), categories).state, 'excluded');
  assert.equal(radarRelevance(event(75, 85, '未分类'), categories).state, 'relevant');
  assert.equal(radarRelevance(event(65, 80), categories).state, 'relevant');
  assert.equal(radarRelevance(event(50, 65), categories).state, 'observe');
});

test('缺失、过期和人工保留的评估不会被隐藏', () => {
  assert.equal(radarRelevance({}, categories).state, 'pending');
  assert.equal(radarRelevance({ ...event(20, 10), valueStale: true }, categories).state, 'pending');
  for (const flag of ['followed', 'authored'])
    assert.equal(radarRelevance({ ...event(20, 10), [flag]: true }, categories).state, 'protected');
  assert.equal(radarRelevance({ value: { score: 20, category: '未分类' } }, categories).state, 'observe');
});

test('账号无关事件保留素材，默认隐藏且不自动补证', async t => {
  const store = new Store(':memory:');
  t.after(() => store.close());
  const fetched = [];
  const radar = new Radar(store, null, () => false, {
    accountContext: () => ({}),
    config: { radarEvidence: { enabled: true, autoEventLimit: 5 } },
    detailFetcher: async input => {
      fetched.push(input.targetUrl);
      return { status: 'ok', data: { status: 'ok', content: '公开报道正文。'.repeat(150), fetch_method: 'test' } };
    },
  });
  radar.save('test', '测试源', [
    { title: '开源开发工具发布', url: 'https://example.org/tool', summary: '开发者工具' },
    { title: '汽车销量公布', url: 'https://example.org/cars', summary: '汽车销量' },
  ]);
  const models = { complete: async ({ purpose, messages }) => {
    assert.equal(purpose, 'radar-value');
    const { events } = JSON.parse(messages[1].content);
    return { scores: events.map(event => {
      const relevant = event.title.includes('开发工具');
      const score = relevant ? 90 : 20;
      return { eventId: event.eventId, audienceFit: score, usefulness: score, informationGain: score,
        differentiation: score, evidenceAccess: score, historyNovelty: score, formatFit: score,
        category: relevant ? '开源项目与开发者生态' : '未分类', format: '文章', reason: '测试账号匹配' };
    }) };
  } };
  const result = await radar.evaluate(models);
  assert.equal(result.evidence.targeted, 1);
  assert.ok(fetched.some(url => url.includes('/tool')));
  assert.ok(fetched.every(url => !url.includes('/cars')));
  assert.equal(radar.list('hot').total, 1);
  assert.equal(radar.list('events', 0, { allRelevance: true }).total, 2);
  assert.equal(store.db.prepare('SELECT count(*) n FROM radar_items').get().n, 2);
});

test('高匹配保护只接受有效评分，标签可补足账号分类', () => {
  const state = e => radarRelevance(e, categories).state;
  assert.equal(state(event(70, 60, '未分类')), 'relevant');
  assert.equal(state(event(69, 60, '未分类')), 'observe');
  assert.equal(state(event(70, 59, '未分类')), 'observe');
  assert.equal(state({ ...event(80, 90, '未分类'), valueStale: true }), 'pending');
  assert.equal(state({ ...event(65, 80, '未分类'), tags: { category: categories[0] } }), 'relevant');
  assert.equal(state({ ...event(65, 80, '未分类'), tags: { category: '其他领域' } }), 'observe');
});
