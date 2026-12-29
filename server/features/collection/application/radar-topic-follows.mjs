import { normalizeRadarTopicKey } from './radar-topic-ranking.mjs';
import { topicIdForKey } from './radar-topic-relations.mjs';

const MAX_SEEN_EVENT_IDS = 500;

function canonicalEventId(event) {
  return String(event?.canonicalId || event?.id || '');
}

function parseSeenIds(raw) {
  try {
    const list = JSON.parse(raw || '[]');
    return new Set(Array.isArray(list) ? list.map(String).filter(Boolean) : []);
  } catch {
    return new Set();
  }
}

export function followedTopicKeys(db) {
  const keys = new Set();
  for (const row of db.prepare('SELECT topic_key FROM radar_topic_follows').all()) {
    if (row.topic_key) keys.add(row.topic_key);
  }
  return keys;
}

export function listTopicFollows(db) {
  return db.prepare('SELECT topic_id, topic_key, label, followed_at, seen_event_ids, seen_at FROM radar_topic_follows ORDER BY followed_at DESC').all()
    .map((row) => ({
      topicId: row.topic_id,
      key: row.topic_key,
      label: row.label,
      followedAt: Number(row.followed_at) || 0,
      seenAt: Number(row.seen_at) || 0,
      seenIds: parseSeenIds(row.seen_event_ids),
    }));
}

function topicIdentitySet(topic) {
  const keys = new Set();
  const ids = new Set();
  if (topic?.key) {
    keys.add(topic.key);
    ids.add(topic.topicId || topicIdForKey(topic.key));
  }
  for (const alias of topic?.aliases || []) {
    if (!alias?.key) continue;
    keys.add(alias.key);
    ids.add(topicIdForKey(alias.key));
  }
  return { keys, ids };
}

export function matchTopicFollows(topic, follows) {
  const { keys, ids } = topicIdentitySet(topic);
  return follows.filter((row) => ids.has(row.topicId) || keys.has(row.key));
}

function computeNewEvents(eventIds, byId, seenIds) {
  const newEventIds = [];
  for (const id of eventIds) {
    const event = byId.get(id);
    if (!event) continue;
    const cid = canonicalEventId(event);
    if (!seenIds.has(cid) && !seenIds.has(String(event.id))) {
      newEventIds.push(String(event.id));
    }
  }
  return newEventIds;
}

/**
 * Attach follow status and unseen event counts to resolved topics, and build
 * the full followed-topics list (including followed topics with 0 or 1 events
 * in the current time window so they never vanish from "关注话题").
 */
export function attachTopicFollows(db, ranking, raw, events) {
  const follows = listTopicFollows(db);
  if (!follows.length) {
    for (const topic of ranking.topics) {
      topic.followed = false;
      topic.newEventCount = 0;
      topic.newEventIds = [];
    }
    return { followedTopicCount: 0, followedTopicUpdates: 0, followingTopics: [] };
  }

  const byId = new Map(events.map((event) => [String(event.id), event]));
  const rawByKey = new Map((raw?.topics || []).map((topic) => [topic.key, topic]));
  const matchedFollowIds = new Set();

  for (const topic of ranking.topics) {
    const matched = matchTopicFollows(topic, follows);
    if (!matched.length) {
      topic.followed = false;
      topic.newEventCount = 0;
      topic.newEventIds = [];
      continue;
    }
    const seenIds = new Set();
    let followedAt = Infinity;
    for (const row of matched) {
      matchedFollowIds.add(row.topicId);
      for (const id of row.seenIds) seenIds.add(id);
      if (row.followedAt < followedAt) followedAt = row.followedAt;
    }
    const newEventIds = computeNewEvents(topic.eventIds, byId, seenIds);
    topic.followed = true;
    topic.newEventIds = newEventIds;
    topic.newEventCount = newEventIds.length;
    topic.followedAt = Number.isFinite(followedAt) ? followedAt : 0;
  }

  const extraFollowed = [];
  for (const row of follows) {
    if (matchedFollowIds.has(row.topicId)) continue;
    const rawTopic = rawByKey.get(row.key);
    const eventIds = rawTopic ? [...rawTopic.eventIds] : [];
    const newEventIds = computeNewEvents(eventIds, byId, row.seenIds);
    extraFollowed.push({
      key: row.key,
      label: rawTopic?.label || row.label,
      topicId: row.topicId,
      aliases: [],
      related: [],
      eventIds,
      count: eventIds.length,
      heat: rawTopic?.heat || 0,
      examples: rawTopic?.examples || [],
      followed: true,
      newEventIds,
      newEventCount: newEventIds.length,
      followedAt: row.followedAt,
    });
  }

  const followingTopics = [...ranking.topics.filter((topic) => topic.followed), ...extraFollowed]
    .sort((a, b) => Number(b.newEventCount > 0) - Number(a.newEventCount > 0)
      || b.newEventCount - a.newEventCount
      || b.count - a.count
      || b.heat - a.heat
      || (b.followedAt || 0) - (a.followedAt || 0)
      || a.key.localeCompare(b.key));

  return {
    followedTopicCount: followingTopics.length,
    followedTopicUpdates: followingTopics.filter((topic) => topic.newEventCount > 0).length,
    followingTopics,
  };
}

