import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../server/platform/core/store.mjs';
import { Radar } from '../server/features/collection/application/radar.mjs';
import { buildRadarTopicRanking, normalizeRadarTopicKey } from '../server/features/collection/application/radar-topic-ranking.mjs';

const account = {
  name: '话题排行测试号',
  description: '关注 AI 产品与职场变化',
  readerProfile: '开发者与知识工作者',
  contentPillars: ['AI 产品', '职场变化'],
};

test('话题排行按涉及事件数聚合关键词与引号话题，并过滤泛词', () => {
  const events = [
    {
      id: 'sleep-1', title: '刘胜与发文', score: 23,
      tags: { keywords: ['AI编程', '最新'] },
      eventCard: { conclusion: '刘胜与回应“大睡理论”', background: '“大睡理论”引发讨论', angles: ['“大睡理论”与职业选择'] },
    },
    {
      id: 'sleep-2', title: '大睡理论争议', score: 9,
      tags: { keywords: ['大睡理论', 'AI编程', '教程'] },
      eventCard: { conclusion: '批评者指出“大睡理论”存在前提错位', background: '', angles: [] },
    },
    {
      id: 'sleep-3', title: '限速与大睡', score: 3,
      tags: null,
      eventCard: { conclusion: '“大睡理论”持续爆火', background: '', angles: [] },
    },
    {
      id: 'code-1', title: 'Claude Code 配置', score: 12,
      tags: { keywords: ['claude code'] },
      eventCard: { conclusion: '配置说明', background: '', angles: [] },
    },
    {
      id: 'code-2', title: 'Claude Code 排障', score: 10,
      tags: { keywords: ['Claude Code'] },
      eventCard: { conclusion: '排障说明', background: '', angles: [] },
    },
  ];

  const ranking = buildRadarTopicRanking(events);
  const sleep = ranking.topics.find((topic) => topic.key === '大睡理论');
  assert.ok(sleep, '引号话题应进入排行');
  assert.equal(sleep.label, '大睡理论');
  assert.equal(sleep.count, 3, '同一事件中的关键词与引号重复只计一次');
  assert.deepEqual(sleep.eventIds, ['sleep-1', 'sleep-2', 'sleep-3']);
  assert.equal(sleep.heat, 23);
  assert.deepEqual(sleep.examples.map((example) => example.id), ['sleep-1', 'sleep-2']);
  assert.equal(ranking.topics[0].key, '大睡理论', '涉及事件更多的话题排在前面');

  const claude = ranking.topics.find((topic) => topic.key === 'claude code');
  assert.ok(claude);
  assert.equal(claude.count, 2);
  assert.equal(claude.label, 'Claude Code', '同一话题的不同大小写合并，展示保留大写写法');
  assert.equal(ranking.topics.some((topic) => topic.key === '最新'), false, '泛词不进入排行');
  assert.equal(ranking.topics.some((topic) => topic.key === '教程'), false, '泛词不进入排行');
  assert.equal(ranking.topics.some((topic) => topic.key === 'ai编程'), true);
  assert.deepEqual(claude.eventIds, ['code-1', 'code-2']);
  assert.equal(ranking.total, ranking.topics.length);

  const limited = buildRadarTopicRanking(events, { limit: 1 });
  assert.equal(limited.topics.length, 1);
  assert.equal(limited.total, ranking.total, '截断展示不改变总话题数');
  assert.equal(normalizeRadarTopicKey('  大睡理论  '), '大睡理论');
});

test('没有重复话题时排行返回空列表', () => {
  const ranking = buildRadarTopicRanking([
    { id: 'one', title: '事件一', tags: { keywords: ['独立话题'] } },
    { id: 'two', title: '事件二', tags: { keywords: ['另一个话题'] } },
  ]);
  assert.deepEqual(ranking, { topics: [], total: 0 });
});

