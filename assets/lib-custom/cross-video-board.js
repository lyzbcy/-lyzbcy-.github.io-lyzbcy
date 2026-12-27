/* Standalone deterministic analysis of the existing public content registry. No dependencies. */
(function(root,factory){
  const api=factory(); if(typeof module!=="undefined"&&module.exports) module.exports=api;
  else { root.LaoyuVideoSignals=api; const run=()=>api.mount(document.getElementById("cross-video-board")); if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",run,{once:true}); else run(); }
})(typeof globalThis!=="undefined"?globalThis:this,function(){
  "use strict";
  const H=3600000, DAY=24*H;
  const P={
    douyin:["抖音","播放","国内"],bilibili:["B站","播放","国内"],kuaishou:["快手","播放","国内"],
    wechat_channels:["视频号","播放","国内"],xiaohongshu:["小红书","浏览","国内"],weibo:["微博","帖子阅读","国内"],
    youtube:["YouTube","观看","海外"],x:["X","帖子曝光","海外"],tiktok:["TikTok","观看","海外"]
  };
  // Windows match the registry contract. Early observations are quarantined and never qualify.
  const WINDOWS=[{key:"d1",title:"发布后 24 小时",hours:24,slack:1,min:10,official:true},{key:"d7",title:"发布后 7 天",hours:168,slack:1,min:10,official:true},{key:"early",title:"约 15 小时 · 探索",hours:15,slack:3,min:3,official:false}];
  const clock=s=>typeof s==="string"&&/(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
  function bestObs(p,w,now){
    let best=null,gap=Infinity; const pub=clock(p.published_at);
    if(!Number.isFinite(pub))return null;
    for(const s of Array.isArray(p.snapshots)?p.snapshots:[]){
      if(s.publication_id!==p.id)continue;
      const end=clock(s.data_as_of), seen=clock(s.observed_at), value=s.metrics&&s.metrics.views;
      if(!Number.isFinite(end)||!Number.isFinite(seen)||seen>now||end>seen||end<pub||!Number.isSafeInteger(value)||value<0)continue;
      const h=(end-pub)/H, delta=Math.abs(h-w.hours);
      if(delta>w.slack)continue;
      if(delta<gap||(delta===gap&&(!best||seen<best.observed))){
        const metrics={}; for(const k of ["likes","comments","favorites","shares","follower_gain"]){const n=s.metrics[k];metrics[k]=Number.isSafeInteger(n)&&n>=0?n:null;}
        best={value,age:h,asOf:s.data_as_of,observed:seen,metrics}; gap=delta;
      }
    }
    return best;
  }
  function trafficKind(p){
    const mark=String(p.traffic_type||p.traffic_source||"").trim().toLowerCase();
    if(["organic","natural","organic_recommendation"].includes(mark))return "自然推荐（已标注）";
    if(["platform_assist","platform_free_boost","official_free_boost"].includes(mark))return "平台免费助推";
    if(["paid","creator_paid","paid_promotion"].includes(mark))return "创作者付费投流";
    if(["boosted","promoted","boost_unknown"].includes(mark)||p.promoted===true)return "有助推，来源未明";
    return "流量来源未记录";
  }
  function analyze(data,now=Date.now(),scope="combined"){
    if(!data||!Array.isArray(data.contents))throw Error("快照没有作品登记");
    const latest=clock(data.generated_at), idCounts=new Map, owners=new Map, publicIds=new Map, records=[], platformTotals={}, dates={};
    // Any duplicated identity (including a conflicting mapping) is excluded rather than double-counted.
    for(const c of data.contents){
      if(!c||!c.id)continue; idCounts.set(c.id,(idCounts.get(c.id)||0)+1);
      for(const p of c.publications||[]){
        if(!p||p.format!=="video"||p.status!=="published")continue;
        const k=p.platform+"\u001f"+p.native_id;
        owners.set(k,(owners.get(k)||0)+1); publicIds.set(p.id,(publicIds.get(p.id)||0)+1);
      }
    }
    let published=0;
    for(const c of data.contents){
      if(!c||!c.id||idCounts.get(c.id)!==1)continue;
      const den=new Set, channelCounts=new Map, pubs=[];
      for(const p of c.publications||[]){
        if(!p||p.format!=="video"||p.status!=="published"||!p.platform)continue;
        den.add(p.platform); channelCounts.set(p.platform,(channelCounts.get(p.platform)||0)+1); published++;
        platformTotals[p.platform]=(platformTotals[p.platform]||0)+1;
        const validTime=clock(p.latest&&p.latest.data_as_of); if(Number.isFinite(validTime)&&validTime<=now)dates[p.platform]=Math.max(dates[p.platform]||0,validTime);
      }
      for(const p of c.publications||[]){
        if(!p||p.format!=="video"||p.status!=="published"||!(p.platform in P)||p.content_id!==c.id||typeof p.native_id!=="string"||!p.native_id||!p.account_label||!p.id)continue;
        if(scope==="natural"&&trafficKind(p)!=="自然推荐（已标注）")continue; // total registered channels stays unchanged
        if(owners.get(p.platform+"\u001f"+p.native_id)!==1||publicIds.get(p.id)!==1||channelCounts.get(p.platform)!==1)continue;
        pubs.push(p);
      }
      if(den.size)records.push({id:c.id,title:c.title||c.id,den:[...den],pubs});
    }
    const sections=WINDOWS.map(w=>{
      const populations=new Map, sampleCounts={}, rows=[];
      for(const c of records)for(const p of c.pubs){
        const value=bestObs(p,w,now); if(!value)continue;
        const key=JSON.stringify([p.platform,p.account_label]);
        if(!populations.has(key))populations.set(key,[]);
        populations.get(key).push({id:c.id,title:c.title,platform:p.platform,url:p.url,traffic:trafficKind(p),pub:clock(p.published_at),...value});
        sampleCounts[p.platform]=(sampleCounts[p.platform]||0)+1;
      }
      const per=new Map;
      for(const pop of populations.values())for(const item of pop){
        const peers=pop.filter(r=>Math.abs(r.pub-item.pub)<=45*DAY); // same account/platform/format/unit/window; +/-45 days
        const less=peers.filter(y=>y.value<item.value).length;
        const rank=1+peers.filter(y=>y.value>item.value).length;
        const n=peers.length;
        // Fraction strictly beaten, not made-up precision from tiny pools. Ties do not beat peers.
        const share=n>1?less/(n-1):0;
        if(!per.has(item.id))per.set(item.id,[]);
        per.get(item.id).push({...item,n,rank,share,qualified:n>=w.min&&item.value>0&&(w.official?share>=0.8:less===n-1)});
      }
      for(const c of records){
        const all=per.get(c.id)||[], wins=all.filter(v=>v.qualified);
        if(wins.length<2)continue;
        rows.push({id:c.id,title:c.title,total:c.den.length,wins,all,coversAll:c.den.every(p=>wins.some(v=>v.platform===p))});
      }
      rows.sort((a,b)=>Number(b.coversAll)-Number(a.coversAll)||b.wins.length-a.wins.length||a.title.localeCompare(b.title,"zh-CN"));
      return {w,rows,sampleCounts};
    });
    return {generatedAt:data.generated_at,generatedMs:latest,stale:!Number.isFinite(latest)||latest>now||now-latest>48*H,counts:{works:records.length,published},platformTotals,dates,sections};
  }
  function safeUrl(s,platform){
    const domains={douyin:["www.douyin.com","v.douyin.com"],bilibili:["www.bilibili.com","b23.tv"],xiaohongshu:["www.xiaohongshu.com","xhslink.com"],youtube:["www.youtube.com","youtu.be","youtube.com"],x:["x.com","twitter.com"],wechat_channels:["channels.weixin.qq.com","weixin.qq.com"],weibo:["weibo.com","www.weibo.com","m.weibo.cn"],kuaishou:["www.kuaishou.com","v.kuaishou.com"],tiktok:["www.tiktok.com"]};
    try{const u=new URL(s);if(u.protocol!=="https:"||u.username||u.password||u.port||u.search||u.hash||!(domains[platform]||[]).includes(u.hostname))return null;return u.href}catch{return null}
  }
  async function mount(board){
    if(!board)return;
    const section=board.querySelector("[data-cvb-results]"), state=board.querySelector("[data-cvb-status]");
    const el=(tag,text,cls)=>{const t=document.createElement(tag);if(text!=null)t.textContent=text;if(cls)t.className=cls;return t};
    try{
      const response=await fetch(board.dataset.snapshot,{cache:"no-cache",credentials:"omit"});if(!response.ok)throw Error();
      const source=await response.json(),now=Date.now(),r=analyze(source,now),natural=analyze(source,now,"natural"); section.replaceChildren();
      const date=Number.isFinite(r.generatedMs)?new Date(r.generatedMs).toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai"}):"未知";
      state.textContent=(r.stale?"历史快照（非今日）":"快照日期")+"："+date+" · "+r.counts.works+" 条母稿 / "+r.counts.published+" 条已发布视频稿件。不含图文改编。快照更新不等于每个平台都已刷新。";
      const seen=(k=>P[k]?P[k][0]:k); const metric=k=>P[k]?P[k][1]:"原生指标";
      function renderRow(row,s){
        const wrap=el("article",null,"cvb-case");wrap.append(el("h5",row.title));
        wrap.append(el("p",(s.w.official?(row.coversAll?"所有已登记视频渠道均达标":"多平台达标"):"小样本观察，不进优秀榜")+" · "+row.wins.length+" / "+row.total+" 个已登记视频渠道 · "+s.w.title,"cvb-meta"));
        const lis=el("ul"); for(const v of row.wins){const li=el("li");const u=safeUrl(v.url,v.platform);
          const platform=el(u?"a":"strong",seen(v.platform));if(u){platform.href=u;platform.rel="noopener noreferrer";platform.target="_blank"}li.append(platform,document.createTextNode("（"+P[v.platform][2]+"）："+v.value.toLocaleString("zh-CN")+" "+metric(v.platform)+"，第 "+v.rank+"/"+v.n+"，发布后 "+v.age.toFixed(1)+" 小时；采样 "+v.asOf.slice(0,10)+"。"));li.append(el("small",v.traffic,"cvb-signals"));const facts=[["likes","点赞"],["comments","评论"],["favorites","收藏"],["shares","分享"],["follower_gain","作品归因涨粉"]].filter(([k])=>v.metrics[k]!=null).map(([k,t])=>t+" "+v.metrics[k]); if(facts.length)li.append(el("small",facts.join(" · "),"cvb-signals"));lis.append(li)
        } wrap.append(lis);return wrap;
      }
      const official=r.sections.filter(s=>s.w.official);
      for(const [label,flag] of [["所有已登记渠道都优秀",true],["至少两个平台优秀（非全渠道）",false]]){
        section.append(el("h4","综合表现 · "+label));let count=0;for(const s of official)for(const row of s.rows.filter(v=>v.coversAll===flag)){section.append(renderRow(row,s));count++}
        if(!count)section.append(el("p","暂未验证出符合条件的作品。样本不足不等于作品表现差。","cvb-empty"));
      }
      const early=r.sections.find(s=>!s.w.official);section.append(el("h4","值得继续观察"));
      if(early.rows.length)early.rows.forEach(row=>section.append(renderRow(row,early)));else section.append(el("p","暂无双平台同窗领先的小样本候选。","cvb-empty"));
      const organic=el("details");organic.className="cvb-organic";organic.append(el("summary","另看可证实的自然推荐表现"));let nOrganic=0;for(const s of natural.sections.filter(s=>s.w.official))for(const row of s.rows){organic.append(renderRow(row,s));nOrganic++}if(!nOrganic)organic.append(el("p","暂无可验证结果。只有平台或发稿记录明确标注为自然的作品才参加这个单独对比；缺流量来源不视为自然。"));section.append(organic);
      const detail=el("details");detail.append(el("summary","各平台覆盖与判定口径"));detail.append(el("p","每个平台只和同账号、发布时间相差不超过 45 天的视频比。正式榜在 24 小时或 7 天（各 ±1 小时）单独算；同一窗口每个平台至少有 10 条可比作品，且该作品严格超过至少 80% 的其他作品，两平台同时达到才入榜。并列不算超过。早期观察单列：15±3 小时、至少 3 条、严格第一；不能从播放表现推出内容优劣或归因。"));
      const ul=el("ul");for(const [k,total] of Object.entries(r.platformTotals)){const d=r.dates[k]?new Date(r.dates[k]).toLocaleDateString("zh-CN",{timeZone:"Asia/Shanghai"}):"无";ul.append(el("li",seen(k)+" · "+(P[k]?P[k][2]+" / "+metric(k):"无可比口径")+"：登记 "+total+" 条；24h / 7d 有值 "+(official[0].sampleCounts[k]||0)+" / "+(official[1].sampleCounts[k]||0)+"；最近样本 "+d))}detail.append(ul,el("p","X 曝光、微博阅读和小红书浏览不是视频播放量。平台内做相对比较，不跨平台累加。未登记的平台不在分母，已登记但缺测的平台不算全渠道通过。主榜看综合表现，不因有助推而剔除；平台免费助推、创作者付费投流、助推来源未明、未记录分别标注。有助推不代表已经达标；只有指标在两个平台同龄领先才算。纯自然另列。"));section.append(detail);
    }catch{state.textContent="作品快照暂时无法读取，不能判定榜单。原抖音看板和周报仍可在下方查看。";}
  }
  return {analyze,bestObs,safeUrl,mount,trafficKind,WINDOWS};
});