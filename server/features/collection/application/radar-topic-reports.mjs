import { cleanSummary } from './radar-catalog.mjs';

const normalize=value=>String(value??'').normalize('NFKC').toLowerCase().replace(/[\s\p{P}]+/gu,'');
const attribution=/表示|认为|回应|指出|强调|提到|坦言|承认|宣布|建议|称|预计|解释|我们|我发现|said|according to/i;

function shingles(text){
  const result=new Set();
  for(let i=0;i+5<=text.length;i++)result.add(text.slice(i,i+5));
  return result;
}

const reportText=summary=>cleanSummary(String(summary||'').replace(/\bimg src="[^"]*"(?:\s+[\w-]+="[^"]*")*/gi,' '),12000).replace(/(?:brbr|blockquote)/gi,' ').trim();
const itemNormCache=new WeakMap();

function normalizedItem(item){
  if(item&&typeof item==='object'){
    let cached=itemNormCache.get(item);
    if(!cached){
      cached={head:normalize(item.title),body:normalize(reportText(item.summary)),parts:null};
      itemNormCache.set(item,cached);
    }
    return cached;
  }
  return {head:normalize(item?.title),body:normalize(reportText(item?.summary)),parts:null};
}

export function distinctStories(rows){
  const unique=[];
  for(const row of rows){
    const norm=normalizedItem(row.item);
    const candidate={...row,id:Number(row.item.id),head:norm.head,body:norm.body,_norm:norm};
    if(!unique.some(other=>sameStory(candidate,other)))unique.push(candidate);
  }
  return unique;
}

function sameStory(a,b){
  if(a.id===b.id)return true;
  if(a.head&&a.head===b.head&&(!a.body||!b.body||a.body===b.body))return true;
  if(Math.min(a.body.length,b.body.length)<80)return false;
  if(a.body===b.body)return true;
  const threshold=a.head===b.head?0.68:0.9;
  if(a.head!==b.head&&Math.min(a.body.length,b.body.length)<threshold*Math.max(a.body.length,b.body.length))return false;
  const aParts=a._norm?(a._norm.parts??=shingles(a.body)):(a.parts??=shingles(a.body));
  const bParts=b._norm?(b._norm.parts??=shingles(b.body)):(b.parts??=shingles(b.body));
  let common=0;
  for(const part of aParts)if(bParts.has(part))common++;
  if(a.head===b.head&&common>=0.55*Math.min(aParts.size,bParts.size))return true;
  return common>=threshold*(aParts.size+bParts.size-common);
}

function excerpt(text,key,limit){
  if(text.length<=limit)return text;
  const chunks=text.match(/[^。！？\n]{1,220}[。！？]?/gu)||[];
  const ranked=chunks.map((line,i)=>({line,i,weight:
    (normalize(line).includes(key)?6:0)+(attribution.test(line)?3:0)+(i===0?2:0)}));
  const selected=[];
  let length=0;
  for(const chunk of ranked.sort((a,b)=>b.weight-a.weight||a.i-b.i)){
    if(length+chunk.line.length+1>limit)continue;
    selected.push(chunk);
    length+=chunk.line.length+1;
  }
  return selected.sort((a,b)=>a.i-b.i).map(x=>x.line).join('…');
}

export function topicReports(label,events){
  const key=normalize(label);
  const ordered=[...events].sort((a,b)=>b.time-a.time||String(a.id).localeCompare(String(b.id)));
  const candidates=ordered.flatMap((event,index)=>event.items.map(item=>{
    const title=String(item.title||'').trim();
    const text=reportText(item.summary);
    const head=normalize(title),body=normalize(text);
    return {id:Number(item.id),item,index,head,body,title,text,rank:head.includes(key)?2:body.includes(key)?1:0};
  }));
  const unique=[];
  for(const row of candidates.sort((a,b)=>b.rank-a.rank||b.text.length-a.text.length||a.id-b.id)){
    if(!unique.some(other=>sameStory(row,other)))unique.push(row);
  }
  const limit=Math.max(500,Math.min(1800,Math.floor(20000/Math.max(1,unique.length))));
  const reports=[];
  for(const rank of [2,1,0]){
    const groups=new Map();
    for(const row of unique.filter(r=>r.rank===rank)){
      if(!groups.has(row.index))groups.set(row.index,[]);
      groups.get(row.index).push(row);
    }
    const queues=[...groups.values()];
    for(let i=0;reports.length<40&&queues.some(g=>g[i]);i++){
      for(const group of queues){
        if(!group[i]||reports.length>=40)continue;
        const {id,item,index,title,text}=group[i];
        reports.push({id,updated:ordered[index].time,title:title.slice(0,200),
          source:String(item.origins?.map(o=>o.label).filter(Boolean).join('、')||item.sources||'').slice(0,100),
          role:item.role_override||item.role||[...new Set(item.origins?.map(o=>o.role).filter(Boolean))].join('、'),
          match:['事件标签','正文提及','标题提及'][rank],summary:excerpt(text,key,limit)});
      }
    }
  }
  return {reports,uniqueReports:unique.length,ids:[...new Set(candidates.map(r=>r.id))].sort((a,b)=>a-b)};
}