function setup(t) {
  const now = Date.now();
  const store = new Store(':memory:');
  t.after(() => store.close());
  const radar = new Radar(store, null, () => false, { clock: () => now, accountContext: () => account });
  const events = [
    { id: 'e1', title: '大睡理论争议', score: 9, time: now, items: [{ id: 101, title: '大睡理论争议', url: 'https://example.org/e1', picked: 0 }] },
    { id: 'e2', title: '刘胜与发文', score: 23, time: now - 1000, items: [{ id: 102, title: '刘胜与发文', url: 'https://example.org/e2', picked: 0 }] },
    { id: 'e3', title: '限速与大睡', score: 3, time: now - 2000, items: [{ id: 103, title: '限速与大睡', url: 'https://example.org/e3', picked: 0 }] },
    { id: 'e4', title: '无关事件', score: 30, time: now - 3000, items: [{ id: 104, title: '无关事件', url: 'https://example.org/e4', picked: 0 }] },
  ];
  const write = store.db.prepare(`INSERT INTO radar_event_tags(event_id,fingerprint,tags_json,status,error,generated_at,updated_at)
    VALUES(?,?,?,'ready','',?,?)`);
  const tags = {
    e1: { keywords: ['大睡理论', 'AI编程'] },
    e2: { keywords: ['大睡理论', 'AI编程'] },
    e3: { keywords: ['大睡理论'] },
    e4: { keywords: ['教程'] },
  };
  for (const [id, value] of Object.entries(tags)) write.run(id, `fp-${id}`, JSON.stringify(value), now, now);
  radar._allEvents = () => ({ rows: [], result: null, events });
  return { radar };
}

test('雷达列表返回话题排行，topic 筛选不改写排行口径', (t) => {
  const { radar } = setup(t);
  const all = radar.list('events');
  assert.equal(all.total, 4);
  const sleep = all.topicRanking.find((topic) => topic.key === '大睡理论');
  assert.ok(sleep);
  assert.equal(sleep.count, 3);
  assert.equal(sleep.eventIds, undefined, '接口排行不暴露仅供服务端筛选使用的事件 ID');
  assert.equal(all.activeTopic, '');

  const filtered = radar.list('events', 0, { topic: ' 大睡理论 ' });
  assert.equal(filtered.total, 3);
  assert.equal(filtered.items.length, 3);
  assert.equal(filtered.activeTopic, '大睡理论');
  assert.ok(filtered.items.every((event) => ['e1', 'e2', 'e3'].includes(String(event.id))));
  const filteredTopic = filtered.topicRanking.find((topic) => topic.key === '大睡理论');
  assert.equal(filteredTopic.count, 3, '筛选后排行仍保持当前范围的全量口径');

  const missing = radar.list('events', 0, { topic: '不存在的话题' });
  assert.equal(missing.total, 4, '无效话题不会清空列表');
  assert.equal(missing.activeTopic, '');
  assert.equal(radar.list('events').total, 4, '查询不修改底层事件');
});

test('全榜支持第七名、引用校验、并发去重与缓存失效',async t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  for(const e of events)e.title='“测试甲”“测试乙”“测试丙”“测试丁”“测试戊”“测试己”“测试庚”';
  const data=radar.list('events',0,{topicPage:true});
  const topic=data.topicRanking[6].key;
  assert.equal(radar.list('events',0,{topic}).activeTopic,topic);
  const selected=radar.list('events',0,{topicPage:true,topic});
  const options={topic,digest:selected.digest};
  let calls=0;
  const models={async complete({purpose,messages}){
    calls++;
    assert.equal(purpose,'radar-topic-brief');
    const id=JSON.parse(messages[1].content).reports[0].id;
    const row={title:'方向',text:'内容',ids:[id]};
    return {summary:row,voices:[{...row,ids:[9999]}],focus:[row],angles:[row]};
  }};
  const [first,second]=await Promise.all([radar.analyzeTopic('events',options,models),radar.analyzeTopic('events',options,models)]);
  assert.deepEqual(first,second);
  assert.equal(first.voices.length,0);
  assert.equal(first.angles.length,1);
  assert.deepEqual(radar.list('events',0,{topicPage:true,topic}).brief,first);
  await radar.analyzeTopic('events',options,models);
  assert.equal(calls,1);
  for(const e of events)e.items[0].summary='更新报道';
  assert.equal(radar.list('events',0,{topicPage:true,topic}).brief.generatedAt,first.generatedAt);
  await assert.rejects(radar.analyzeTopic('events',options,models),/素材已更新/);
});

