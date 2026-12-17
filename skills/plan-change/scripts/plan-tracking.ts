/** 選填的追蹤閱讀版：有 PLAN_TRACKING_REPORT（po-plan impact 報告）才改排頁面；沒有時輸出不變。 */
import {filterButton} from './plan-ui.ts';
import type {Plan} from './plan-schema.ts';
import {developmentPlanHash} from './plan-development.ts';
type Page={id:string;group:string;nav:string;body:string;code?:string;navTag?:string;reading?:boolean};
type Difference={id:string;label:string;kind:string;before?:string;after?:string;cards:string[]};
type FileChange={path:string;cards:string[]};
type Report={demos:string[];ticket:string;digest:string;at:string;head:string;principles:string[];issues:string[];affected:string[];affectedMs:string[];delta:Difference[];branch:FileChange[];code:{from:string;files:FileChange[]}[];history:{at:string;note:string;head:string}[];progress:Record<string,{state:string;evidence:string}>;docs:{title:string;version:number;file:string}[];groups:{name:string;cards:string[]}[];unreviewed?:string[]};
export const trackings=new WeakMap<Plan,Report>();
export function attachReport(plan:Plan,digest:string,r:Report){
  if(!plan.po?.development||plan.ticket!==r.ticket||r.digest!==digest||r.issues.length)throw Error('追蹤報告與計畫不一致。請先執行 audit 並複核。');
  trackings.set(plan,r);
}
/** 發布版：待審核的卡只留標題。值是被拿掉的錨點與它所在的頁，供連結改指到該頁。 */
const published=new WeakMap<Plan,Map<string,string>>();
export const UNPUBLISHED='審核中，尚未發布';
/** 回傳一份給發布用的計畫；原計畫與本機的完整版不變。要先有列出待審核卡的追蹤報告。 */
export function publishCopy(plan:Plan):{plan:Plan;anchors:Map<string,string>;hidden:string[]}{
  const r=trackings.get(plan);if(!r?.unreviewed)throw Error('發布版要知道哪些卡待審核。請在追蹤設定加 reviewed，重跑 audit，並設定 PLAN_TRACKING_REPORT。');
  const hidden=new Set(r.unreviewed),shown=(cards:string[])=>!cards.length||cards.some(c=>!hidden.has(c));
  const files=(v:FileChange[])=>v.filter(f=>shown(f.cards)).map(f=>({...f,cards:f.cards.filter(c=>!hidden.has(c))}));
  const copy={...plan,works:plan.works.map(w=>hidden.has(w.id)?{...w,summary:UNPUBLISHED+'。'}:w)};
  const dev=plan.po!.development!;
  if(dev.basis.plan!==developmentPlanHash(plan))throw Error('計畫內容已變動，請重新核對里程碑與 Demo。');
  copy.po={...plan.po!,development:{...dev,basis:{...dev.basis,plan:developmentPlanHash(copy)}}};
  trackings.set(copy,{...r,affected:r.affected.filter(c=>!hidden.has(c)),delta:r.delta.filter(d=>shown(d.cards)).map(d=>({...d,cards:d.cards.filter(c=>!hidden.has(c))})),
    branch:files(r.branch),code:r.code.map(c=>({...c,files:files(c.files)}))});
  const anchors=new Map<string,string>();published.set(copy,anchors);
  return {plan:copy,anchors,hidden:[...hidden]};
}
function withhold(p:Plan,r:Report,pages:Page[]){
  const anchors=published.get(p);if(!anchors)return;
  const hidden=new Set(r.unreviewed),works=new Set(p.works.map(w=>w.id));
  const groups=new Set((p.workGroups??[]).filter(g=>g.page&&g.works.every(w=>hidden.has(w))).map(g=>g.page!.id));
  for(const x of pages){
    const heading=/<h2\b[\s\S]*?<\/h2>/.exec(x.body)?.[0];
    if(hidden.has(x.id)||groups.has(x.id)){
      for(const m of x.body.matchAll(/\sid\s*=\s*"([^"]+)"/g))anchors.set(m[1],x.id);
      x.body=(heading??'<h2>'+e(x.nav)+'</h2>').replace(' data-review-resources','')+'<p class="track-note">'+UNPUBLISHED+'。'+(works.has(x.id)?'這張卡審過後會補上內容，現在先不要開工。':'這一組的工作卡審過後會補上導讀。')+'</p>';
      delete x.reading;
    }else if(heading&&!works.has(x.id)&&!(p.workGroups??[]).some(g=>g.page?.id===x.id)){
      // 標題和說明鈕同在 <header> 一列時，提醒放在整列之後，不擠進標題列。
      const h=x.body.indexOf(heading)+heading.length,open=x.body.lastIndexOf('<header',h),end=x.body.indexOf('</header>',h);
      const at=open>x.body.lastIndexOf('</header>',h)&&end>=0?end+'</header>'.length:h;
      x.body=x.body.slice(0,at)+'<p class="track-note">還有 '+hidden.size+' 張工作卡在審核。這頁提到它們的內容可能會變，以已發布的工作卡為準。</p>'+x.body.slice(at);
    }
  }
}
const e=(s:unknown)=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const date=(at:string)=>new Date(at).toLocaleString('zh-TW',{timeZone:'Asia/Taipei',hour12:false});
const impact={start:'擋開工',part:'擋局部',finish:'擋驗收',later:'不擋本版'};
const tabs=(p:Plan)=>Object.entries(impact).map(([id,label])=>[id,label,p.questions.filter(q=>q.impact===id).length] as const);
const stage=(p:Plan,q:Plan['questions'][number])=>p.po!.development!.milestones.filter(m=>m.works?.some(w=>q.blocks.includes(w))).map(m=>m.id);
const contacts=(q:Plan['questions'][number])=>q.who.split(/[／、]/).map(v=>v.trim());
const opt=(v:string,label:string)=>'<option value="'+e(v)+'">'+e(label)+'</option>';
function filters(p:Plan){
 const buttons=filterButton('全部',p.questions.length,true,{'data-level':''})+tabs(p).map(([id,label,n])=>filterButton(label,n,false,{'data-level':id})).join('');
 return '<div id="track-filters"><div class="track-tabs" role="group" aria-label="影響程度">'+buttons+'</div><div class="track-search"><label>里程碑<select id="track-m">'+opt('','所有里程碑')+p.po!.development!.milestones.map(m=>opt(m.id,m.id+' '+m.name)).join('')+opt('other','未連結工作卡')+'</select></label><label>回覆窗口<select id="track-who">'+opt('','全部窗口')+[...new Set(p.questions.flatMap(contacts))].sort().map(x=>opt(x,x)).join('')+'</select></label><label>搜尋<input type="search" id="track-find" placeholder="代號、工作或關鍵字"></label><input type="button" id="track-clear" value="清除篩選"></div><p aria-live="polite" id="track-total">共 '+p.questions.length+' 題</p></div>';
}
export function bindTracking(){
 const get=(id:string)=>document.getElementById(id)!;
 const panel=get('track-filters');if(!panel)return;
 const qs=[...document.querySelectorAll<HTMLElement>('#appendix-questions .question[data-level]')];
 const buttons=[...panel.querySelectorAll<HTMLButtonElement>('button[data-level]')];
 const fields=['track-m','track-who','track-find'].map(x=>get(x) as HTMLInputElement);
 let level='';
 const apply=()=>{
   const [m,who,find]=fields.map(el=>el.value.trim());
   buttons.forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.level===level)));
   for(const q of qs){
     const matches=(!level||level===q.dataset.level)&&(!m||q.dataset.ms?.split(' ').includes(m))&&(!who||q.dataset.who?.split('|').includes(who))&&(!find||(q.textContent+' '+q.dataset.works).toLowerCase().includes(find.toLowerCase()));
     q.hidden=!matches;
   }
   const n=qs.filter(q=>!q.hidden).length;
   get('track-total').textContent=n?'顯示 '+n+' / '+qs.length+' 題':'沒有符合的問題，請調整篩選。';
 };
 const reset=()=>{level='';fields.forEach(f=>f.value='');apply()};
 get('track-clear').onclick=reset;
 buttons.forEach(b=>b.onclick=()=>{level=b.dataset.level!;apply()});
 fields.forEach(f=>{f.oninput=apply;f.onchange=apply});
 panel.addEventListener('track-reveal',reset);
 apply();
}
export const trackingCss=`
.track-nav,.track-tabs,.track-search,.track-links{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s2)}
.track-nav{margin:var(--s4) 0 var(--s6);border-bottom:1px solid var(--line);padding-bottom:var(--s3)}
.track-nav a,.track-pill,.track-tabs button,#track-clear{font:inherit;border:1px solid var(--line);border-radius:7px;background:white;color:var(--ok);cursor:pointer;padding:var(--s2) var(--s3);text-decoration:none}
.track-nav a:hover,.track-tabs button:hover,#track-clear:hover{background:var(--po-visual-component)}
.track-tabs button[aria-pressed=true]{color:white;background:var(--ok);border-color:var(--ok)}
.track-tabs b{font-variant-numeric:tabular-nums;margin-left:var(--s1)}
.track-search{align-items:end;margin-top:var(--s3)}.track-search label{font-size:13px;display:grid;gap:var(--s1);flex:1 1 150px;min-width:0}.track-search label:first-child{flex-grow:2}
.track-search input,.track-search select{min-width:0;width:100%;font:inherit;font-size:14px;color:inherit;background:white;border:1px solid var(--line);border-radius:6px;padding:var(--s2);height:38px}
.track-old{color:var(--muted);margin-bottom:var(--s2)}.track-kicker,#track-total{color:var(--muted);font-size:13px}
.track-band{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(190px,100%),1fr));margin:var(--s4) 0;background:var(--po-visual-component);border-left:3px solid var(--ok)}
.track-band>div{padding:var(--s3) var(--s4);display:grid;gap:var(--s1)}.track-band strong{font-size:21px;color:var(--ok)}
.track-group{padding:var(--s3) 0;display:grid;grid-template-columns:minmax(135px,24%) 1fr;gap:var(--s3);border-top:1px solid var(--line);overflow-wrap:anywhere}
.track-group>div{min-width:0}.track-group small{color:var(--muted)}.track-item{display:block;padding:var(--s1) 0}
.track-links a{font-variant-numeric:tabular-nums}.track-pill{font-size:13px;padding:var(--s1) var(--s2);display:inline-block;margin:var(--s1) 0 var(--s2)}
.track-note{border-left:3px solid var(--po-visual-warn-stripe);background:var(--po-visual-warn);padding:var(--s2) var(--s3);margin:var(--s3) 0;color:var(--po-visual-warn-ink)}
#appendix-questions .question[hidden]{display:none!important}
#overview [id^="track-"]{scroll-margin-top:var(--s6)}
.track-path{display:flex;flex-wrap:wrap;align-items:center;gap:var(--s2);margin:var(--s4) 0}.track-path a{padding:var(--s2) var(--s2);background:var(--po-visual-info);border-radius:6px}
@media(max-width:660px){.track-group{grid-template-columns:1fr;gap:var(--s1)}.track-search label:first-child{flex-basis:100%}.track-tabs button{padding:var(--s2) var(--s2)}.track-nav a{font-size:13px;padding:var(--s2)}}
@media print{#track-filters,.track-nav{display:none}#appendix-questions .question[hidden]{display:block!important}}
`;
function cardLinks(p:Plan,cards:string[]){
 return '<div class="track-links">'+cards.map(id=>p.works.some(w=>w.id===id)?'<a href="#'+e(id)+'">'+e(id)+'</a>':e(id)).join(' ')+'</div>';
}
const group=(title:string,body:string)=>'<div class="track-group"><div><b>'+e(title)+'</b></div><div>'+body+'</div></div>';
const band=(pairs:(string|number)[][])=>'<div class="track-band">'+pairs.map(([num,tip])=>'<div><strong>'+e(num)+'</strong><span>'+e(tip)+'</span></div>').join('')+'</div>';
function history(p:Plan,r:Report){
 const files=r.code.flatMap(c=>c.files);
 const unmatched=files.filter(x=>!x.cards.length);
 const codeCards=new Set(files.flatMap(f=>f.cards));
 const fileRows=(files:FileChange[])=>files.map(f=>group(f.path.split('/').pop()!,f.cards.length?cardLinks(p,f.cards):'無直接關聯，需人工判斷')).join('');
 const affected=r.affected.map(id=>group(id+' '+(p.works.find(w=>w.id===id)?.name??'已移除'),'<span>'+e(r.progress[id]?.state??'進度未提供')+'</span> · '+e(r.progress[id]?.evidence??'待核對實作狀態')+'<br>'+e([...r.delta.filter(d=>d.cards.includes(id)).map(d=>d.label),...files.filter(f=>f.cards.includes(id)).map(f=>f.path.split('/').pop())].join('、')))).join('');
 return '<h2>更新紀錄</h2><p class="track-kicker">試作副本　·　本機比對 '+date(r.at)+'　·　未即時查詢遠端規格或開發狀態</p>'+
 band([[r.delta.length,'自上次核對以來的資料變更'],[r.branch.length,'自核對點變動的模組檔案'],[codeCards.size,'與程式差異有檔案關聯的卡'],[unmatched.length,'尚無對應卡的檔案']])+
 '<div class="track-nav"><a href="#track-diff">計畫差異</a><a href="#track-code">程式差異</a><a href="#track-review">工作卡複核</a><a href="#track-base">核對紀錄</a></div>'+
 '<h3 id="track-diff">計畫差異</h3><p>相較 '+date(r.history[0].at)+' 的本機快照。移除問題不會自動視為結案。</p>'+
 (r.delta.map(d=>group(d.kind+' · '+d.label,(d.before!==d.after?'<div class="track-old">原　'+e(d.before||'無')+'</div><div>現　'+e(d.after||'無')+'</div>':'內容有異動，請複核原始資料')+cardLinks(p,d.cards))).join('')||'<p>本機資料與核對點一致。</p>')+
 '<h3 id="track-code">程式差異</h3><p>本機遠端追蹤分支 <code>'+e(r.head.slice(0,8))+'</code>。檔案相同只能提示哪些卡需要檢查，無法證明已實作或通過驗收。</p>'+
 (r.branch.length?'<details><summary>上次核對以來有變動的檔案（'+r.branch.length+' 個）</summary>'+fileRows(r.branch)+'</details>':'')+
 r.code.map(c=>'<h4>相對逐條程式證據 '+e(c.from.slice(0,8))+' 的 '+c.files.length+' 個檔案</h4>'+fileRows(c.files)).join('')+
 '<h3 id="track-review">工作卡複核</h3><p>可能涉及 '+e(r.affectedMs.join('、')||'無')+'。請一併檢查 '+e(r.demos.join('、')||'相關 Demo')+'。實作進度須有來源才能標記。</p>'+affected+
 '<h3 id="track-base">本機核對紀錄</h3>'+r.history.map(v=>group(date(v.at),e(v.note)+' · '+e(v.head.slice(0,8)))).join('')+
 '<details><summary>本機規格快照（'+r.docs.length+'）</summary>'+r.docs.map(d=>group(d.title,'v'+e(d.version)+' · '+e(d.file))).join('')+'</details>';
}
export function arrange(p:Plan,pages:Page[],print:boolean){
 const r=trackings.get(p);if(!r)return pages;
 const pick=(id:string)=>{const page=pages.find(x=>x.id===id);if(!page)throw Error('找不到 '+id);return page};
 const dev=pick('development-plan'),ov=pick('overview'),questions=pick('appendix-questions'),dec=pick('decisions');
 dev.body='<span id="home"></span>'+dev.body;
 ov.nav='開發總覽';
 const start=p.questions.filter(q=>q.impact==='start');
 const waits=start.map(q=>group(q.blocks.join('、')+' · '+q.title,'<a href="#'+q.id+'">'+e(q.id+'　'+q.ask)+'</a><div>'+e(q.canDoNow)+'</div>')).join('');
 const scope=dec.body.slice(dec.body.indexOf('<h3 data-block="scope">'),dec.body.indexOf('<h3 data-block="settled">')).replace('>範圍</h3>',' id="track-scope">開發範圍</h3>');
 const intro='<span id="decisions"></span><h2>開發總覽</h2><p>從分批流程圖找到自己的工作，點選卡片查看依賴，再從說明欄開啟工作卡。</p>'+
 '<div class="track-nav"><a href="#track-flow">分批流程圖</a><a href="#track-scope">開發範圍</a><a href="#track-principles">架構與共用原則</a><a href="#track-wait">外部相依</a><a href="#updates">更新紀錄</a></div>'+
 '<p class="track-note">有 '+start.length+' 題會擋開工。'+start.map(q=>'<a href="#'+q.id+'">'+e(q.title)+'</a>').join('、')+'。批次只表示工作卡之間的依賴，開工前也要確認外部條件。</p><span id="track-flow"></span>';
 const rest='<h3 id="track-principles">架構與共用原則</h3><div class="track-path"><a href="#po-model">API 與欄位</a>→<a href="#po-logic">換算及計算</a>→<a href="#po-flows">Model 與流程</a>→<a href="#po-scenarios">畫面驗收</a></div><ul>'+r.principles.map(v=>'<li>'+e(v)+'</li>').join('')+'</ul>'+
 '<details><summary>已定案項目與依據（'+p.settled.items.length+' 項）</summary>'+dec.body.slice(dec.body.indexOf('<h3 data-block="settled">'),dec.body.indexOf('<h3 data-block="critical">'))+'</details>'+
 '<h3 id="track-wait">外部相依</h3>'+waits+'<p><a href="#appendix-questions">查看全部 '+p.questions.length+' 題及解除條件 →</a></p><h4>交付前要確認</h4>'+dec.body.split('<h3 data-block="critical">')[1].split('</h3>').slice(1).join('</h3>');
 ov.body=ov.body.replace('<h2>工作總覽</h2>',intro)+scope+rest;
 questions.nav='待確認追蹤';questions.group=dev.group;
 questions.body=questions.body.replace(/<h2>[^<]*<\/h2>/,'<h2>待確認追蹤</h2>'+(print?'':filters(p)));
 for(const q of p.questions){
   questions.body=questions.body.replace('id="'+q.id+'"','id="'+q.id+'" data-level="'+e(q.impact)+'" data-who="'+e(contacts(q).join('|'))+'" data-ms="'+e(stage(p,q).join(' ')||'other')+'" data-works="'+e(q.blocks.join(' '))+'"');
 }
 const others=pages.filter(x=>!['home','decisions',dev.id,ov.id,questions.id].includes(x.id));
 for(const x of others){
   for (const screen of p.po?.screens??[]){
     const owners=p.works.filter(w=>w.screens?.includes(screen.id));
     if(owners.length===1)x.body=x.body.replaceAll('href="#po-screen-'+screen.id+'"','href="#'+owners[0].id+'"');
   }
   if(r.unreviewed?.includes(x.id))x.navTag='待審核';
   if(r.affected.includes(x.id)){
     const reason=r.delta.some(d=>d.cards.includes(x.id))?'相關資料有更新':'程式檔案有變動';
     x.body=x.body.replace('</h2>','</h2><a class="track-pill" href="#review-'+x.id+'">'+reason+' · 查看複核原因 →</a>');
   }
 }
 const log={id:'updates',nav:'更新紀錄',group:dev.group,body:history(p,r).replace(/<div class="track-group"><div><b>(T\d+|\d+-\d+) /g,'<div class="track-group" id="review-$1"><div><b>$1 ')};
 for(const page of [dev,ov]){
   page.body=page.body.replaceAll('不用等其他工作，可以馬上開工','沒有前置卡，仍須確認外部條件')
     .replaceAll('同一批的工作可以同時開工','同批工作可並行，仍須查看各卡的外部條件')
     .replaceAll('class="bf"','class="bf" data-tracking-flow');
 }
 const all=[dev,ov,questions,log,...others];withhold(p,r,all);return all;
}
export function trackingMarkdown(p:Plan,md:string){
 const r=trackings.get(p);if(!r)return md;
 const section=(a:string,b:string)=>{const i=md.indexOf('\n'+a),j=md.indexOf('\n'+b,i+1);if(i<0||j<i)throw Error('未找到 '+a+' 至 '+b);return md.slice(i,j)};
 const dev=section('## 開發計畫','## 2. 工作總覽');
 const ov=section('## 2. 工作總覽','## 3. 工作卡').replace('2. 工作總覽','開發總覽');
 const q=section('## 附錄 B　待確認追蹤','## 附錄 C').replace('附錄 B　待確認追蹤','待確認追蹤');
 const log=['## 更新紀錄','本機核對於 '+date(r.at)+'。未查詢遠端規格。','### 計畫變更',...r.delta.map(x=>'- '+e(x.kind+' · '+x.label+' '+x.cards.join('、'))),'### 程式差異','本機追蹤分支 '+r.head.slice(0,8)+'，同檔案僅供複核。',...r.code.flatMap(c=>[c.from.slice(0,8)+' 基準',...c.files.map(f=>'- '+e(f.path)+' · '+(f.cards.join('、')||'需人工判斷'))]),'### 核對紀錄',...r.history.map(x=>date(x.at)+' '+e(x.note))].join('\n\n');
 return [md.split('\n## 0. 怎麼讀這份')[0],dev,ov,section('### 範圍','## 開發計畫'),q,log,md.slice(md.indexOf('\n## 3. 工作卡')).replace(section('## 附錄 B　待確認追蹤','## 附錄 C'),'')].join('\n');
}
