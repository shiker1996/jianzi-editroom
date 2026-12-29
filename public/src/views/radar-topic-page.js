import {escapeHtml as esc} from "../core/ui.js";

const source=item=>item.origins?.map(o=>o.label).filter(Boolean).join(" · ")||item.sources||"来源未标注";
const eventButton=(event,body)=>`<button type="button" class="rt-event" data-open-event="${esc(event.id)}">${body}</button>`;

function statusTone(status){
  if(status==="新上榜")return "is-new";
  if(["快速升温","持续升温","重新活跃"].includes(status))return "is-rising";
  if(status==="逐渐回落")return "is-cooling";
  return "is-steady";
}

function formatBinTime(ms,binHours){
  const d=new Date(ms);
  const hh=String(d.getHours()).padStart(2,"0");
  const mm=String(d.getMinutes()).padStart(2,"0");
  if(binHours<=1)return `${hh}:${mm}`;
  return `${d.getMonth()+1}/${d.getDate()} ${hh}:${mm}`;
}

function sparklineHtml(series){
  if(!Array.isArray(series)||!series.length)return "";
  const max=Math.max(1,...series);
  return `<span class="rt-spark" aria-hidden="true">${series.map(n=>{
    const h=n>0?Math.max(18,Math.round(n/max*100)):8;
    return `<i class="${n>0?"has-val":""}" style="height:${h}%"></i>`;
  }).join("")}</span>`;
}

function evidenceExcerpt(item,quote){
  const text=String(item.summary||"").replace(/\s+/g," ").trim();
  if(!quote)return esc(text.slice(0,200));
  const index=text.indexOf(quote);
  if(index<0)return esc(quote);
  const end=index+quote.length;
  const before=text.slice(Math.max(0,index-120),index);
  const after=text.slice(end,end+100);
  return `${index>120?"…":""}${esc(before)}<mark>${esc(quote)}</mark>${esc(after)}${end+100<text.length?"…":""}`;
}

export function trendPanel(data,time,metric="events",selectedBin=-1){
  const trend=data?.topicTrend;
  if(!trend||!Array.isArray(trend.bins)||!trend.bins.length)return "";
  const mode=metric==="reports"?"reports":"events";
  const bins=trend.bins;
  const values=bins.map(b=>mode==="reports"?Number(b.reportCount||0):(b.events?.length||0));
  const maxVal=Math.max(1,...values);
  const selected=Number.isInteger(selectedBin)&&selectedBin>=0&&selectedBin<bins.length?selectedBin:-1;
  const deltaText=trend.delta>0?`+${trend.delta}`:String(trend.delta||0);
  const heatText=trend.heatDelta!=null?(trend.heatDelta>0?`+${trend.heatDelta}`:String(trend.heatDelta)):"—";
  const eventsById=new Map((data.items||[]).map(event=>[String(event.id),event]));
  const firstTime=formatBinTime(bins[0].start,trend.binHours);
  const midTime=formatBinTime(bins[Math.floor(bins.length/2)].start,trend.binHours);
  const endTime=formatBinTime(data.trendAt||bins.at(-1).start+trend.binHours*3600000,trend.binHours);
  const activeBin=selected>=0?bins[selected]:null;
  const activeIds=activeBin?(mode==="reports"?activeBin.reports||[]:activeBin.events||[]):[];
  const activeEvents=activeIds.map(id=>{
    const event=eventsById.get(String(id));
    const saved=trend.archived?.[id]?.[activeBin.start];
    if(saved)return `<div class="rt-event"><small>历史报道 · ${esc(time(saved.time))}</small><b>${esc(saved.title)}</b></div>`;
    return event?eventButton(event,`<small>事件最近更新 · ${time(event.time)}</small><b>${esc(event.eventCard?.conclusion||event.title)}</b>`):"";
  }).filter(Boolean);
  const binRange=bin=>`${formatBinTime(bin.start,trend.binHours)} – ${formatBinTime(bin.start+trend.binHours*3600000,trend.binHours)}`;
  return `<section class="rt-trend" id="rt-trend" data-metric="${mode}" data-selected-bin="${selected}">
    <div class="rt-trend-head">
      <div class="rt-trend-title">
        <h3>升温走势</h3>
        <span class="rt-status-badge ${statusTone(trend.status)}">${esc(trend.status||"保持活跃")}</span>
        ${trend.score>0?`<small class="rt-trend-score">升温指数 ${trend.score}</small>`:""}
      </div>
      <div class="rt-trend-switch" role="group" aria-label="走势指标">
        <button type="button" class="${mode==="events"?"primary-button":"ghost-button"}" data-trend-metric="events" aria-pressed="${mode==="events"}">活跃事件 · ${trend.events||0}</button>
        <button type="button" class="${mode==="reports"?"primary-button":"ghost-button"}" data-trend-metric="reports" aria-pressed="${mode==="reports"}">报道数 · ${trend.reportCount||0}</button>
      </div>
    </div>
    <div class="rt-trend-stats">
      <div><small>近 ${trend.windowHours}h 新增事件</small><strong>${trend.recent||0}</strong></div>
      <div><small>较前 ${trend.windowHours}h 变化</small><strong class="${trend.delta>0?"is-up":trend.delta<0?"is-down":""}">${esc(deltaText)}</strong></div>
      <div><small>新介入来源 / 总来源</small><strong>${trend.newSources||0} / ${trend.sourceCount||0}</strong></div>
      <div><small>热度均值变化</small><strong>${esc(heatText)}</strong></div>
    </div>
    <div class="rt-trend-bars" role="group" aria-label="分时走势柱图">
      ${bins.map((bin,i)=>{
        const val=values[i];
        const height=val>0?Math.max(12,Math.round(val/maxVal*100)):4;
        const tip=`${binRange(bin)}：${bin.events?.length||0} 个事件 · ${bin.reportCount||0} 篇报道`;
        return `<button type="button" class="rt-trend-bin${selected===i?" is-selected":""}${val>0?" has-value":""}" data-trend-bin="${i}" aria-pressed="${selected===i}" title="${esc(tip)}" aria-label="${esc(tip)}"><i style="height:${height}%"></i></button>`;
      }).join("")}
    </div>
    <div class="rt-trend-axis"><span>${esc(firstTime)}</span><span>${esc(midTime)}</span><span>${esc(endTime)}</span></div>
    ${activeBin?`<div class="rt-trend-detail">
      <div class="rt-trend-detail-head"><small>${esc(binRange(activeBin))} · ${activeBin.events?.length||0} 个事件 · ${activeBin.reportCount||0} 篇报道</small></div>
      ${activeEvents.length?activeEvents.join(""):`<p class="muted">该时段暂无报道。</p>`}
    </div>`:`<small class="rt-trend-hint">按报道时间统计，同一事件每时段只计一次。${Object.keys(trend.archived||{}).length?"含已退出当前列表的历史事件。":""}点击柱条查看详情。</small>`}
  </section>`;
}

