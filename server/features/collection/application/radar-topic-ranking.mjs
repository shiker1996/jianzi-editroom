const DEFAULT_TOPIC_LIMIT = 6;
const MAX_TOPIC_LIMIT = 12;

// Topic labels come from two short, editorially useful fields: the catalog's
// keywords and phrases the event card already puts in quotation marks. Avoid a
// broad n-gram extractor here: it turns common verbs and source names into
// meaningless "topics" that look more authoritative than they are.
const GENERIC_TOPICS = new Set([
  'ai', '人工智能', '大模型', '大语言模型', '语言模型', '模型', '开源', '开源项目', '开源工具',
  '工具', '教程', '隐私', '用户', '员工', '职场', '工作', '公司', '企业', '行业', '产品',
  '发布', '更新', '回应', '争议', '讨论', '问题', '事件', '消息', '最新', '今天', '今年',
  '年度', '年度总结', '年终总结', '总结', '报告', '新闻', '记者', '报道', '来源', '网友',
  '评论', '推荐', '项目', '系列', '应用', '方案', '生态', '平台', '市场', '技术', '科技',
  '智能', '数据', '系统', '服务', '功能', '版本', '时间', '全球', '中国', '美国', '国内',
  '海外', '最佳实践', '解决方案', '工程实践', '基础设施', '隐私保护', '大模型训练', '人工智能技术',
]);

const cleanLabel = (value) => String(value ?? '')
  .normalize('NFKC')
  .replace(/\s+/g, ' ')
  .replace(/^[\s"'“”‘’「」『』《》〈〉]+|[\s"'“”‘’「」『』《》〈〉]+$/g, '')
  .trim();

export function normalizeRadarTopicKey(value) {
  return cleanLabel(value).toLowerCase();
}

function validTopic(label, key) {
  if (!label || label.length < 2 || label.length > 30) return false;
  if (GENERIC_TOPICS.has(key)) return false;
  if (!/[\p{L}\p{N}]/u.test(label)) return false;
  if (/^[0-9.\s]+$/.test(label)) return false;
  if (/[。；！？!?;]/.test(label)) return false;
  return true;
}

function uppercaseCount(label) {
  return (label.match(/[A-Z]/g) || []).length;
}

function quotedTopics(event) {
  const card = event.eventCard || {};
  const texts = [
    event.title,
    card.conclusion,
    card.background,
    ...(card.angles || []),
  ].filter(Boolean);
  const topics = [];
  for (const raw of texts) {
    const text = String(raw).normalize('NFKC');
    for (const match of text.matchAll(/[“「『"]([^”」』"\n]{2,40})[”」』"]/g)) {
      topics.push(match[1]);
    }
    for (const match of text.matchAll(/#([^#\s]{2,30})#/g)) topics.push(match[1]);
  }
  return topics;
}

function eventTopicLabels(event) {
  const labels = new Map();
  const add = (value) => {
    const label = cleanLabel(value);
    const key = label.toLowerCase();
    if (!validTopic(label, key) || labels.has(key)) return;
    labels.set(key, label);
  };
  for (const keyword of event.tags?.keywords || []) add(keyword);
  for (const topic of quotedTopics(event)) add(topic);
  return labels;
}

function bucketFor(map, key, label, order) {
  let bucket = map.get(key);
  if (!bucket) {
    bucket = { key, label, events: [], heat: 0, order };
    map.set(key, bucket);
  } else if (uppercaseCount(label) > uppercaseCount(bucket.label)) {
    bucket.label = label;
  }
  return bucket;
}

/**
 * Build a frequency-ranked topic list for the current radar scope.
 * Every event counts once per topic, while one event may mention several
 * topics. The ranking is computed before pagination and before the topic
 * filter, so the sidebar stays stable while a topic is selected.
 */
export function buildRadarTopicRanking(events = [], { limit = DEFAULT_TOPIC_LIMIT, confirmedKeys } = {}) {
  const buckets = new Map();
  for (const [order, event] of (events || []).entries()) {
    const id = event?.id == null ? '' : String(event.id);
    if (!id) continue;
    for (const [key, label] of eventTopicLabels(event)) {
      const bucket = bucketFor(buckets, key, label, order);
      if (bucket.events.some((entry) => entry.id === id)) continue;
      const score = Number(event.score);
      const heat = Number.isFinite(score) ? score : 0;
      bucket.events.push({ id, title: cleanLabel(event.title), score: heat, order });
      bucket.heat = Math.max(bucket.heat, heat);
    }
  }

  const ranked = [...buckets.values()]
    .filter((bucket) => bucket.events.length >= 2 || confirmedKeys?.has(bucket.key))
    .sort((a, b) => b.events.length - a.events.length
      || b.heat - a.heat
      || b.key.length - a.key.length
      || a.key.localeCompare(b.key));
  const boundedLimit = limit === Infinity ? ranked.length : Math.min(MAX_TOPIC_LIMIT, Math.max(1, Number(limit) || DEFAULT_TOPIC_LIMIT));
  const topics = ranked.slice(0, boundedLimit).map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    count: bucket.events.length,
    heat: bucket.heat,
    eventIds: bucket.events.map((entry) => entry.id),
    examples: [...bucket.events]
      .sort((a, b) => b.score - a.score || a.order - b.order)
      .slice(0, 2)
      .map(({ id, title }) => ({ id, title })),
  }));
  return { topics, total: ranked.length };
}
