import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/platform/core/store.mjs';
import { asReport, digest, initCache } from '../server/features/collection/application/radar-facts.mjs';
import { candidates, decide, hasEntityAnchor } from '../server/features/collection/application/radar-relations.mjs';
import { assemble } from '../server/features/collection/application/radar-judgment.mjs';

function report(id, title, summary, parts) {
  const input = { id, title, date: '2026-12-23', summary };
  return asReport(input, parts, 0, digest(input));
}

test('两个中文虚词二元组不能把无关的京东和 Anthropic 事实凑成关系候选', () => {
  const jd = report(3425, '京东救追觅，救的是哪一个追觅？', '京东救追觅，救的是哪一个追觅？', [
    '京东', '救助/投资', '追觅', '合作', '汽车商业评论访谈背景', '京东救追觅，救的是哪一个追觅？',
  ]);
  const anthropic = report(
    2809,
    'Anthropic 负责 AI 安全监督的 Samuel Marks 发帖',
    'Anthropic 负责 AI 安全监督的 Samuel Marks 发帖，聊起公司日常办公的真实状态。更离谱的是，AI 之间还进化出了官僚主义。Samuel Marks 吐槽，有时自己想做个操作，会被 Agent 直接拦下，理由是「另一个 Agent 定了规矩」，可他压根看不出这规矩有什么用。',
    ['Samuel Marks', '吐槽', 'AI Agent产生官僚主义', '争议回应', 'Anthropic内部',
      '更离谱的是，AI 之间还进化出了官僚主义。Samuel Marks 吐槽，有时自己想做个操作，会被 Agent 直接拦下，理由是「另一个 Agent 定了规矩」，可他压根看不出这规矩有什么用。'],
  );
  assert.deepEqual(candidates([jd, anthropic]), []);
});

test('同一主体的真实发布重叠仍会进入关系候选', () => {
  const first = report(1, '腾讯混元发布 Hy4.1 flash', '腾讯混元正式发布并开源 Hy4.1 flash。', [
    '腾讯混元', '发布', 'Hy4.1 flash', '发布', '模型更新', '腾讯混元正式发布并开源 Hy4.1 flash。',
  ]);
  const second = report(2, '混元更新 Hy4 旗舰版', '腾讯混元发布 Hy4.1 flash，同时静默更新旗舰版 Hy4。', [
    '腾讯混元', '更新', 'Hy4', '产品更新', '静默更新', '腾讯混元发布 Hy4.1 flash，同时静默更新旗舰版 Hy4。',
  ]);
  assert.equal(candidates([first, second]).length, 1);
});

test('泛泛的 coding 一词不能把 Fowler 观点和另一个开源项目凑成讨论候选', () => {
  const fowler = report(4139, "Martin Fowler's Take on Coding in the Age of AI Agents",
    "Martin Fowler's Take on Coding in the Age of AI Agents", [
      'Martin Fowler', '发表观点', 'Coding in the Age of AI Agents', '其他',
      'Take on Coding in the Age of AI Agents', "Martin Fowler's Take on Coding in the Age of AI Agents",
    ]);
  const harness = report(4422, 'Show HN: Open Voice Harness, talk to your coding agents from your phone',
    'Show HN: Open Voice Harness, talk to your coding agents from your phone', [
      '开发者', '发布', 'Open Voice Harness', '开源', '手机语音控制编码代理',
      'Show HN: Open Voice Harness, talk to your coding agents from your phone',
    ]);
  assert.deepEqual(candidates([fowler, harness]), []);
});