test('无效速读不写入缓存，时间范围无结果不泄漏全部事件',async t=>{
  const {radar}=setup(t);
  const data=radar.list('events',0,{topicPage:true});
  await assert.rejects(radar.analyzeTopic('events',{topic:data.activeTopic,digest:data.digest},{complete:async()=>({summary:{text:'无来源',ids:[999]}})}),/缺少有效/);
  assert.equal(radar.list('events',0,{topicPage:true}).brief,null);
  for(const event of radar._allEvents().events)event.time-=48*3600000;
  assert.equal(radar.list('events',0,{topicPage:true,hours:24}).items.length,0);
});

test('近24小时首次全榜补刷，旧事件退出、摘要改变均不重算，新增事件只刷新命中话题',async t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  const calls=[];
  radar.models={async complete({messages,purpose}){
    if(purpose==='radar-topic-relations')return {pairs:JSON.parse(messages[1].content).pairs.map(({i})=>({i,kind:'none',confidence:1,reason:'不同话题'}))};
    const {label,reports}=JSON.parse(messages[1].content);
    calls.push(label);
    const ids=reports.map(r=>r.id);
    return {summary:{text:'摘要',ids},angles:[{title:'方向',text:'内容',ids}]};
  }};
  radar.queue.start();
  t.after(()=>radar.stop());
  await radar.fillDailyBriefs();
  assert.deepEqual(calls,['大睡理论','AI编程']);
  events[2].time-=25*3600000;
  events[0].items[0].summary='修订';
  await radar.fillDailyBriefs();
  assert.equal(calls.length,2);
  const page=radar.list('events',0,{topicPage:true,topic:'大睡理论'});
  assert.equal(page.total,2);
  assert.equal(page.brief.summary,null);
  assert.deepEqual(page.brief.angles,[]);
  assert.equal(radar.list('events',0,{topicPage:true,hours:72,topic:'大睡理论'}).total,3);
  events[3].title='“AI编程”有新进展';
  await radar.fillDailyBriefs();
  await radar.fillDailyBriefs();
  assert.deepEqual(calls,['大睡理论','AI编程','AI编程']);
});

test('话题分析优先直接报道，合并重复内容，保留同标题的不同报道与后段发言',async t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  const english='We are reviewing the proposal because our users need better support for longer technical documents in the editor.';
  const article='本周新功能上线。'.repeat(300)+'维护者表示，AI编程需要完整的验收测试。';
  events[0].items=[
    {id:101,title:'行业动态',summary:'社区新闻'},
    {id:111,title:'AI编程：开发者实践',summary:article},
    {id:112,title:'AI 编程：开发者实践',summary:article},
    {id:113,title:'转载',summary:article},
    {id:114,title:'行业动态',summary:english},
  ];
  const options={topicPage:true,topic:'AI编程'};
  const data=radar.list('events',0,options);
  assert.equal(data.uniqueReports,4);
  const models={async complete({messages}){
    const {reports}=JSON.parse(messages[1].content);
    assert.equal(reports[0].id,111);
    assert.match(reports[0].summary,/完整的验收测试/);
    assert.ok(!reports.some(r=>[112,113].includes(r.id)));
    const row={title:'维护者',text:'重视验收',kind:'使用反馈',ids:[111],quote:'AI编程需要完整的验收测试'};
    return {summary:row,voices:[row,row,{...row,quote:'不存在的引文和发言'},{...row,ids:[101]},{...row,text:'产品团队说明',quote:english,ids:[114]}]};
  }};
  const brief=await radar.analyzeTopic('events',{...options,digest:data.digest},models);
  assert.equal(brief.voices.length,2);
  assert.equal(brief.voices[1].quote,english);
  assert.equal(brief.voices[0].kind,'使用反馈');
  assert.deepEqual(brief.voices[0].ids,[111]);
});