export function setTopicFollow(db, topicEntry, events, follow, now) {
  const key = normalizeRadarTopicKey(topicEntry?.key);
  if (!key) throw new Error('请选择有效话题');
  const topicId = topicEntry.topicId || topicIdForKey(key);
  const label = String(topicEntry.label || key).trim() || key;

  if (follow) {
    const byId = new Map(events.map((event) => [String(event.id), event]));
    const currentSeen = [...new Set((topicEntry.eventIds || [])
      .map((id) => byId.get(String(id)))
      .filter(Boolean)
      .map(canonicalEventId)
      .filter(Boolean))].slice(-MAX_SEEN_EVENT_IDS);

    const existing = matchTopicFollows(topicEntry, listTopicFollows(db));
    const followedAt = existing.length ? Math.min(...existing.map((row) => row.followedAt || now)) : now;
    const mergedSeen = new Set(currentSeen);
    for (const row of existing) {
      for (const id of row.seenIds) mergedSeen.add(id);
    }
    const seenList = [...mergedSeen].slice(-MAX_SEEN_EVENT_IDS);

    db.exec('BEGIN IMMEDIATE');
    try {
      db.prepare('INSERT OR IGNORE INTO radar_topic_entities VALUES(?,?,?,?,?)').run(topicId, key, label, now, now);
      db.prepare(`INSERT OR REPLACE INTO radar_topic_follows(topic_id, topic_key, label, followed_at, seen_event_ids, seen_at)
        VALUES(?,?,?,?,?,?)`).run(topicId, key, label, followedAt, JSON.stringify(seenList), now);
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return { ok: true, topicId, key, label, followed: true };
  }

  const { keys, ids } = topicIdentitySet({ ...topicEntry, key, topicId });
  let removed = 0;
  db.exec('BEGIN IMMEDIATE');
  try {
    const delById = db.prepare('DELETE FROM radar_topic_follows WHERE topic_id=?');
    const delByKey = db.prepare('DELETE FROM radar_topic_follows WHERE topic_key=?');
    for (const id of ids) removed += delById.run(id).changes;
    for (const k of keys) removed += delByKey.run(k).changes;
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  if (!removed) throw new Error('尚未关注该话题');
  return { ok: true, topicId, key, label, followed: false };
}

export function markTopicFollowSeen(db, topicEntry, events, now) {
  const key = normalizeRadarTopicKey(topicEntry?.key);
  if (!key) throw new Error('请选择有效话题');
  const follows = listTopicFollows(db);
  const matched = matchTopicFollows({ ...topicEntry, key, topicId: topicEntry.topicId || topicIdForKey(key) }, follows);
  if (!matched.length) throw new Error('尚未关注该话题');

  const byId = new Map(events.map((event) => [String(event.id), event]));
  const seen = new Set();
  for (const row of matched) {
    for (const id of row.seenIds) seen.add(id);
  }
  for (const id of topicEntry.eventIds || []) {
    const event = byId.get(String(id));
    if (!event) continue;
    const cid = canonicalEventId(event);
    if (cid) seen.add(cid);
  }
  const seenJson = JSON.stringify([...seen].slice(-MAX_SEEN_EVENT_IDS));
  const update = db.prepare('UPDATE radar_topic_follows SET seen_event_ids=?, seen_at=? WHERE topic_id=?');
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const row of matched) update.run(seenJson, now, row.topicId);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  return { ok: true, key, seen: (topicEntry.eventIds || []).length };
}