test('通用词「版本/支持」「环境/提供」「desktop」「同比/增长」不再把无关报道凑成关系候选', () => {
  const glm = report(5849, '智谱开源GLM-5.4，拥有 7540 亿参数', '近日，智谱正式开放 GLM-5.4 的模型权重。', [
    '智谱', '开放权重', 'GLM-5.4', '开源', '7540亿参数大模型',
    '近日，智谱正式开放 GLM-5.4 的模型权重，在 Hugging Face 提供 MXFP8 与 BF16 版本，支持部署、微调和商用。',
  ]);
  const jakx = report(7441, '第三方团队将索尼 PS2 赛车游戏《Jak X: Combat Racing》手工反编译移植至 PC 平台', 'OpenGOAL 移植游戏', [
    'Project Reborn', '添加多人模式', 'Jak X: Combat Racing', '产品更新', 'AI辅助开发',
    '另一批团队 Project Reborn 借助 OpenGOAL 的成果，为移植版本加上了多人模式支持',
  ]);
  assert.deepEqual(candidates([glm, jakx]), []);

  const sinty = report(7452, '全新 Linux 桌面环境 Sinty Desktop 开放测试：基于 Wayland 构建、提供 52 款自带应用', '', [
    'Mirko Brombin', '开放测试', 'Sinty Desktop', '发布', 'Wayland',
    '全新 Linux 桌面环境 Sinty Desktop 开放测试：基于 Wayland 构建、提供 52 款自带应用',
  ]);
  const asrock = report(7598, '双臂遥操加本地训练 华擎推出物理 AI 开发套件 RBK-100', '', [
    '华擎', '推出', 'RBK-100 物理 AI 开发套件', '发布', '软硬件一体',
    '华擎推出 RBK-100 物理 AI 开发套件，面向企业及开发者提供软硬件一体开发环境',
  ]);
  assert.deepEqual(candidates([sinty, asrock]), []);

  const paseo = report(6051, 'getpaseo/paseo', '', [
    'getpaseo', '发布', 'paseo', '开源', 'coding agents',
    'Orchestrate multiple coding agents from desktop and mobile',
  ]);
  const sinty2 = report(7586, 'Sinty 桌面环境开启测试：九大发行版可装，界面似 macOS', '', [
    'Sinty Desktop', '开放测试', 'Linux桌面环境', '发布', 'Wayland',
    '由 Vanilla OS 和 Bottles 项目开发者打造的 Sinty Desktop 进入开放测试阶段',
  ]);
  assert.deepEqual(candidates([paseo, sinty2]), []);

  const glasses = report(7497, '中国智能穿戴消费升温，前11月AI眼镜网上零售额同比增83.3%', '', [
    'AI眼镜', '增长', '网上零售额', '其他', '1-11月',
    '其中智能手表增长18.7%、AI眼镜增长83.3%。',
  ]);
  const profit = report(7591, '中国 1-11 月规模以上工业企业利润同比 14.8%', '', [
    '国家统计局', '公布', '1-11月规模以上工业企业利润总额同比增长14.8%', '其他', '宏观经济',
    '中国 1-11 月规模以上工业企业利润同比 14.8%',
  ]);
  assert.deepEqual(candidates([glasses, profit]), []);
});

test('decide 校验回传的素材 ID 防止批量序号串台，且不向模型发送整段 summary', async () => {
  const { db } = new Store(':memory:');
  initCache(db);
  const a = report(101, '星河发布桌面助手', '这是长摘要里另一件完全无关的事情', [
    '星河', '发布', '桌面助手', '发布', '发布会', '星河发布桌面助手',
  ]);
  const b = report(102, '星河桌面助手开放下载', '另一段长摘要', [
    '星河', '开放下载', '桌面助手', '发布', '发布会', '星河桌面助手开放下载',
  ]);
  const c = report(103, '星河桌面助手评测', '第三段长摘要', [
    '星河', '评测', '桌面助手', '其他', '评测', '星河桌面助手评测',
  ]);
  const pairs = candidates([a, b, c]);
  assert.ok(pairs.length >= 2);
  let calls = 0;
  const models = {
    complete: async ({ messages }) => {
      calls += 1;
      const rows = JSON.parse(messages[1].content);
      for (const [, left, right] of rows) {
        assert.equal(left.summary, undefined, '关系判重输入不再附带整段 summary');
        assert.equal(right.summary, undefined);
      }
      if (calls === 1) {
        // 模拟批量串台：第 0 项错写成了其他素材 ID
        return {
          pairs: rows.map(([j, left, right]) => [
            j, 'same', 0.96, '星河桌面助手', '共同事实',
            j === 0 ? [999, 888] : [left.id, right.id],
          ]),
        };
      }
      return {
        pairs: rows.map(([j, left, right]) => [j, 'same', 0.96, '星河桌面助手', '共同事实', [left.id, right.id]]),
      };
    },
  };
  await decide(db, models, pairs);
  assert.equal(calls, 2, 'ID 不匹配的条目被丢弃并触发补问');
  assert.ok(pairs.every((p) => p.verdict[0] === 'same'));
});