test('具体议题只在相同事件范围归并，别名可查，拆分规则在重算后仍生效',async t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  events[0].title=events[1].title='“年底”“额度重置”';
  const opts={topicPage:true,topic:'年底'};
  const initial=radar.list('events',0,opts);
  let calls=0;
  const models={complete:async({messages,purpose})=>{
    assert.equal(purpose,'radar-topic-relations');
    calls++;
    return {pairs:JSON.parse(messages[1].content).pairs.map(({i,a,b})=>({
      i,kind:[a,b].includes('年底')&&[a,b].includes('额度重置')?'issue':'related',
      confidence:0.99,reason:'测试'
    }))};
  }};
  const stats=await radar.refreshTopicRelations(models);
  assert.equal(stats.total,initial.topicTotal-1);
  const merged=radar.list('events',0,opts);
  const main=merged.topicRanking.find(t=>t.key==='额度重置');
  assert.equal(merged.activeTopic,'额度重置');
  assert.equal(main.count,2);
  assert.ok(main.related.length);
  assert.equal(main.topicId,initial.topicRanking.find(t=>t.key==='额度重置').topicId);
  assert.equal((await radar.refreshTopicRelations(models)).judged,0);
  assert.equal(calls,1);
  const rule={a:'年底',b:'额度重置'};
  radar.changeTopicRule({...rule,action:'block'});
  assert.equal(radar.list('events',0,opts).activeTopic,'年底');
  radar.changeTopicRule({...rule,action:'reset'});
  assert.equal(radar.list('events',0,opts).activeTopic,'额度重置');
  events[2].title='“年底”另一件事';
  assert.equal(radar.list('events',0,opts).activeTopic,'年底');
  assert.equal(radar.db.prepare('SELECT count(*) n FROM radar_topic_members').get().n>0,true);
});

test('手动别名先取事件并集后去重，阻止通过第三个词传递合并',t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  events[0].title=events[1].title='“AI Coding”“智能编程”';
  const rule=(a,b,action)=>radar.changeTopicRule({a,b,action});
  rule('AI Coding','AI编程','merge');
  rule('智能编程','AI编程','merge');
  rule('智能编程','AI Coding','block');
  const current=()=>radar.list('events',0,{topicPage:true,topic:'AI Coding'});
  assert.ok(current().topicRanking.every(t=>t.aliases.length<=1));
  rule('智能编程','AI编程','reset');
  events[0].title='“AI Coding”';
  events[1].title='更新';
  events[3].title='“AI Coding”';
  assert.equal(current().total,3);
  assert.equal(current().topicRanking.find(t=>t.key===current().activeTopic).count,3);
  events[0].title='更新';
  assert.equal(current().total,3,'单次别名也计入已确认的统一话题');
  const id=current().topicRanking.find(t=>t.key===current().activeTopic).topicId;
  events[3].title='不再包含别名';
  assert.equal(current().total,2);
  assert.equal(current().topicRanking.find(t=>t.key===current().activeTopic).topicId,id);
});

test('关系模型失败保留原榜，低置信度与泛词永久别名降级为关联',async t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  events[0].title=events[1].title='“年底”“额度重置”';
  const count=radar.list('events').topicTotal;
  const failed=await radar.refreshTopicRelations({complete:async()=>{throw Error('离线');}});
  assert.equal(failed.total,count);
  assert.ok(failed.warnings.length);
  const stats=await radar.refreshTopicRelations({complete:async({messages})=>({
    pairs:JSON.parse(messages[1].content).pairs.map(({i,a,b})=>({i,kind:'alias',
      confidence:[a,b].includes('年底')?1:0.5,reason:'判断'}))
  })});
  assert.equal(stats.total,count);
});

test('时间修饰词仅在每个事件标题都组合出现时归并，新增不同背景即解除',t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  for(const e of events.slice(0,2)){
    e.title='“月末”“产品促销”';
    e.items[0].title='月末产品促销计划';
  }
  const current=()=>radar.list('events',0,{topicPage:true,topic:'月末'});
  assert.equal(current().activeTopic,'产品促销');
  events[1].items[0].title='月末财报';
  assert.equal(current().activeTopic,'月末');
});