function topicRelations(data){
  const active=data.topicRanking?.find(t=>t.key===data.activeTopic);
  if(!active)return "";
  const related=active.related||[],aliases=active.aliases||[];
  const others=data.topicRanking.filter(t=>t!==active);
  return `<div class="rt-relations">
    ${aliases.length?`<div class="rt-labels"><small>已合并</small>${aliases.map(a=>`<span>${esc(a.label)}</span>`).join("")}</div>`:""}
    ${related.length?`<div class="rt-labels"><small>相关话题</small>${related.map(t=>`<button class="text-button" data-rank-key="${esc(t.key)}">${esc(t.label)}</button>`).join("")}</div>`:""}
    <details><summary>管理话题合并</summary>
      ${aliases.map(a=>`<p><b>${esc(a.label)}</b> · ${({alias:"同义词",issue:"当前议题",merge:"手动合并"})[a.kind]||"相关"} · ${esc(a.reason)}
        <button class="text-button" data-topic-rule="block" data-peer="${esc(a.key)}">拆分并禁止再合并</button>
        ${a.kind==="merge"?`<button class="text-button" data-topic-rule="reset" data-peer="${esc(a.key)}">撤销手动合并</button>`:""}</p>`).join("")}
      <small>手动规则跨时间范围生效。只将长期指向同一对象的名称设为别名。</small>
      ${others.length?`<div class="rt-labels"><select aria-label="选择另一个话题" data-topic-peer><option value="">选择另一个话题</option>
        ${others.map(t=>`<option value="${esc(t.key)}">${esc(t.label)}</option>`).join("")}</select>
        <button class="ghost-button" data-topic-rule="merge">合并为别名</button>
        <button class="ghost-button" data-topic-rule="block">禁止合并</button>
        <button class="text-button" data-topic-rule="reset">恢复自动判断</button></div>`:""}
    </details></div>`;
}