test('decide 对结构零重合的批量正例做单对隔离复核，拦截误判合并', async () => {
  const { db } = new Store(':memory:');
  initCache(db);
  const a = report(201, '项目甲在火星发布新引擎', '', ['甲团队', '发布', '火星引擎', '发布', '开源', '甲团队发布火星引擎']);
  const b = report(202, '项目乙在火星举办展会', '', ['乙团队', '举办', '火星展会', '其他', '展会', '乙团队举办火星展会']);
  const c = report(203, '项目丙在火星开放测试', '', ['丙团队', '开放测试', '火星终端', '发布', '测试', '丙团队开放测试火星终端']);
  const pairs = [
    { a, b, match: { score: 16, method: 'new' }, strong: false, key: 'k1' },
    { a, b: c, match: { score: 16, method: 'new' }, strong: false, key: 'k2' },
  ];
  const batchSizes = [];
  const models = {
    complete: async ({ messages }) => {
      const rows = JSON.parse(messages[1].content);
      batchSizes.push(rows.length);
      if (rows.length > 1) {
        // 批量判重时模型误判第 0 对为 same
        return {
          pairs: [
            [0, 'same', 0.95, '火星项目', '批量误判', [rows[0][1].id, rows[0][2].id]],
            [1, 'no', 0.95, '', '', [rows[1][1].id, rows[1][2].id]],
          ],
        };
      }
      // 单对隔离复核时模型正确识别为无关
      return { pairs: [[0, 'no', 0.95, '', '实为不同事件', [rows[0][1].id, rows[0][2].id]]] };
    },
  };
  await decide(db, models, pairs);
  assert.deepEqual(batchSizes, [2, 1], '低重合正例触发一次单对隔离复核');
  assert.equal(pairs[0].verdict[0], 'no');
  assert.equal(pairs[1].verdict[0], 'no');
});

test('单个长英文词 harness 不能把开源仓库和行业观点帖凑成候选，且无实体锚点的 discussion 不能合并', () => {
  const agentrq = report(6658, 'agentrq/agentrq', '', [
    'agentrq/agentrq', '发布', 'AgentRQ', '开源', 'GitHub仓库',
    'AgentRQ: Self-learning task manager and orchestrator for AI Agents. Designed to work well with any harness with ACP support.',
  ]);
  const rant = report(7734, '暴论！Claude Code之父：多Agent没涌现，RAG不如纯文本，好框架都在狂删Harness', '', [
    'Claude Code之父', '争议回应', '多Agent/RAG/Harness', '争议回应', 'Claude Code',
    '暴论！Claude Code之父：多Agent没涌现，RAG不如纯文本，好框架都在狂删Harness',
  ]);
  assert.deepEqual(candidates([agentrq, rant]), []);
  assert.equal(hasEntityAnchor(agentrq, rant, { score: 10 }), false);

  // 即使强制传入 discussion(0.95)，无实体锚点时 assemble 也不允许合并
  const { groups } = assemble([agentrq, rant], [{
    a: agentrq, b: rant, match: { score: 10, method: 'new' }, key: 'k-disc',
    verdict: ['discussion', 0.95, 'Agent编排与Harness', '两者都提到Harness'],
  }]);
  assert.equal(groups.length, 0);

  // 如果评论明确点名对方具体项目 AgentRQ 且置信度 >= 0.92，则允许合并
  const review = report(7735, '深度实测 AgentRQ：开源编排工具到底值不值得用', '', [
    '极客评测', '评论', 'AgentRQ体验', '其他', '工具评测',
    '深度实测 AgentRQ：开源编排工具到底值不值得用',
  ]);
  assert.equal(hasEntityAnchor(agentrq, review, { score: 10 }), true);
  const anchored = assemble([agentrq, review], [{
    a: agentrq, b: review, match: { score: 10, method: 'new' }, key: 'k-disc-ok',
    verdict: ['discussion', 0.94, 'AgentRQ发布与实测', '后者明确点名评测AgentRQ项目'],
  }]);
  assert.equal(anchored.groups.length, 1);
  assert.deepEqual(anchored.groups[0].ids, [6658, 7735]);
});