test('话题升温按近窗对比前窗排序，写入快照后不再误判新上榜',t=>{
  const hour=3600000;
  const now=Math.floor(Date.now()/hour)*hour+30*60000;
  const store=new Store(':memory:');
  t.after(()=>store.close());
  const radar=new Radar(store,null,()=>false,{clock:()=>now,accountContext:()=>account});
  const events=[
    {id:'r1',title:'“Agent协议”规范草案发布',score:22,time:now-hour,items:[
      {id:201,title:'Agent协议规范草案发布',summary:'新协议正式公开',published:now-hour,origins:[{source:'hn',label:'HN'}]},
      {id:202,title:'Agent协议规范草案发布',summary:'新协议正式公开',published:now-hour+60000,origins:[{source:'rss:a',label:'站点A'}]},
    ]},
    {id:'r2',title:'“Agent协议”获得主流IDE支持',score:28,time:now-2*hour,items:[
      {id:203,title:'主流IDE支持Agent协议',summary:'多家厂商跟进',published:now-2*hour,origins:[{source:'rss:b',label:'站点B'}]},
    ]},
    {id:'r3',title:'“旧话题”回顾一',score:15,time:now-8*hour,items:[
      {id:204,title:'旧话题回顾一',summary:'早期讨论',published:now-8*hour,origins:[{source:'hn',label:'HN'}]},
    ]},
    {id:'r4',title:'“旧话题”回顾二',score:14,time:now-9*hour,items:[
      {id:205,title:'旧话题回顾二',summary:'继续讨论',published:now-9*hour,origins:[{source:'hn',label:'HN'}]},
    ]},
  ];
  radar._allEvents=()=>({rows:[],result:null,events});

  const rising=radar.list('events',0,{topicPage:true,topicSort:'rising',hours:24});
  assert.equal(rising.topicSort,'rising');
  assert.equal(rising.topicTotal,2,'热门榜总数保留全部两个话题');
  assert.equal(rising.risingTotal,1,'仅近窗有净增的话题进入升温榜');
  assert.equal(rising.topicRanking.length,1);
  assert.equal(rising.topicRanking[0].key,'agent协议');
  assert.equal(rising.topicRanking[0].trend.status,'新上榜');
  assert.equal(rising.topicRanking[0].trend.delta,2);
  assert.ok(rising.topicRanking[0].trend.score>0);
  assert.equal(rising.topicTrend.reportCount,2,'同文转载去重后不重复计入报道数');
  assert.equal(rising.topicTrend.newSources,2);

  radar.snapshotTopics(now-7*hour);
  const afterSnap=radar.list('events',0,{topicPage:true,topicSort:'rising',hours:24});
  assert.equal(afterSnap.topicRanking[0].trend.status,'快速升温','已有历史快照后不再标为新上榜');
  assert.equal(store.db.prepare('SELECT count(*) n FROM radar_topic_snapshots').get().n,2);
});

test('话题关注追踪新增事件、支持标为已看、跨合并保持并在少事件时留在关注榜',t=>{
  const {radar}=setup(t);
  const events=radar._allEvents().events;
  const now=radar.now();

  const followed=radar.followTopic({topic:'AI编程',follow:true});
  assert.equal(followed.followed,true);
  let page=radar.list('events',0,{topicPage:true,topic:'AI编程'});
  assert.equal(page.activeTopicFollowed,true);
  assert.equal(page.followedTopicCount,1);
  assert.equal(page.followedTopicUpdates,0);
  assert.deepEqual(page.activeTopicNewEventIds,[]);

  // 新增一个关联事件后，未读新事件计数递增
  events[3].title='“AI编程”新评测出炉';
  page=radar.list('events',0,{topicPage:true,topicSort:'following'});
  assert.equal(page.followedTopicCount,1);
  assert.equal(page.followedTopicUpdates,1);
  assert.equal(page.topicRanking[0].key,'ai编程');
  assert.equal(page.topicRanking[0].newEventCount,1);
  assert.deepEqual(page.activeTopicNewEventIds,['e4']);

  // 标为已看后清零
  radar.markTopicSeen({topic:'AI编程'});
  page=radar.list('events',0,{topicPage:true,topicSort:'following'});
  assert.equal(page.followedTopicUpdates,0);
  assert.equal(page.topicRanking[0].newEventCount,0);

  // 手动合并别名后关注状态不丢失
  events[0].title='“AI Coding”实践';
  events[1].title='“AI Coding”复盘';
  radar.changeTopicRule({a:'AI Coding',b:'AI编程',action:'merge'});
  const mergedPage=radar.list('events',0,{topicPage:true,topicSort:'following'});
  assert.equal(mergedPage.followedTopicCount,1);
  assert.equal(mergedPage.topicRanking[0].followed,true);
  assert.equal(mergedPage.topicRanking[0].aliases.length,1);

  // 即使当前 24h 窗口没有事件，关注榜仍保留该话题且允许取消关注
  for(const e of events)e.time=now-48*3600000;
  const zeroPage=radar.list('events',0,{topicPage:true,topicSort:'following',hours:24});
  assert.equal(zeroPage.topicTotal,0,'热门榜在24h无事件时为空');
  assert.equal(zeroPage.followedTopicCount,1,'关注榜仍保留已关注话题');
  assert.equal(zeroPage.items.length,0);
  assert.equal(zeroPage.digest,undefined,'0事件时不触发速读生成');

  const unfollowed=radar.followTopic({topic:'AI编程',follow:false});
  assert.equal(unfollowed.followed,false);
  assert.equal(radar.list('events',0,{topicPage:true,topicSort:'following',hours:24}).followedTopicCount,0);
  assert.throws(()=>radar.followTopic({topic:'AI编程',follow:false}),/尚未关注/);
});

