import {distinctStories} from './radar-topic-reports.mjs';

const hour=3600000;
const eventKey=e=>String(e.canonicalId||e.id);
const timeOf=(item,event)=>Number(item.published||item.first_seen||event.time);
const sourcesOf=item=>item.origins?.length
  ?item.origins.map(o=>o.source||o.label).filter(Boolean)
  :String(item.sources||'').split(' · ').filter(Boolean);

function series(events,now,hours,history,previouslyListed){
  const windowHours=hours===24?6:24;
  const since=now-windowHours*hour;
  const before=since-windowHours*hour;
  const binHours=hours===24?1:hours===72?3:6;
  const start=now-hours*hour;
  const bins=Array.from({length:hours/binHours},(_,i)=>({
    start:start+i*binHours*hour,events:[],reports:[],reportCount:0
  }));
  const bucket=time=>bins[Math.floor((time-start)/(binHours*hour))]|| (time===now?bins.at(-1):null);
  const rows=events.flatMap(event=>(event?.items||[]).map(item=>({item,event,time:timeOf(item,event)})))
    .filter(r=>r.time>0&&r.time<=now).sort((a,b)=>a.time-b.time||a.item.id-b.item.id);
  // Count the earliest copy of a syndicated story, even when two event IDs refer to it.
  const stories=distinctStories(rows);
  const first=new Map(),sources=new Map();
  const recentIds=[];
  let recent=0,previous=0,reportCount=0,heatChange=0,heatSamples=0;
  for(const {event,item,time} of stories){
    const id=String(event.id),key=eventKey(event);
    const bin=bucket(time);
    if(bin){
      bin.reportCount++;
      reportCount++;
      if(!bin.reports.includes(id))bin.reports.push(id);
    }
    for(const name of sourcesOf(item))if(!sources.has(name))sources.set(name,time);
    if(first.has(key))continue;
    first.set(key,time);
    if(bin)bin.events.push(id);
    if(time>=since){recent++;recentIds.push(id);}
    else if(time>=before)previous++;
    const oldScore=history.get(id);
    if(oldScore!=null&&Number.isFinite(event.score)){
      heatChange+=event.score-oldScore;
      heatSamples++;
    }
  }
  const newSources=[...sources.values()].filter(t=>t>=since).length;
  const sourceCount=[...sources.values()].filter(t=>t>=start).length;
  const delta=recent-previous;
  const heatDelta=heatSamples?Math.round(heatChange/heatSamples):null;
  const isNew=!previouslyListed&&recent>=2&&recent===first.size;
  const status=isNew?'新上榜':delta>=2?'快速升温':delta>0?(previous?'持续升温':'重新活跃')
    :delta<0?'逐渐回落':recent?'保持活跃':'暂无新增';
  return {windowHours,since,binHours,bins,recent,previous,delta,newSources,sourceCount,
    heatDelta,events:bins.reduce((n,b)=>n+b.events.length,0),reportCount,status,
    recentIds:recentIds.reverse(),score:0};
}

export function topicTrends(db,ranking,events,now,hours=24){
  const byId=new Map(events.map(e=>[String(e.id),e]));
  const cutoff=now-(hours===24?6:24)*hour;
  const heat=db.prepare('SELECT score FROM radar_heat WHERE event_id=? AND observed<=? AND observed>? ORDER BY observed DESC LIMIT 1');
  const history=new Map();
  const listed=db.prepare('SELECT 1 FROM radar_topic_snapshots WHERE topic_id=? AND observed<? LIMIT 1');
  for(const topic of ranking.topics){
    const members=topic.eventIds.map(id=>byId.get(id));
    for(const id of topic.eventIds)if(!history.has(id))history.set(id,heat.get(id,cutoff,cutoff-hour)?.score);
    topic.trend=series(members,now,hours,history,!!listed.get(topic.topicId,cutoff));
  }
  const rising=ranking.topics.filter(t=>t.trend.delta>0);
  const peak=Math.max(1,...rising.map(t=>t.trend.recent));
  const sources=Math.max(1,...rising.map(t=>t.trend.newSources));
  for(const {trend:t} of rising){
    const growth=t.delta/(t.previous+t.recent);
    const score=40*t.recent/peak+30*growth+20*t.newSources/sources+
      10*Math.min(1,Math.max(0,t.heatDelta||0)/20);
    t.score=Math.round(score*10)/10;
  }
  rising.sort((a,b)=>b.trend.score-a.trend.score||b.trend.delta-a.trend.delta||b.heat-a.heat);
  return rising;
}

export function saveTopicSnapshots(db,topics,now){
  const stamp=Math.floor(now/hour)*hour;
  const write=db.prepare(`INSERT OR REPLACE INTO radar_topic_snapshots
    (topic_id,hour,observed,events,reports,sources,recent,previous,score) VALUES(?,?,?,?,?,?,?,?,?)`);
  db.exec('BEGIN IMMEDIATE');
  try{
    db.prepare('DELETE FROM radar_topic_snapshots WHERE hour<? OR hour=?').run(stamp-30*24*hour,stamp);
    for(const {topicId,trend:t} of topics)write.run(topicId,stamp,now,t.events,t.reportCount,t.sourceCount,t.recent,t.previous,t.score);
    db.exec('COMMIT');
  }catch(error){db.exec('ROLLBACK');throw error;}
}