export function topicDetail(data,time,error=""){
  const {brief,items=[]}=data;
  const followed=Boolean(data.activeTopicFollowed);
  const newEventIds=new Set((data.activeTopicNewEventIds||[]).map(String));
  const followActions=data.activeTopic?`<div class="rt-head-actions">
    <button type="button" class="${followed?"ghost-button":"primary-button"}" data-topic-follow="${followed?"0":"1"}" data-topic-key="${esc(data.activeTopic)}" aria-pressed="${followed}">${followed?"★ 已关注话题":"☆ 关注话题"}</button>
    ${followed&&newEventIds.size?`<button type="button" class="ghost-button" data-topic-follow-seen="${esc(data.activeTopic)}">标为已看 · ${newEventIds.size} 个新事件</button>`:""}
  </div>`:"";
  if(!items.length){
    return `<header><small>话题速读 · 当前列表暂无关联事件</small>
      <div class="rt-title-row"><h2># ${esc(data.topicLabel)}</h2>${followActions}</div>
      ${topicRelations(data)}
      <p class="muted">当前列表暂无关联事件。可切换上方「近3天」或「近7天」扩大范围，或保持关注等待新事件进入。</p>
    </header>
    ${trendPanel(data,time)}`;
  }
  const reports=new Map(items.flatMap(event=>event.items.map(item=>[Number(item.id),{item,event}])));
  const sources=new Set([...reports.values()].flatMap(({item})=>source(item).split(" · ")).filter(s=>s!=="来源未标注"));
  const refs=row=>`<details class="rt-refs"><summary>查看依据 · ${row.ids.length} 篇</summary>${row.ids.map(id=>{
    const ref=reports.get(id);
    if(!ref)return "";
    const {item,event}=ref;
    return eventButton(event,`<small>${esc(source(item))}</small><b>${esc(item.title)}</b><span>${evidenceExcerpt(item,row.quote)}</span>`);
  }).join("")}</details>`;
  const section=(key,label)=>`<section id="rt-${key}" class="rt-section">
    <div class="rt-section-head"><h3>${label}</h3>${brief[key].length?`<small>${brief[key].length} 项</small>`:""}</div>
    ${key==="angles"&&brief.angles.length?"<p class=\"rt-section-note\">选择方向会新建创作记录，并调用模型和联网搜索进行深研。</p>":""}
    <div class="${key==="angles"?"rt-cards":"rt-cards rt-cards-grid"}">${brief[key].map((row,i)=>`
    <article class="rt-card">${row.kind?`<span class="rt-voice-kind">${esc(row.kind)}</span>`:""}<h4>${esc(row.title)}</h4><p>${esc(row.text)}</p>
      ${key==="voices"&&row.quote?`<blockquote class="rt-quote">“${esc(row.quote)}”</blockquote>`:""}
      ${key==="angles"&&row.gap?`<p class="rt-gap"><span>待核实</span>${esc(row.gap)}</p>`:""}
      ${refs(row)}
      ${key==="angles"?`<button class="primary-button" data-research-angle="${i}">以此方向深度研判 · ${row.ids.length} 篇</button>`:""}
    </article>`).join("")||"<p class=\"rt-empty-inline\">现有素材不足以归纳这一项。</p>"}</div></section>`;
  const sorted=[...items].sort((a,b)=>Number(newEventIds.has(String(b.id)))-Number(newEventIds.has(String(a.id)))||b.time-a.time);
  const cited=new Set(brief?.summary?.ids.map(id=>reports.get(id)?.event));
  const highlights=sorted.filter(event=>newEventIds.has(String(event.id))||cited.has(event)).slice(0,4);
  for(const event of sorted){
    if(highlights.length>=4)break;
    if(!highlights.includes(event))highlights.push(event);
  }
  const timeline=sorted.map(event=>eventButton(event,`
    <small>${newEventIds.has(String(event.id))?`<mark class="rt-new-badge">关注后新增</mark> `:""}${cited.has(event)?"速读依据 · ":""}${time(event.time)} · ${event.items.length} 篇报道</small>
    <b>${esc(event.eventCard?.conclusion||event.title)}</b>
    ${event.eventCard?.background?`<span>${esc(event.eventCard.background.slice(0,150))}</span>`:""}`));
  const navItems={...(data.topicTrend?{trend:"升温走势"}:{}),events:"事件脉络",...(brief?{focus:"讨论焦点",voices:"各方观点",angles:"创作切口"}:{})};
  return `<header class="rt-detail-head">
    <div class="rt-meta-pills">
      <span class="rt-kicker">话题速读</span>
      <span>${items.length} 个事件</span>
      <span>${reports.size} 条素材</span>
      <span>去重 ${data.uniqueReports??reports.size} 篇</span>
      <span>${sources.size} 个来源</span>
    </div>
    <div class="rt-title-row"><h2># ${esc(data.topicLabel)}</h2>${followActions}</div>
    ${topicRelations(data)}
    ${brief?`<div class="rt-summary-card"><p>${brief.summary?esc(brief.summary.text):"此前速读的依据已超出当前范围，待新增事件后更新。"}</p>${brief.summary?refs(brief.summary):""}
      <small class="rt-summary-foot">AI 根据 ${brief.sampleSize||data.sampleSize} 篇素材归纳 · ${time(brief.generatedAt)} · 仅代表所引来源</small></div>`
      :`<p class="rt-summary-status" role="status">${error?`${esc(error)} <button class="text-button" data-brief-retry>重新分析</button>`:`正在分析 ${data.sampleSize} 篇素材，期间可先查看事件…`}</p>`}
    </header>
    <nav class="rt-anchor-nav">${Object.entries(navItems).map(([k,v])=>`<button class="text-button" data-brief-jump="${k}">${v}</button>`).join("")}</nav>
    ${trendPanel(data,time)}
    <section id="rt-events" class="rt-section"><div class="rt-section-head"><h3>事件脉络</h3><small>按最近更新倒序 · 共 ${sorted.length} 个</small></div>
      <div class="rt-timeline">${timeline.filter((_,i)=>highlights.includes(sorted[i])).join("")}</div>${timeline.length>4?`<details class="rt-more-events"><summary>展开其余 ${timeline.length-4} 个事件</summary><div class="rt-timeline">${timeline.filter((_,i)=>!highlights.includes(sorted[i])).join("")}</div></details>`:""}
    </section>
    ${brief?section("focus","讨论焦点")+section("voices","各方观点")+section("angles","创作切口"):""}`;
}