test('首报在窗口外的事件仍按每小时进展展示，旧目录历史不改变新增事件与当前列表',async t=>{
  const hour=3600000;
  const {radar}=setup(t);
  const now=radar.now(),db=radar.db;
  const events=radar._allEvents().events;
  events[0].items=[
    {id:101,title:'首次报道',published:now-30*hour},
    {id:501,title:'进展一',published:now-9*hour},
    {id:502,title:'进展二',first_seen:now-hour},
    {id:503,title:'进展三',published:now-hour+30000},
    {id:504,title:'进展三',published:now-hour+31000},
  ];
  events[1].items[0].published=now-32*hour;
  const opts={topicPage:true,hours:24,topic:'ai编程'};
  const current=()=>radar.list('events',0,opts);
  const before=current();
  assert.equal(before.topicTrend.events,1);
  assert.equal(before.topicTrend.reportCount,3);
  assert.equal(before.topicTrend.recent,0);
  assert.equal(before.topicTrend.previous,0);
  assert.deepEqual(before.topicTrend.bins[15].events,['e1']);
  assert.deepEqual(before.topicTrend.bins[23].events,['e1']);
  assert.equal(before.topicTrend.bins[23].reportCount,2);
  const topicId=before.topicRanking.find(t=>t.key===opts.topic).topicId;
  db.prepare('INSERT INTO radar_topic_entities VALUES(?,?,?,?,?)').run(topicId,opts.topic,'AI编程',now-hour,now);
  db.prepare('INSERT INTO radar_topic_members VALUES(?,?,?,?)').run(topicId,'past',now-hour,now);
  db.prepare('INSERT INTO radar_event_card_versions(canonical_id,revision,card_json,item_ids_json,created_at) VALUES(?,?,?,?,?)')
    .run('past',1,'{}','["601","602","603"]',now-hour);
  const add=db.prepare('INSERT INTO radar_items(id,url,title,published,first_seen,last_seen) VALUES(?,?,?,?,?,?)');
  for(const [id,title,age] of [[601,'历史报道',24],[602,'窗口之外',25],[603,'进展二',1]])
    add.run(id,'https://example.org/'+id,title,now-age*hour,now,now);
  const after=current();
  assert.equal(after.topicTrend.events,2);
  assert.equal(after.topicTrend.reportCount,4);
  assert.equal(after.topicTrend.bins[0].events[0],'history:past');
  assert.equal(after.topicTrend.recent,0);
  assert.equal(after.topicTrend.score,before.topicTrend.score);
  assert.equal(after.digest,before.digest);
  assert.equal(after.items.length,2);
  const {trendPanel}=await import('../public/src/views/radar-topic-page.js');
  assert.match(trendPanel(after,String,'events',0),/历史报道/);
  assert.doesNotMatch(trendPanel(after,String,'events',0),/data-open-event="history:/);
  assert.equal(radar.list('events',0,{...opts,allRelevance:true}).topicTrend.events,1);
  assert.equal(radar.list('events',0,{...opts,hours:72}).topicTrend.reportCount,7);
});
