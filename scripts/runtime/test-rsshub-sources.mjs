import { parseFeedDocument } from '../../plugins/shared/feed-normalization.mjs';

const base = process.env.WORKBENCH_RSSHUB_URL || 'http://127.0.0.1:1200';
const routes = ['/solidot', '/readhub/daily', '/36kr/hot-list'];
let failed = false;
for (const route of routes) {
  try {
    const response = await fetch(new URL(route, base), { signal: AbortSignal.timeout(45000) });
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const feed = parseFeedDocument(await response.text(), route);
    if (!feed.items.length) throw new Error('empty feed');
    console.log(route, 'OK', feed.items.length);
  } catch (error) {
    failed = true;
    console.error(route, 'FAIL', error.message);
  }
}
process.exitCode = failed ? 1 : 0;