export function topicPage(data,time,scope,hours,category){
  const sort=data.topicSort||"popular";
  const ranks=(data.topicRanking||[]).map((t,i)=>{
    const trend=t.trend;
    const trendTag=trend&&(sort==="rising"||trend.delta>0)
      ?`<span class="rt-rank-delta ${statusTone(trend.status)}">${trend.delta>0?`+${trend.delta}`:esc(trend.status)}</span>`:"";
    const newTag=t.newEventCount>0?`<span class="rt-rank-new">+${t.newEventCount} 新</span>`:"";
    return `<button class="rt-rank" aria-pressed="${data.activeTopic===t.key}" data-rank-key="${esc(t.key)}" data-aliases="${esc((t.aliases||[]).map(a=>a.key).join(" "))}">
      <small class="rt-rank-no">${String(i+1).padStart(2,"0")}</small>
      <span class="rt-rank-body">
        <span class="rt-rank-top"><b>${t.followed?`<span class="rt-star" title="已关注话题">★</span> `:""}${esc(t.label)}</b><small>${t.count} 事件</small></span>
        <span class="rt-rank-sub">${trendTag}${newTag}${sparklineHtml(trend?.series)}</span>
      </span>
    </button>`;
  }).join("");
  const emptyText=sort==="rising"
    ?`当前时间范围内暂无升温话题。<button class="text-button" data-topic-sort="popular">查看热门榜</button>`
    :sort==="following"
      ?`还没有关注任何话题。在热门榜或升温榜点开感兴趣的话题，点击「关注话题」即可持续追踪新增事件。<button class="text-button" data-topic-sort="popular">去热门榜看看</button>`
      :`当前范围暂无两个以上事件共同提及的话题，试试扩大范围。`;
  return `<div class="rt-tools">
    <div class="rt-sort-tabs" role="group" aria-label="话题榜单视图">
      <button type="button" class="${sort==="popular"?"primary-button":"ghost-button"}" data-topic-sort="popular" aria-pressed="${sort==="popular"}">热门榜 · ${data.topicTotal||0}</button>
      <button type="button" class="${sort==="rising"?"primary-button":"ghost-button"}" data-topic-sort="rising" aria-pressed="${sort==="rising"}">升温榜 · ${data.risingTotal||0}</button>
      <button type="button" class="${sort==="following"?"primary-button":"ghost-button"}" data-topic-sort="following" aria-pressed="${sort==="following"}">关注话题 · ${data.followedTopicCount||0}${data.followedTopicUpdates?` · ${data.followedTopicUpdates} 新`:""}</button>
    </div>
    <div class="rt-tools-right">
      <div class="rt-hours-group" role="group" aria-label="时间范围">${[24,72,168].map(h=>`<button class="${h===hours?"primary-button":"ghost-button"}" data-rt-hours="${h}">${h===24?"近24小时":h===72?"近3天":"近7天"}</button>`).join("")}</div>
      <select data-rt-category aria-label="话题分类"><option value="">全部分类</option>${(data.categories||[]).map(c=>`<option ${category===c?"selected":""}>${esc(c)}</option>`).join("")}</select>
      <button class="text-button" data-rt-reset>重置范围</button>
    </div>
    <strong class="rt-scope-line">${esc(scope)}${data.rawTopicTotal>data.topicTotal?` · 已归并 ${data.rawTopicTotal-data.topicTotal} 项重复表达`:""}</strong>
  </div>
    ${ranks?`<div class="rt-layout"><aside class="panel"><input type="search" data-rt-search placeholder="搜索话题" aria-label="搜索话题">
      <div class="rt-list">${ranks}</div><p hidden data-rt-empty>没有匹配的话题</p></aside>
      <div class="panel rt-detail">${topicDetail(data,time)}</div></div>`:`<div class="radar-empty">${emptyText}</div>`}`;
}