test('语料自适应 DF/IDF 适配不同账号画像（如汽车垂类）：自动过滤垂类高频背景词，保留稀缺实体重合', () => {
  // 构造 25 条汽车账号画像的素材，其中 16 条都泛泛提到“智驾”“续航”
  const corpus = [];
  for (let i = 1; i <= 16; i += 1) {
    corpus.push(report(1000 + i, `车企${i}公布冬季智驾与续航实测`, '', [
      `车企${i}`, '公布', `车型${i}`, '其他', '冬季测试',
      `车企${i}在冬测中展示高阶智驾与超长续航表现`,
    ]));
  }
  // 额外 7 条普通背景新闻
  for (let i = 1; i <= 7; i += 1) {
    corpus.push(report(2000 + i, `行业快讯第${i}条：充电桩建设提速`, '', [
      `机构${i}`, '发布', `充换电网络${i}`, '政策', '基建',
      `各地推进高速公路充电桩建设第${i}批`,
    ]));
  }
  // 2 条真正报道同一事件的新闻（稀缺实体：宁德时代 + 麒麟二代）
  const catlA = report(3001, '宁德时代正式发布麒麟二代电池，支持10分钟超充', '', [
    '宁德时代', '发布', '麒麟二代电池', '发布', '电池技术',
    '宁德时代正式发布麒麟二代电池，支持10分钟超充',
  ]);
  const catlB = report(3002, '宁德时代麒麟二代量产装车时间表曝光', '', [
    '宁德时代', '曝光', '麒麟二代电池', '产品更新', '量产',
    '宁德时代麒麟二代量产装车时间表曝光',
  ]);
  corpus.push(catlA, catlB);

  const pairs = candidates(corpus);
  // 16 条仅共享汽车垂类高频背景词“智驾/续航”的无关车企报道，不应互配
  const noisyAutoPairs = pairs.filter((p) => p.a.hotspotId < 2000 && p.b.hotspotId < 2000);
  assert.deepEqual(noisyAutoPairs, [], '垂类高频背景词被自适应 DF 自动过滤');
  // 真正的稀缺实体事件对仍被准确召回
  assert.ok(pairs.some((p) =>
    (p.a.hotspotId === 3001 && p.b.hotspotId === 3002) ||
    (p.a.hotspotId === 3002 && p.b.hotspotId === 3001)), '稀缺实体事件对准确召回');
});

test('跨语言报道共享同一外链锚点（GitHub 仓库 / arXiv 论文）时仍被准确召回', () => {
  const en = report(4001, 'Show HN: TinySQL', 'Source code at https://github.com/acme/tinysql', [
    'Acme', '发布', 'TinySQL', '开源', 'SQL', 'TinySQL open source engine',
  ]);
  const zh = report(4002, '一款极简嵌入式数据库走红', '项目地址 https://github.com/acme/tinysql?utm_source=hn', [
    '极客日报', '报道', '嵌入式数据库', '开源', '数据库', '一款极简嵌入式数据库走红',
  ]);
  const pairs = candidates([en, zh]);
  assert.equal(pairs.length, 1);
});
