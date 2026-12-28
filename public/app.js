'use strict';
/* TBR Accountability Club, standalone version.
   Your own rows live in Supabase tables that only you can read (see supabase/migrations).
   Friends never touch those tables: club_feed() returns just what each member shared.
   The demo shelf uses the same code with an in-memory store. */
{
const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const D=864e5,uid=()=>crypto.randomUUID();
const p2=n=>String(n).padStart(2,'0'),iso=(d=new Date())=>d.getFullYear()+'-'+p2(d.getMonth()+1)+'-'+p2(d.getDate());
const ms=s=>{const[a,b,c]=s.split('-').map(Number);return new Date(a,b-1,c).getTime()};
const since=s=>s?Math.max(0,Math.round((ms(iso())-ms(s))/D)):null;
const n=x=>Number(x).toLocaleString(),pl=(x,w)=>n(x)+' '+w+(x==1?'':'s');
const hash=s=>{let h=2166136261;for(const c of String(s))h=Math.imul(h^c.charCodeAt(0),16777619);h^=h>>>15;return h>>>0};
const rnd=k=>{const a=new Uint32Array(1),m=Math.floor(2**32/k)*k;do crypto.getRandomValues(a);while(a[0]>=m);return a[0]%k};
const when=t=>{const d=Math.round((ms(iso())-ms(iso(new Date(t))))/D);return d<=0?'today':d==1?'yesterday':d<30?d+' days ago':new Date(t).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})};
const dstr=s=>new Date(ms(s)).toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'});
const stable=v=>v&&typeof v=='object'?Array.isArray(v)?'['+v.map(stable)+']':'{'+Object.keys(v).sort().filter(k=>v[k]!==undefined).map(k=>k+':'+stable(v[k]))+'}':JSON.stringify(v);
const len=b=>b.format=='audiobook'?(b.minutes?Math.floor(b.minutes/60)+' hr'+(b.minutes%60?' '+b.minutes%60+' min':''):''):b.pages?b.pages+' pages':'';
const still=matchMedia('(prefers-reduced-motion:reduce)').matches;

/* ---------- store ---------- */
const C=window.TBR_CONFIG||{};
const sb=C.url&&C.key&&window.supabase?window.supabase.createClient(C.url,C.key,{auth:{flowType:'pkce'}}):null;
// Columns per table. A trailing @ marks a timestamp, held as milliseconds in the page.
const T={
 books:['books','id title author format genre subgenre pages minutes moods themes series series_no status confirmed resting added_date started finished last_activity times_abandoned current_page cover queued_at@ created_at@'],
 own:['book_ownership','id book_id date_acquired ownership_date_confidence'],
 sel:['book_selection_history','id book_id title author format cover selection_method selection_date@ accepted rejection_reason group_visible status session_id reroll_no pool_size filters began_at@ completed_at@ repented'],
 cases:['tribunal_cases','id book_id selection_history_id case_status verdict verdict_kind sentence reason plea before_group created_at@'],
 sessions:['reading_sessions','id book_id title date minutes page created_at@'],
 settings:['user_settings','rerolls start_days humor tribunal share_default share_streak']};
for(const k in T)T[k]={name:T[k][0],cols:T[k][1].split(' ').map(c=>[c.replace('@',''),c.endsWith('@')])};
const toDb=(t,row)=>{const o={user_id:me};for(const[c,ts]of T[t].cols)if(row[c]!==undefined)o[c]=ts&&row[c]!=null?new Date(row[c]).toISOString():row[c];return o};
const fromDb=(t,row)=>{const o={...row};for(const[c,ts]of T[t].cols)if(ts&&o[c])o[c]=Date.parse(o[c]);return o};
const blank=()=>({books:{},own:{},sel:{},cases:{},sessions:{},settings:{},club:{},ballots:{}});
let S=blank(),mode='loading',me=null,myName='',group=null,names={},busy=false,late=false,dirty=false,gen=0,waiting=0,chain=Promise.resolve();
const wait=t=>new Promise(r=>setTimeout(r,t));
// Runs one request, retrying only when the network or server hiccuped.
async function ask(make){for(let k=0;;k++){let x;try{x=await make()}catch(e){x={error:e,status:0}}
  if(!x.error)return x.data;if(k<3&&(!x.status||x.status>=500||x.status==429)){await wait(600*2**k);continue}throw Object.assign(new Error(x.error.message||'Request failed'),{code:x.error.code,status:x.status})}}
// Writes go one at a time, in order, so a book always exists before the rows that point at it.
function enqueue(work,undo){const mine=me;waiting++;gen++;const p=chain.then(()=>{if(me!==mine)return;return work()});
  chain=p.catch(e=>{if(me!==mine)return;undo?.();toast(e.status===0?'You seem to be offline, so that did not save.':/confirmed library|already in|Leave your/.test(e.message)?e.message+'.':'That did not save. Refresh and try again.');paint()}).finally(()=>{waiting--;if(!waiting)feedSoon()});return p}
function put(t,id,patch){
  const old=S[t][id],row=patch===null?null:JSON.parse(JSON.stringify({...old,...patch}));
  if(row)S[t][id]=row;else delete S[t][id];
  if(mode!='live'){if(t!='club')shareSoon();return Promise.resolve()}
  if(t=='club')return Promise.resolve();
  const undo=()=>{if(S[t][id]===row||!row){if(old)S[t][id]=old;else delete S[t][id]}};
  if(t=='ballots')return enqueue(()=>sendBallot(old||{},row),undo);
  const tb=()=>sb.from(T[t].name);
  return enqueue(async()=>{
    if(!row)return ask(()=>tb().delete().eq('id',id));
    if(t=='settings')return ask(()=>tb().upsert(toDb(t,row)));
    if(old)return ask(()=>tb().update(toDb(t,row)).eq('id',id));
    try{return await ask(()=>tb().insert(toDb(t,row)))}catch(e){if(e.code!='23505'||!(await ask(()=>tb().select('id').eq('id',id))).length)throw e}},undo)}
function putMany(t,rows){rows.forEach(r=>S[t][r.id]=r);if(mode!='live')return Promise.resolve();
  return enqueue(()=>ask(()=>sb.from(T[t].name).upsert(rows.map(r=>toDb(t,r)))),()=>rows.forEach(r=>delete S[t][r.id]))}
async function sendBallot(a,b){
  for(const[id,v]of Object.entries(b.votes||{}))if(stable(v)!=stable(a.votes?.[id]))await ask(()=>sb.from('tribunal_votes').upsert({tribunal_case_id:id,voter_id:me,vote:v.vote,comment:v.comment},{onConflict:'tribunal_case_id,voter_id'}));
  for(const[id,c]of Object.entries(b.comments||{}))if(!a.comments?.[id])await ask(()=>sb.from('tribunal_comments').insert({id,tribunal_case_id:c.tribunal_case_id,user_id:me,comment:c.comment}));
  for(const id of Object.keys(b.witnessed||{}))if(!a.witnessed?.[id])try{await ask(()=>sb.from('selection_witnesses').insert({selection_id:id,user_id:me}))}catch(e){if(e.code!='23505')throw e}}
async function all(t){const out=[],key=t=='settings'?'user_id':'id';for(let i=0;;i+=1000){const d=await ask(()=>sb.from(T[t].name).select('*').order(key).range(i,i+999));out.push(...d);if(d.length<1000)return out}}
let loadedAt=0;
async function load(){const g=gen,u=me,ts=Object.keys(T);const[rows,f,p]=await Promise.all([Promise.all(ts.map(all)),ask(()=>sb.rpc('club_feed')),ask(()=>sb.from('profiles').select('display_name').eq('id',u).maybeSingle())]);
  if(u!==me||(g!==gen&&mode=='live'))return;                       // something changed meanwhile: keep the newer copy
  ts.forEach((t,i)=>S[t]=Object.fromEntries(rows[i].map(r=>[t=='settings'?'main':r.id,fromDb(t,r)])));myName=p?.display_name||'Reader';useFeed(f);loadedAt=Date.now()}
function useFeed(f){group=f?.group||null;names=f?.names||{};S.club=f?.club||{};S.ballots={};
  for(const m of Object.values(S.club)){m.joined_at=Date.parse(m.joined_at);for(const r of m.selections)for(const k of['selection_date','began_at','completed_at'])r[k]=r[k]&&Date.parse(r[k]);for(const c of m.cases)c.created_at=Date.parse(c.created_at)}
  const b=w=>S.ballots[w]??={votes:{},comments:{},witnessed:{}},at=r=>({...r,created_at:Date.parse(r.created_at)});
  for(const v of f?.votes||[])b(v.voter_id).votes[v.tribunal_case_id]=at(v);for(const c of f?.comments||[])b(c.user_id).comments[c.id]=at(c);for(const w of f?.witnesses||[])b(w.user_id).witnessed[w.selection_id]=Date.parse(w.created_at)}
let fT;const feedSoon=()=>{clearTimeout(fT);fT=setTimeout(feedNow,300)};
async function feedNow(){if(mode!='live'||waiting)return;const g=gen,u=me;try{const f=await ask(()=>sb.rpc('club_feed'));if(g!==gen||u!==me||mode!='live')return;useFeed(f);late=false;shareNow();paint()}catch{late=true;paint()}}
setInterval(()=>{if(mode=='live'&&group&&!document.hidden)feedNow()},30000);
document.addEventListener('visibilitychange',async()=>{if(document.hidden||mode!='live'||waiting||modal||busy||Date.now()-loadedAt<60000)return;try{await load();paint()}catch{late=true;paint()}});

const who=id=>id==me?'You':(mode=='demo'?PAL[id]:names[id])||'A former member';

/* ---------- settings and derived facts ---------- */
const DEF={rerolls:1,share_default:true,humor:'full',start_days:7,tribunal:true,joined:false,share_streak:true};
const cfg=()=>({...DEF,...S.settings.main,...(mode=='live'?{joined:!!group}:{})});
const setCfg=p=>put('settings','main',p);
const say=(o,k)=>{const a=Array.isArray(o)?o:o[cfg().humor]||o.full;return a[hash(k)%a.length]};
const books=()=>Object.values(S.books).sort((a,b)=>a.title.localeCompare(b.title));
const rows=t=>Object.values(S[t]).sort((a,b)=>(b.selection_date||b.created_at||0)-(a.selection_date||a.created_at||0));
const pending=()=>rows('sel').find(r=>r.status=='pending');
const queued=b=>b.status=='unread'&&b.queued_at;
const owned=b=>{const o=S.own[b.id];if(o?.date_acquired)return{date:o.date_acquired,about:o.ownership_date_confidence!='exact',days:since(o.date_acquired),src:'your ownership date'};
  return b.added_date?{date:b.added_date,about:false,days:since(b.added_date),src:'the date it joined your library'}:null};
const picks=b=>rows('sel').filter(r=>r.book_id==b.id&&r.status!='pending');
const rejects=b=>picks(b).filter(r=>r.accepted===false).length;
const readDays=b=>new Set(Object.values(S.sessions).filter(s=>s.book_id==b.id).map(s=>s.date)).size;
function streakOf(days){const s=new Set(days);let d=new Date(),c=0;if(!s.has(iso(d)))d.setDate(d.getDate()-1);while(s.has(iso(d))){c++;d.setDate(d.getDate()-1)}return c}
const myDays=()=>[...new Set(Object.values(S.sessions).map(s=>s.date))].sort().reverse();
/* Neglect: days owned unread, plus 45 per rejection, plus a quarter point per day since it was last selected (30 if never),
   scaled down for books you paused or gave a fair try. */
function neglect(b){const o=owned(b);if(!b.confirmed||b.resting||b.status=='finished'||b.status=='reading')return null;
  const p=picks(b),last=p[0]?Math.min(365,(Date.now()-p[0].selection_date)/D)*.25:30;
  return Math.round(((o?o.days:0)+45*rejects(b)+last)*({unread:1,paused:.6,dnf:.4}[b.status]))}
const ranked=()=>books().map(b=>({b,s:neglect(b)})).filter(x=>x.s!=null).sort((a,b)=>b.s-a.s);
function best(list,f){let r=null,v=-1;for(const b of list){const x=f(b);if(x!=null&&x>v){v=x;r=b}}return r}
function awards(){
  const all=books().filter(b=>b.confirmed&&!b.resting),un=all.filter(b=>b.status=='unread'),d=b=>owned(b)?.days;
  const orn=un.find(b=>b.id==ui.orn)||(un.length?un[rnd(un.length)]:null);if(orn)ui.orn=orn.id;
  return[['The Longest Resident','Oldest unread book',best(un,d),'Add an ownership date to an unread book to crown one.'],
  ['The Forgotten Relic','Oldest book never selected',best(un.filter(b=>!picks(b).length),d),'Every dated unread book has had its moment.'],
  ['The Serial Reject','Most often selected and rejected',best(all.filter(b=>b.status!='finished'),b=>rejects(b)||null),'Nobody has been rejected. Remarkable restraint.'],
  ['The Dust Collector','Longest since any reading activity',best(all.filter(b=>b.status!='finished'&&b.last_activity),b=>since(b.last_activity)),'Appears once a started book goes quiet.'],
  ['The Commitment Issues Award','Most often abandoned after starting',best(all.filter(b=>b.status!='finished'),b=>b.times_abandoned||null),'No abandoned books. You finish what you start.'],
  ['The Shelf Ornament',`Drawn at random from ${pl(un.length,'unread book')}`,orn,'Add an unread book to fill this spot.']]}

/* ---------- selection ---------- */
const newF=()=>({format:'',genre:'',mood:'',max:'',include:[]});
const ui={f:newF(),df:newF(),lib:{q:'',status:'',format:'',sort:'title'},reveal:null,share:null,orn:null,greet:Math.floor(Math.random()*7),redeem:null,open:{},track:null,dateStep:0};
const uniq=k=>[...new Set(books().flatMap(b=>b[k]||[]).filter(Boolean))].sort();
/* A round stays open after a reroll, so leaving the page does not hand out fresh ones. */
function round(){const r=rows('sel')[0];return r&&r.status=='rerolled'?{id:r.session_id,used:r.reroll_no+1,out:rows('sel').filter(x=>x.session_id==r.session_id).map(x=>x.book_id)}:{id:null,used:0,out:[]}}
function pool(f){const rd=round(),yes=[],no=[];
  for(const b of books()){let w='';
    if(!b.confirmed)w='Not confirmed as yours yet';
    else if(b.resting)w='Resting, with good reason';
    else if(b.status!='unread'&&!f.include.includes(b.status))w=STATUS[b.status];
    else if(queued(b))w='Already in your reading queue';
    else if(rd.out.includes(b.id))w='Turned down earlier in this round';
    else if(f.format&&b.format!=f.format)w=`Filter: not ${FORMAT[f.format].toLowerCase()}`;
    else if(f.genre&&b.genre!=f.genre)w=`Filter: not ${f.genre}`;
    else if(f.mood&&!(b.moods||[]).includes(f.mood))w=`Filter: not tagged ${f.mood}`;
    else if(f.max&&!(b.pages&&b.pages<=+f.max))w=b.pages?`Filter: over ${f.max} pages`:'Filter: no page count';
    if(w)no.push({b,w});else yes.push(b)}
  return{yes,no}}
const ftext=f=>[f.format&&FORMAT[f.format],f.genre,f.mood&&'mood: '+f.mood,f.max&&`up to ${f.max} pages`,...f.include.map(s=>'including '+STATUS[s].toLowerCase())].filter(Boolean);
const shareOn=()=>cfg().joined&&(ui.share??cfg().share_default);
function draw(method,list,filters){
  const b=list[rnd(list.length)],rd=round(),id=uid();
  put('sel',id,{id,user_id:me,book_id:b.id,title:b.title,author:b.author,format:b.format,cover:b.cover||null,selection_method:method,selection_date:Date.now(),accepted:null,rejection_reason:null,group_visible:shareOn(),status:'pending',session_id:rd.id||id,reroll_no:rd.used,pool_size:list.length,filters});
  return b}
function accept(r){put('sel',r.id,{accepted:true,status:'accepted'});const b=S.books[r.book_id];if(!b)return;
  if(b.status=='reading')put('sel',r.id,{began_at:Date.now()});else put('books',b.id,{queued_at:Date.now(),...(b.status=='unread'?{}:{status:'unread'})})}
function setStatus(b,st){if(b.status==st)return;const x={status:st};
  if(st=='reading'){Object.assign(x,{queued_at:null,started:b.started||iso(),last_activity:iso()});link(b.id,'began_at')}
  if(st=='finished'){Object.assign(x,{queued_at:null,finished:iso(),last_activity:iso()});link(b.id,'began_at');link(b.id,'completed_at')}
  if((st=='dnf'&&b.status!='unread')||(st=='unread'&&b.status=='reading'))x.times_abandoned=(b.times_abandoned||0)+1;
  if(st!='unread')x.queued_at=null;put('books',b.id,x)}
const link=(id,k)=>rows('sel').filter(r=>r.book_id==id&&(r.accepted||r.repented)&&!r[k]).slice(0,1).forEach(r=>put('sel',r.id,{[k]:Date.now()}));

/* ---------- club ---------- */
const members=()=>Object.keys(S.club).filter(i=>i!=me);
const votesOn=c=>Object.values(S.ballots).map(b=>b.votes?.[c.id]).filter(v=>v&&VOTES[v.vote]&&v.voter_id!=c.user_id);
const sayings=c=>[...Object.entries(S.ballots).flatMap(([w,b])=>[...Object.values(b.votes||{}).filter(v=>v.tribunal_case_id==c.id&&v.comment).map(v=>({w,t:v.comment,at:v.created_at,vote:v.vote})),...Object.values(b.comments||{}).filter(v=>v.tribunal_case_id==c.id).map(v=>({w,t:v.comment,at:v.created_at}))])].sort((a,b)=>a.at-b.at);
const witnesses=id=>Object.entries(S.ballots).filter(([w,b])=>w!=me&&b.witnessed?.[id]).map(([w])=>w);
function ruling(c,force){
  if(c.case_status=='closed')return{kind:c.verdict_kind,verdict:c.verdict};
  const v=votesOn(c),jury=Object.keys(S.club).filter(i=>i!=c.user_id).length,old=Date.now()-c.created_at>3*D;
  if(!(force&&v.length)&&!(jury&&v.length>=jury)&&!old)return null;
  const t={justified:0,unjustified:0,dramatic:0};v.forEach(x=>t[x.vote]++);const top=Math.max(...Object.values(t)),w=Object.keys(t).filter(k=>t[k]==top);
  const kind=!v.length?'noshow':w.length>1?'hung':w[0];return{kind,verdict:VERDICTS[kind][hash(c.id)%VERDICTS[kind].length]}}
const closeCase=(c,r)=>put('cases',c.id,{case_status:'closed',verdict:r.verdict,verdict_kind:r.kind,sentence:['unjustified','dramatic'].includes(r.kind)?'offered':null});
let shT;function shareSoon(){clearTimeout(shT);shT=setTimeout(shareNow,500)}
function shareNow(){
  if(mode=='live'){if(!waiting)for(const c of Object.values(S.cases))if(c.case_status=='open'&&c.before_group&&group){const r=ruling(c);if(r){closeCase(c,r);paint()}}return}
  if(mode!='demo')return;const s=cfg();if(!s.joined)return;
  const vis=rows('sel').filter(r=>r.group_visible).slice(0,40);
  const doc={joined_at:s.joined_at||0,days:s.share_streak?myDays().slice(0,60):null,
    selections:vis.map(r=>{const hid=r.selection_method=='blind_date'&&r.status=='pending';return{id:r.id,user_id:me,title:hid?'':r.title,author:hid?'':r.author,format:r.format,cover:hid?null:r.cover||null,selection_method:r.selection_method,selection_date:r.selection_date,accepted:r.accepted,status:r.status,rejection_reason:r.rejection_reason,began_at:r.began_at||null,completed_at:r.completed_at||null,repented:!!r.repented}}),
    cases:Object.values(S.cases).filter(c=>S.sel[c.selection_history_id]?.group_visible).sort((a,b)=>b.created_at-a.created_at).slice(0,30).map(c=>{const r=S.sel[c.selection_history_id];return{...c,title:r.title,author:r.author,format:r.format,cover:r.cover||null}})};
  if(stable(doc)!=stable(S.club[me]))put('club',me,doc)}
const allCases=()=>{const o=Object.values(S.cases).map(c=>({...c,...(({title,author,format,cover})=>({title,author,format,cover}))(S.sel[c.selection_history_id]||{})}));
  for(const m of members())for(const c of S.club[m].cases||[])o.push({...c,user_id:m});return o.sort((a,b)=>b.created_at-a.created_at)};
const needsVote=()=>cfg().joined?allCases().filter(c=>c.user_id!=me&&c.case_status=='open'&&!ruling(c)&&!S.ballots[me]?.votes?.[c.id]):[];
const ballot=p=>{const b=S.ballots[me]||{};return put('ballots',me,{votes:b.votes||{},comments:b.comments||{},witnessed:b.witnessed||{},...p(b)})};
const feed=()=>[me,...members()].flatMap(m=>(S.club[m]?.selections||[]).map(r=>({...r,m}))).sort((a,b)=>b.selection_date-a.selection_date);

/* ---------- pieces ---------- */
const col=b=>COLORS[hash(b.title+b.author)%COLORS.length];
const untagged=b=>!!(C.photos&&session&&mode=='live'&&(!b.genre||!b.subgenre||!(b.moods||[]).length||!(b.themes||[]).length)),bare=b=>!b.cover||!b.author||wrongGenre(b),gaps=b=>bare(b)||oldCover(b)||untagged(b)&&!tried.has(b.id);
// Lookups before this date could bring back a translated edition's cover, so those covers get one second look.
const oldCover=b=>!!(mode=='live'&&b.cover&&b.author&&b.created_at<COVERS_FIXED&&!tried.has('cover-'+b.id)),COVERS_FIXED=Date.UTC(2026,11,29);
// Early lookups copied "Literary" from Open Library onto nonfiction, so that one word is worth a second look.
const wrongGenre=b=>b.genre=='Literary'&&!tried.has(b.id);
const tried=new Set((()=>{try{return JSON.parse(localStorage.getItem('tbr-tried2'))||[]}catch{return[]}})()),markTried=id=>{tried.add(id);try{localStorage.setItem('tbr-tried2',JSON.stringify([...tried].slice(-3000)))}catch{}};
const cv=b=>{const[c,t,a]=col(b);return `<span class="cv v${hash(b.title)%5}" style="--c:${c};--t:${t};--a:${a}"><b style="font-size:${Math.min(13.5,Math.round(1200/Math.max(...String(b.title).split(/\s+/).map(w=>w.length)))/10)}cqw">${esc(b.title)}</b><i>${esc(b.author)}</i>${/^\d+$/.test(b.cover||'')?`<img src="/api/cover?id=${b.cover}" alt="" loading="lazy">`:''}</span>`};
const act=(a,t,c='',x='')=>`<button class="btn ${c}" data-a="${a}" ${x}>${t}</button>`;
const bk=(b,sub)=>`<button class="bk" data-a="book" data-id="${esc(b.id)}">${cv(b)}<strong>${esc(b.title)}</strong><small>${esc(b.author)}</small><small>${sub??FORMAT[b.format]}</small></button>`;
const opt=(o,v,any)=>(any?`<option value="">${any}</option>`:'')+Object.entries(o).map(([k,t])=>`<option value="${esc(k)}"${k==v?' selected':''}>${esc(t)}</option>`).join('');
const same=a=>Object.fromEntries(a.map(x=>[x,x]));
const judge=`<svg class="judge" viewBox="0 0 300 250" role="img" aria-label="A stern book in a judge's wig holding a gavel"><ellipse cx="150" cy="238" rx="120" ry="9" fill="#2d0a21" opacity=".35"/><path d="M78 78h136a10 10 0 0 1 10 10v142H88a14 14 0 0 1-14-14z" fill="#e2456b"/><path d="M88 218h136v14H88a7 7 0 0 1 0-14z" fill="#fff3e0"/><path d="M78 78h16v140H88q-10 0-14 8V88z" fill="#a3195f"/><path d="M92 224h132M92 228h132" stroke="#d9b9a0"/><path d="M66 92Q58 40 108 34q42-26 86 0 50 8 40 62l4 50q-20 12-30 0l-4-46q-52-22-104 0l-4 46q-14 12-30 0z" fill="#fff"/><g fill="none" stroke="#d8c3d2" stroke-width="4" stroke-linecap="round"><path d="M74 106q12 9 24 0M72 122q12 9 25 0M71 138q12 9 25 0M208 106q12 9 24 0M208 122q12 9 25 0M210 138q12 9 25 0M112 50q14 12 30 0M160 50q14 12 30 0M136 72q14 10 30 0M100 74q8 8 18 4M184 76q10 6 18-2"/></g><circle cx="128" cy="140" r="13" fill="#fff"/><circle cx="176" cy="140" r="13" fill="#fff"/><circle cx="131" cy="143" r="6" fill="#2d0a21"/><circle cx="173" cy="143" r="6" fill="#2d0a21"/><path d="M110 122l30 9M194 122l-30 9" stroke="#2d0a21" stroke-width="7" stroke-linecap="round"/><path d="M134 178q18-12 36 0" fill="none" stroke="#2d0a21" stroke-width="6" stroke-linecap="round"/><g transform="rotate(24 246 170)"><rect x="240" y="150" width="11" height="78" rx="5" fill="#b8762c"/><rect x="216" y="126" width="60" height="34" rx="6" fill="#ffd91f"/><path d="M226 126v34M266 126v34" stroke="#b8762c" stroke-width="5"/></g><circle cx="234" cy="194" r="13" fill="#e2456b"/></svg>`;
const web=`<svg viewBox="0 0 64 64" aria-hidden="true" fill="none" stroke="#ffd3e2" stroke-width="1.6"><path d="M4 4l54 10M4 4l42 36M4 4l12 52M20 7q0 12-10 20M34 10q-2 20-20 32M50 12q-4 30-34 42"/><path d="M48 14v22"/><circle cx="48" cy="42" r="5" fill="#2d0a21"/><path d="M42 38l-6-4M42 42h-7M43 46l-5 5M54 38l6-4M54 42h7M53 46l5 5"/></svg>`;
const wit=r=>{if(!r.group_visible)return'<span class="chip">Private</span>';const w=witnesses(r.id);return`<span class="chip y">${w.length?'Witnessed by the Group: '+esc(w.map(who).join(', ')):'Shared with the Group, awaiting a witness'}</span>`};
const outcome=r=>r.status=='pending'?'Undecided':r.completed_at?'Accepted and finished':r.began_at&&r.accepted?'Accepted and started':r.accepted?'Accepted, not started':r.repented?'Rejected, then repented':r.status=='rerolled'?'Rejected with a reroll':r.status=='tribunal'?'Rejected, sent to tribunal':r.status=='bypassed'?'Rejected, legitimately excused':'Rejected';
const sealed=r=>r.status=='pending'&&r.selection_method=='blind_date';
const hist=r=>`<li><span><b>${sealed(r)?'A mystery date, still sealed':esc(r.title)}</b><br><span class="mut sm">${METHOD[r.selection_method]}, ${when(r.selection_date)}. Drawn from ${pl(r.pool_size,'book')}${r.filters?.length?' ('+esc(r.filters.join(', '))+')':''}.</span></span><span class="row"><span class="chip p">${outcome(r)}</span>${wit(r)}${cfg().joined&&r.status!='pending'?`<button class="lk sm" data-a="vis" data-id="${r.id}">${r.group_visible?'Make private':'Share'}</button>`:''}</span>${r.rejection_reason?`<span class="mut sm" style="width:100%">Stated reason: ${esc(r.rejection_reason)}</span>`:''}</li>`;
const nothing=(h,p,b='')=>`<div class="card stack"><h3>${h}</h3><p class="mut">${p}</p>${b}</div>`;
const addAll=()=>act('edit','Add a book','y')+act('photo','Add from a photo','o')+act('import','Add many books','o'),addBtns=`<div class="row">${addAll()}</div>`;
const shareCk=()=>cfg().joined?`<label class="ck"><input type="checkbox" id="shareck" data-c="share" ${shareOn()?'checked':''}> Let the group witness this selection</label>`:'<p class="mut sm">This stays private. <a href="#group">Join the group</a> to have your selections witnessed.</p>';
const progress=b=>{const t=b.format=='audiobook'?b.minutes:b.pages,c=b.current_page||0;return t&&c?Math.min(100,Math.round(c/t*100)):0};
const poolTop=b=>{const p=b.yes,c=k=>p.filter(x=>x.format==k).length;return`<p class="poolh mts">${n(p.length)} eligible book${p.length==1?'':'s'}</p>${p.length?`<div class="bar" role="img" aria-label="${Object.keys(FORMAT).map(k=>c(k)+' '+k).join(', ')}">${[['physical','#ffd91f'],['digital','#ff9dc0'],['audiobook','#fff']].filter(([k])=>c(k)).map(([k,q])=>`<span style="flex:${c(k)} 1 92px;background:${q}">${c(k)} ${k=='audiobook'?'audio':k}</span>`).join('')}</div>`:''}`};
const poolList=(p,k)=>`<div class="band"><div class="in stack"><h2>Everything that could be picked</h2>${p.yes.length?`<p class="mut">Each book has exactly the same chance: 1 in ${n(p.yes.length)}. Tap one to inspect it.</p><div class="grid">${(ui.open[k]?p.yes:p.yes.slice(0,150)).map(b=>bk(b,FORMAT[b.format]+(b.status!='unread'?', '+STATUS[b.status].toLowerCase():''))).join('')}</div>${p.yes.length>150&&!ui.open[k]?act('all',`Show all ${n(p.yes.length)} books`,'o',`data-k="${k}"`):''}`:'<p>No books match. Loosen a filter, or check the excluded list below.</p>'}
<details id="ex-${k}"><summary>${pl(p.no.length,'excluded book')}, and why</summary><ul class="ex">${p.no.map(({b,w})=>`<li><button class="lk" data-a="book" data-id="${b.id}">${esc(b.title)}</button><span class="mut" style="align-self:center">${esc(w)}</span></li>`).join('')||'<li>Nothing is excluded.</li>'}</ul></details></div></div>`;
const filt=(f,k)=>`<div class="f2 keep mt">
<label>Format<select id="${k}-format" data-fk="${k}" name="format">${opt(FORMAT,f.format,'Any format')}</select></label>
<label>Genre<select id="${k}-genre" data-fk="${k}" name="genre">${opt(same(uniq('genre')),f.genre,'Any genre')}</select></label>
<label>Mood<select id="${k}-mood" data-fk="${k}" name="mood">${opt(same(uniq('moods')),f.mood,'Any mood')}</select></label>
${k=='f'?`<label>Longest<select id="f-max" data-fk="f" name="max">${opt({200:'200 pages',300:'300 pages',400:'400 pages',600:'600 pages'},f.max,'Any length')}</select></label>`:''}</div>
<fieldset class="mt"><legend>Also allow</legend><div class="row">${['reading','paused','dnf','finished'].map(s=>`<button class="tog" data-a="inc" data-k="${k}" data-s="${s}" aria-pressed="${f.include.includes(s)}">${STATUS[s]}</button>`).join('')}</div></fieldset>
<p class="mts sm mut">Filters applied: ${esc(ftext(f).join(', ')||'none. Unread books only.')}${ftext(f).length?` <button class="lk" data-a="clearf" data-k="${k}">Clear</button>`:''}</p>`;
const roundNote=()=>{const r=round();return r.used?`<p class="mts"><span class="chip y">Reroll ${r.used} of ${cfg().rerolls}. ${pl(r.out.length,'book')} already turned down this round.</span></p>`:''};
function decision(r,b){const left=cfg().rerolls-r.reroll_no,court=cfg().tribunal;return`${r.reroll_no<cfg().rerolls?act('reroll',`Challenge it (${pl(left,'reroll')} left)`,'o',`data-id="${r.id}"`):act('reject',court?'Reject it and face the tribunal':'Reject it','o',`data-id="${r.id}"`)}`}
const caseCard=c=>{const mine=c.user_id==me,r=ruling(c),v=votesOn(c),t=k=>v.filter(x=>x.vote==k).length,my=S.ballots[me]?.votes?.[c.id],mx=Math.max(1,v.length),grp=!mine||c.before_group;
return`<article class="card stack"><div class="mini">${cv({title:c.title||'Sealed',author:c.author||'',cover:c.cover})}<div><h3>${mine?'You':esc(who(c.user_id))} v. ${esc(c.title)}</h3><p class="mut sm">Filed ${when(c.created_at)}. ${grp?'Before the group.':'Before your own bookshelf.'}</p><p class="mts"><b>Reason given:</b> ${esc(c.reason)}</p>${c.plea?`<p>“${esc(c.plea)}”</p>`:''}</div></div>
${r?`<p class="verd">${esc(r.verdict)}</p>`:''}
${grp?`<div class="tally">${Object.keys(VOTES).map(k=>`<div>${VOTES[k]}<u><i style="width:${t(k)/mx*100}%"></i></u>${t(k)}</div>`).join('')}</div>`:''}
${sayings(c).map(s=>`<p class="say"><b>${esc(who(s.w))}</b>${s.vote?` <span class="mut sm">voted ${VOTES[s.vote].toLowerCase()}</span>`:''}<br>${esc(s.t)}</p>`).join('')}
${grp&&cfg().joined?`<label>Comment for the record <span class="mut">(optional)</span><textarea id="cm-${esc(c.id)}" rows="2" maxlength="400">${esc(ui['cm-'+c.id])}</textarea></label>${!mine&&!r?`<div class="vote">${Object.keys(VOTES).map(k=>act('vote',VOTES[k]+(my?.vote==k?' (your vote)':''),my?.vote==k?'y':'',`data-id="${esc(c.id)}" data-v="${k}"`)).join('')}</div>`:''}<button class="lk" data-a="comment" data-id="${esc(c.id)}">Post comment only</button>`:''}
${mine&&!r?`<div class="row">${grp?act('rule','Ask for the ruling now','y',`data-id="${c.id}" ${v.length?'':'disabled'}`):act('shelfrule','Let the bookshelf rule','y',`data-id="${c.id}"`)}${act('dismiss','Withdraw, for a legitimate reason','o',`data-id="${c.id}"`)}</div>${grp?`<p class="mut sm">The ruling lands when everyone has voted, or after three days.</p>`:''}`:''}
${mine&&c.sentence=='offered'?`<div class="row">${act('repent','Fine, I will read it','y',`data-id="${c.id}"`)}${act('serve','Read 30 minutes of anything','o',`data-id="${c.id}"`)}${act('commute','Commute the sentence','o',`data-id="${c.id}"`)}</div><p class="mut sm">Every sentence is optional.</p>`:mine&&c.sentence?`<p class="chip y">${{served:'Sentence served',commuted:'Sentence commuted',repented:'Book accepted after all'}[c.sentence]}</p>`:''}</article>`};
const feedCard=r=>{const w=witnesses(r.id),mine=r.m==me,seen=S.ballots[me]?.witnessed?.[r.id];return`<article class="card mini">${cv({title:r.title||'Sealed',author:r.author,cover:r.cover})}<div><p><b>${mine?'You':esc(who(r.m))}</b> ${{wheel:'spun the wheel and got',blind_date:r.title?'went on a blind date with':'are mid blind date. Identity sealed.',redeem:'tried to redeem'}[r.selection_method]} ${r.title?`<b>${esc(r.title)}</b>`:''}</p><p class="mut sm">${when(r.selection_date)}</p><p class="mts row"><span class="chip p">${outcome(r)}</span>${w.length||seen?`<span class="chip y">Witnessed by the Group: ${esc([...(seen?['you']:[]),...w.map(who)].join(', '))}</span>`:''}</p>${!mine&&!seen&&cfg().joined?`<p class="mts"><button class="tog" data-a="witness" data-id="${esc(r.id)}">I witnessed this</button></p>`:''}</div></article>`};

/* ---------- pages ---------- */
const NAV=[['dashboard','Dashboard'],['library','My Library'],['choose','Choose My Next Read'],['blind-date','Blind Date'],['neglected','Most Neglected'],['tribunal','TBR Tribunal'],['tracker','Reading Tracker'],['group','Reading Group'],['profile','Profile & Settings']];
const V={};
function challenge(){const q=pending();
  if(q)return['Make a decision',sealed(q)?'A mystery date is waiting for your answer.':`${q.title} is waiting for your answer.`,'#'+({blind_date:'blind-date'}[q.selection_method]||'choose'),'Decide now'];
  const c=Object.values(S.cases).find(c=>c.sentence=='offered');if(c)return['Optional sentence','30 minutes of uninterrupted reading, by order of the court.','#tribunal','See the ruling'];
  const r=rows('sel').filter(r=>r.accepted&&!r.began_at&&S.books[r.book_id]).pop();if(r){const left=Math.ceil((r.selection_date+cfg().start_days*D-Date.now())/D);return['Open '+r.title,left>0?`You accepted it. ${pl(left,'day')} left to read page one.`:'Page one is fashionably overdue.','#tracker','Start it'];}
  const v=needsVote();if(v.length)return['Jury duty',`${pl(v.length,'case')} ${v.length==1?'needs':'need'} your vote.`,'#tribunal','Take your seat'];
  if(!myDays().includes(iso()))return['Read a little today',streakOf(myDays())?`Keep a ${streakOf(myDays())}-day streak alive.`:'Any number of minutes starts a streak.','#tracker','Log reading'];
  return['Nothing due','You are, briefly, a model citizen.','#choose','Tempt fate']}
V.dashboard=()=>{const all=books(),un=all.filter(b=>b.status=='unread'),top=ranked()[0]?.b,cur=all.filter(b=>b.status=='reading').sort((a,b)=>(b.last_activity||'').localeCompare(a.last_activity||''))[0],last=rows('sel')[0],ch=challenge(),g=GREET[cfg().humor]||GREET.full;
 if(!all.length)return`<div class="band plum hero"><div class="in"><h1>Your shelf is suspiciously empty</h1><p class="lead">Add the books you already own. Then let a wheel, a blind date or pure guilt decide what you read next.</p><div class="row mt">${act('import','Add many books','y')}${act('edit','Add one book','o')}${mode=='live'?act('demo','Look around the demo shelf','o'):''}</div><div class="shelf empt" aria-hidden="true"><div style="width:170px">${web}</div></div></div></div><div class="band"><div class="in g3">${[['See every option','The full pool is on show before each draw, with excluded books and the reason for each.'],['Accept or explain yourself','You get one reroll. After that, your friends decide whether your excuse holds up.'],['Rescue the forgotten','Backdate when you bought each book, and the longest sufferers get an awards ceremony.']].map(x=>`<div><h2>${x[0]}</h2><p class="mts">${x[1]}</p></div>`).join('')}</div></div>`;
 const shelf=all.filter(b=>b!==top&&b.status!='finished').sort((a,b)=>hash(a.id)-hash(b.id)).slice(0,26),mid=shelf.length>>1;if(top)shelf.splice(mid,0,top);
 const sp=b=>{const[c,t,a]=col(b),h=hash(b.title),st=b===top;return`<button class="spine${st?' star':''}" data-a="book" data-id="${b.id}" aria-label="${esc(b.title)}${st?', most neglected':''}" style="--c:${c};--t:${t};--a:${a};width:${st?58:Math.min(62,Math.max(32,26+(b.pages||b.minutes||300)/22))}px;height:${st?88:62+h%26}%"><span>${esc(b.title)}</span>${st?web:''}</button>`};
 return`<div class="band plum hero"><div class="in"><h1>${esc(g[ui.greet%g.length])}</h1><div class="shelf">${shelf.map(sp).join('')}</div></div></div>
<div class="acts"><a href="#choose"><b>Spin the wheel</b>Choose from your existing library.</a><a href="#blind-date"><b>Blind date</b>Let fate choose your next literary encounter.</a><a href="#neglected"><b>Redeem a neglected book</b>Give that forgotten book another chance.</a></div>
<div class="band"><div class="in"><div class="nums"><div><b>${n(un.length)}</b>unread</div><div><b>${n(all.length)}</b>owned in total</div><div><b>${n(streakOf(myDays()))}</b>day reading streak</div></div></div></div>
${top?`<div class="band yelb"><div class="in feat"><button class="bk" data-a="book" data-id="${top.id}" aria-label="Open ${esc(top.title)}">${cv(top)}</button><div>${negText(top,'Most neglected book')}<div class="row">${act('redeem','Redeem this book','d big',`data-id="${top.id}"`)}<a class="btn o" href="#neglected">See the whole ceremony</a></div></div></div></div>`:''}
<div class="band"><div class="in g3">
<section class="card stack"><h2>Current book</h2>${cur?`<div class="mini">${cv(cur)}<div><h3>${esc(cur.title)}</h3><p class="mut">${esc(cur.author)}</p>${progress(cur)?`<div class="prog mts"><i style="width:${progress(cur)}%"></i></div><p class="sm mut">${progress(cur)}% read</p>`:''}</div></div>${act('log','Log reading','',`data-id="${cur.id}"`)}`:'<p class="mut">Nothing open at the moment. The wheel has thoughts.</p><a class="btn" href="#choose">Choose my next read</a>'}</section>
<section class="card stack"><h2>Next challenge</h2><h3>${esc(ch[0])}</h3><p>${esc(ch[1])}</p><a class="btn" href="${ch[2]}">${ch[3]}</a></section>
<section class="card stack"><h2>Recent selection</h2>${last?`<ul class="ex">${hist(last)}</ul><a href="#choose">Full record</a>`:'<p class="mut">No selections yet. Your record is spotless and untested.</p>'}</section></div>
<div class="in mt stack"><div class="row sp"><h2>Group activity</h2><a href="#group">Open the group</a></div>${groupFeed(3)}</div></div>`};
const groupFeed=k=>{const f=feed().slice(0,k);return f.length?`<div class="g3">${f.map(feedCard).join('')}</div>`:nothing(cfg().joined?'All quiet':'No witnesses yet',cfg().joined?'Shared selections will show up here.':'Join the reading group to share selections and sit on the jury.',cfg().joined?'':'<a class="btn" href="#group">Go to the group</a>')};
function negText(b,title,tag){const o=owned(b),rd=readDays(b),p=picks(b).length;return`<h2>${title}</h2>${tag?`<p class="sm">${tag}</p>`:''}<h3 style="font-size:21px;margin-top:8px">${esc(b.title)}</h3><p>${esc(b.author)}</p><p class="mts" style="font-size:18px;font-weight:600">${o?`Owned for ${o.about?'about ':''}${pl(o.days,'day')}. ${rd?`Read on ${n(rd)} of them.`:b.last_activity||b.times_abandoned?'Started, never finished.':'Read for zero of them.'}`:'Nobody knows how long this has been here.'}</p><p>${esc(say(NEGLECT,b.id+iso()))}</p>
<div class="facts">${o?`<span><b>${o.about?'~':''}${n(o.days)}</b> ${b.last_activity?'days unfinished':'days unread'}</span>`:''}<span><b>${p}</b> previous selection${p==1?'':'s'}</span><span><b>${FORMAT[b.format]}</b></span></div>`}
V.neglected=()=>{const r=ranked(),aw=awards(),und=books().filter(b=>b.status=='unread'&&!owned(b));
 if(!books().length)return`<div class="band yelb"><div class="in"><h1>The Most Neglected Shelf</h1><p class="lead">No nominees yet. Add your library and the ceremony can begin.</p><div class="mt">${addBtns}</div></div></div>`;
 return`<div class="band yelb"><div class="in"><h1>The Most Neglected Shelf</h1><p class="lead">An awards ceremony for books that did nothing wrong. Have a good reason? Mark a book as resting and it leaves the stage.</p></div></div>
<div class="band"><div class="in g2">${aw.map(([t,d,b,none],i)=>`<section class="card feat aw">${b?`<button class="bk" data-a="book" data-id="${b.id}" aria-label="Open ${esc(b.title)}">${cv(b)}</button><div>${negText(b,t,d+(i==3?`: ${pl(since(b.last_activity),'day')} ago`:i==2?`: ${pl(rejects(b),'rejection')}`:i==4?`: ${pl(b.times_abandoned,'time')}`:''))}<div class="row">${b.status=='reading'?act('log','Pick it back up','',`data-id="${b.id}"`):act('redeem','Redeem this book','y',`data-id="${b.id}"`)}${i==5?act('orn','Pick another','o'):act('rest','Let it rest','o',`data-id="${b.id}"`)}</div></div>`:`<div style="grid-column:1/-1"><h2>${t}</h2><p class="mut mts">${none}</p></div>`}</section>`).join('')}</div>
${und.length?`<div class="in mt"><section class="card stack"><h2>Ownership dates missing</h2><p>${pl(und.length,'unread book')} cannot be ranked by age. A rough year is plenty.</p><ul class="ex">${und.slice(0,8).map(b=>`<li><b style="align-self:center">${esc(b.title)}</b>${act('edit','Add date','o',`data-id="${b.id}"`)}</li>`).join('')}</ul></section></div>`:''}
<div class="in mt"><section class="card"><h2>Neglect rankings</h2><p class="mut mts">Score: one point per day owned, 45 per rejection, and up to 91 for time since it was last selected (30 if it never was). Paused books count at 60% and unfinished ones at 40%.</p><ul class="ex mt">${r.slice(0,20).map(({b,s},i)=>`<li><button class="lk" data-a="book" data-id="${b.id}">${i+1}. ${esc(b.title)}</button><span style="align-self:center"><b>${n(s)}</b> <span class="mut sm">${owned(b)?pl(owned(b).days,'day')+' owned':'date unknown'}</span></span></li>`).join('')}</ul></section></div></div>`};
V.library=()=>{const un=books().filter(b=>!b.confirmed);return`<div class="band plum"><div class="in"><h1>My Library</h1><p class="lead">Only books you confirm as yours can ever be selected.</p><div class="row mt">${addAll()}${books().some(gaps)?act('findall','Fill in missing details','o'):''}</div><p id="covprog" class="mts sm" role="status"></p></div></div>
${un.length?`<div class="band yelb"><div class="in row sp"><p><b>${pl(un.length,'book')}</b> still ${un.length==1?'needs':'need'} your confirmation before the wheel can see ${un.length==1?'it':'them'}.</p>${act('confirmall','Confirm all as mine','d')}</div></div>`:''}
<div class="band"><div class="in stack"><div class="f2"><label>Search<input type="search" id="lq" value="${esc(ui.lib.q)}" placeholder="Title, author, genre or tag"></label><label>Status<select id="lstatus" data-l="status">${opt({...STATUS,queued:'In my queue',resting:'Resting',unconfirmed:'Not confirmed'},ui.lib.status,'All')}</select></label><label>Format<select id="lformat" data-l="format">${opt(FORMAT,ui.lib.format,'All')}</select></label><label>Sort<select id="lsort" data-l="sort">${opt({title:'Title',author:'Author',owned:'Owned longest',short:'Shortest'},ui.lib.sort)}</select></label></div><div id="lgrid" class="stack">${libGrid()}</div></div></div>`};
function libGrid(){const l=ui.lib,q=l.q.toLowerCase().trim();let a=books().filter(b=>(!q||[b.title,b.author,b.genre,b.subgenre,b.series,...(b.moods||[]),...(b.themes||[])].join(' ').toLowerCase().includes(q))&&(!l.format||b.format==l.format)&&(!l.status||(l.status=='queued'?queued(b):l.status=='resting'?b.resting:l.status=='unconfirmed'?!b.confirmed:b.status==l.status)));
 const d=b=>owned(b)?.days??-1,z=b=>b.pages||(b.minutes?b.minutes/1.7:1e9);if(l.sort=='author')a.sort((x,y)=>x.author.localeCompare(y.author));if(l.sort=='owned')a.sort((x,y)=>d(y)-d(x));if(l.sort=='short')a.sort((x,y)=>z(x)-z(y));
 if(!books().length)return nothing('No books yet','Paste a list, import a CSV, or type one in.');
 return`<p class="mut">${pl(a.length,'book')}</p><div class="grid">${(ui.open.lib?a:a.slice(0,150)).map(b=>bk(b,FORMAT[b.format]+', '+(b.resting?'resting':queued(b)?'queued':STATUS[b.status].toLowerCase()))).join('')}</div>${a.length>150&&!ui.open.lib?act('all',`Show all ${n(a.length)}`,'o','data-k="lib"'):''}`}
const record=()=>`<div class="band"><div class="in"><section class="card"><h2>The permanent record</h2><p class="mut mts">Every draw is written down the moment it lands. There is no delete button.</p><ul class="ex mt">${(ui.open.rec?rows('sel'):rows('sel').slice(0,12)).map(hist).join('')||'<li>No selections yet.</li>'}</ul>${rows('sel').length>12&&!ui.open.rec?act('all','Show the full record','o','data-k="rec"'):''}</section></div></div>`;
V.choose=()=>{const q=pending(),rb=ui.redeem&&S.books[ui.redeem];
 if(q&&sealed(q))return`<div class="band pinkb"><div class="in"><h1>You left a date waiting</h1><p class="lead">Answer your mystery book before spinning for another.</p><a class="btn d mt" href="#blind-date">Back to the date</a></div></div>${record()}`;
 if(q){const b=S.books[q.book_id]||{...q,id:q.book_id};return`<div class="band plum"><div class="in feat"><div>${cv(b)}</div><div><p>${q.selection_method=='redeem'?'Its second chance has arrived':'The wheel has spoken'}</p><h1>${esc(b.title)}</h1><p class="lead">${esc(b.author)}. ${FORMAT[b.format]}${len(b)?', '+len(b):''}.</p><p class="mts">Drawn from ${pl(q.pool_size,'book')}. This is already on the record.</p><div class="row mt">${act('accept','Accept my fate','y big',`data-id="${q.id}"`)}${decision(q)}</div><p class="mts"><button class="lk" data-a="bypass" data-id="${q.id}">I have a legitimate reason. Skip the drama.</button></p></div></div></div>${record()}`}
 if(rb)return`<div class="band yelb"><div class="in feat"><div>${cv(rb)}</div><div><h1>Redeem this book?</h1><p class="lead">Your selection pool holds one book, chosen by you: <b>${esc(rb.title)}</b> by ${esc(rb.author)}. ${FORMAT[rb.format]}, ${STATUS[rb.status].toLowerCase()}. Nothing else is in the running.</p><div class="mt">${shareCk()}</div><div class="row mt">${act('doredeem','Give it another chance','d big')}${act('unredeem','Use the wheel instead','o')}</div></div></div></div>${record()}`;
 const p=pool(ui.f);if(!books().length)return`<div class="band plum"><div class="in"><h1>Your fateful selection pool</h1><p class="lead">It is empty. The wheel only spins books you own, so add some first.</p><div class="mt">${addBtns}</div></div></div>`;
 return`<div class="band plum"><div class="in g2" style="align-items:center"><div><h1>Your fateful selection pool</h1>${roundNote()}${poolTop(p)}<div>${filt(ui.f,'f')}</div></div><div class="spinbox"><div class="wheel"><canvas id="wheel" role="img" aria-label="Wheel with ${p.yes.length} equal slices, one for each eligible book"></canvas></div><p class="tick" id="tick" aria-live="off">${p.yes.length?'All '+n(p.yes.length)+' are on the wheel':'Nothing to spin'}</p>${act('spin',round().used?'Use my reroll':'Spin the wheel','y big',p.yes.length?'':'disabled')}<div>${shareCk()}</div></div></div></div>${poolList(p,'f')}${record()}`};
function mystery(b,r){const w=[b.subgenre,b.genre].filter(Boolean),k=w.length?w.join(' ').toLowerCase():'',L=b.format=='audiobook'?(b.minutes?`Approximately ${Math.max(1,Math.round(b.minutes/60))} hours`:'Duration unknown'):b.pages?`Approximately ${Math.max(10,Math.round(b.pages/10)*10)} pages`:'Page count unknown';
 const li=a=>a.length<2?a.join(''):a.slice(0,-1).join(', ')+(a.length>2?',':'')+' and '+a.at(-1);
 return`<svg class="seal" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="42" r="34" fill="#8d1230"/><path d="M8 40q4-32 36-34 26 2 30 34-2 30-34 34Q12 74 8 40z" fill="#d42a50"/><circle cx="40" cy="40" r="24" fill="#b51d40"/><path d="M40 55C18 40 27 25 40 34c13-9 22 6 0 21z" fill="#ff9dc0"/></svg><h3>Your next literary encounter</h3><p class="mts"><b>${k?`${/^[aeiou]/.test(k)?'An':'A'} ${esc(k)} book.`:'Genre undisclosed. It prefers to keep you guessing.'}</b></p><p>${L}. ${FORMAT[b.format]} edition.</p>${b.moods?.length?`<p>Mood: ${esc(li(b.moods))}.</p>`:''}${b.themes?.length?`<p>Themes of ${esc(li(b.themes))}.</p>`:''}${b.series||b.series_no?`<p>${b.series_no?`Book ${esc(b.series_no)} in a series.`:'Part of a series.'}</p>`:''}<p class="mts"><i>${esc(say(TEASE,r.id))}</i></p>`}
V['blind-date']=()=>{const q=pending(),rv=ui.reveal&&S.sel[ui.reveal],r=rv||(q&&sealed(q)?q:null);
 if(q&&!sealed(q))return`<div class="band pinkb"><div class="in"><h1>You are already seeing someone</h1><p class="lead">${esc(q.title)} is waiting for an answer first.</p><a class="btn d mt" href="#choose">Go and decide</a></div></div>`;
 if(r){const b=S.books[r.book_id]||{...r,id:r.book_id};return`<div class="band pinkb"><div class="in g2" style="align-items:center"><div class="flip" id="flip"><div><div class="face front" ${rv?'aria-hidden="true"':''}><div class="tag">${mystery(b,r)}</div></div><div class="face backf" ${rv?'':'hidden'}>${rv?`${cv(b)}<h2>${esc(b.title)}</h2><p>${esc(b.author)}</p>`:''}</div></div></div>
 <div>${rv?`<h1>It's a match</h1><p class="lead"><b>${esc(b.title)}</b> by ${esc(b.author)} is now in your reading queue.</p><p class="mts">Why this one: it was a random draw from ${pl(r.pool_size,'eligible book')}${r.filters?.length?' matching '+esc(r.filters.join(', ')):' with no filters'}, a 1 in ${n(r.pool_size)} chance.</p><p class="mts">${wit(r)}</p><div class="row mt">${b.status=='reading'?'':act('start','Start reading now','d big',`data-id="${b.id}"`)}${act('newdate','Done','o')}</div>`:`<h1>Will you accept?</h1><p class="lead">One book from your own shelf, sealed. It came from the ${pl(r.pool_size,'book')} you were shown${r.filters?.length?' ('+esc(r.filters.join(', '))+')':''}. If you decline, you will learn who you stood up.</p><div class="stack mt"><div>${act('acceptdate','Accept the date','d big',`data-id="${r.id}"`)}</div><div class="row">${r.reroll_no<cfg().rerolls?act('reroll',`I'm feeling adventurous (${pl(cfg().rerolls-r.reroll_no,'reroll')} left)`,'o',`data-id="${r.id}"`):''}${act('reject',cfg().tribunal?'Take me to the tribunal':'Decline the date','o',`data-id="${r.id}"`)}</div><button class="lk" data-a="bypass" data-id="${r.id}">I have a legitimate reason. Skip the drama.</button></div>`}</div></div></div>`}
 const p=pool(ui.df),sg=[['mood','moods'],['genre','genre']];
 if(!books().length)return`<div class="band pinkb"><div class="in"><h1>Blind Date With Your Bookshelf</h1><p class="lead">Your bookshelf needs a few eligible singles first.</p><div class="mt">${addBtns}</div></div></div>`;
 return`<div class="band pinkb"><div class="in g2" style="align-items:center"><div><h1>Blind Date With Your Bookshelf</h1><p class="lead">Pick a type, or leave it all to chance. You see every candidate now. You just won't know which one shows up.</p>${roundNote()}${filt(ui.df,'df')}</div><div class="card stack" style="text-align:center"><p class="poolh">${n(p.yes.length)} candidate${p.yes.length==1?'':'s'}</p><p>${Object.keys(FORMAT).map(k=>[p.yes.filter(b=>b.format==k).length,k]).filter(x=>x[0]).map(x=>x[0]+' '+x[1]).join(', ')||'Nobody matches. Lower your standards?'}</p>${p.yes.length==1?'<p class="mut">With one candidate, this is more of an arranged marriage.</p>':''}<div>${act('meet',round().used?'Meet someone else':'Meet my mystery date','y big',p.yes.length?'':'disabled')}</div>${ftext(ui.df).length?`<div>${act('clearf','Completely random','o','data-k="df"')}</div>`:''}<div style="display:grid;justify-content:center">${shareCk()}</div></div></div></div>${poolList(p,'df')}`};
V.tribunal=()=>{const c=allCases(),op=c.filter(x=>!ruling(x)),cl=c.filter(x=>ruling(x)),s=c.filter(x=>x.user_id==me&&x.sentence=='offered'&&!op.includes(x));return`<div class="band plum"><div class="in g2" style="align-items:center"><div><h1>TBR Tribunal</h1><p class="lead">Used up your rerolls and still said no? The court will hear your excuse. It has no actual power, and it knows it.</p><p class="mts">${needsVote().length?`<span class="chip y">${pl(needsVote().length,'case')} awaiting your vote</span>`:''}</p></div>${judge}</div></div><div class="band"><div class="in stack"><h2>Open cases</h2>${op.length?`<div class="g2">${op.map(caseCard).join('')}</div>`:nothing('Court is in recess','No open cases. Reject a book after your last reroll to file one.')}<h2 class="mt">Past rulings</h2>${cl.length?`<div class="g2">${cl.map(caseCard).join('')}</div>`:'<p class="mut">No rulings yet.</p>'}</div></div>`};
V.tracker=()=>{const all=books(),r=all.filter(b=>b.status=='reading'),q=all.filter(queued).sort((a,b)=>a.queued_at-b.queued_at),pz=all.filter(b=>b.status=='paused'),done=all.filter(b=>b.status=='finished'),ses=Object.values(S.sessions).sort((a,b)=>b.date.localeCompare(a.date)||b.created_at-a.created_at),mins=ses.filter(s=>since(s.date)<7).reduce((a,s)=>a+(s.minutes||0),0),days=new Set(myDays());
 const item=(b,btn)=>`<div class="card stack"><div class="mini">${cv(b)}<div><h3>${esc(b.title)}</h3><p class="mut">${esc(b.author)}</p>${progress(b)?`<div class="prog mts"><i style="width:${progress(b)}%"></i></div><p class="sm mut">${n(b.current_page)} of ${n(b.format=='audiobook'?b.minutes:b.pages)} ${b.format=='audiobook'?'minutes':'pages'}</p>`:''}</div></div><div class="row">${btn}</div></div>`,x=b=>`data-id="${b.id}"`;
 return`<div class="band plum"><div class="in"><h1>Reading Tracker</h1><div class="nums mt"><div><b>${streakOf(myDays())}</b>day streak</div><div><b>${n(mins)}</b>minutes this week</div><div><b>${n(done.length)}</b>finished</div></div><div class="cal mt" role="img" aria-label="Reading days in the last four weeks">${Array.from({length:28},(_,i)=>{const d=new Date();d.setDate(d.getDate()-27+i);return`<i class="${days.has(iso(d))?'on':''}${i==27?' now':''}">${d.getDate()}</i>`}).join('')}</div></div></div>
<div class="band"><div class="in stack"><h2>Reading now</h2>${r.length?`<div class="g2">${r.map(b=>item(b,act('log','Log reading','y',x(b))+act('finish','Finished','',x(b))+act('pause','Pause','o',x(b))+act('dnf','Stop here','o',x(b)))).join('')}</div>`:'<p class="mut">No open books.</p>'}
<h2 class="mt">Accepted, waiting to start</h2>${q.length?`<div class="g2">${q.map(b=>item(b,act('start','Start reading','y',x(b))+act('unqueue','Back to the shelf','o',x(b)))).join('')}</div>`:'<p class="mut">Accept a selection and it queues up here.</p>'}
${pz.length?`<h2 class="mt">Paused</h2><div class="g2">${pz.map(b=>item(b,act('start','Resume','',x(b)))).join('')}</div>`:''}
<h2 class="mt">Reading log</h2><ul class="ex">${ses.slice(0,20).map(s=>`<li><span><b>${esc(S.books[s.book_id]?.title||s.title||'A removed book')}</b> <span class="mut">${dstr(s.date)}${s.minutes?', '+pl(s.minutes,'minute'):''}</span></span><button class="lk sm" data-a="unlog" data-id="${s.id}">Remove</button></li>`).join('')||'<li class="mut">No sessions yet.</li>'}</ul></div></div>`};
const inviteUrl=()=>location.origin+'/?join='+group.invite_code;
V.group=()=>{const j=cfg().joined,m=members();
 if(!j&&mode=='live')return`<div class="band plum"><div class="in"><h1>Reading Group</h1><p class="lead">Share the selections you choose, witness your friends, and vote in the tribunal. Your library and reading log stay private.</p></div></div>
<div class="band"><div class="in g2"><form class="card stack" data-f="newgroup" novalidate><h2>Start a group</h2><label>Group name<input id="n-name" maxlength="60" placeholder="The Overdue Society"></label><p class="err" id="n-err" role="alert"></p><button class="btn y">Create the group</button></form><form class="card stack" data-f="joingroup" novalidate><h2>Join a group</h2><label>Invite link or code<input id="j-code" autocapitalize="none" autocomplete="off" value="${esc(ui.join||'')}"></label><p class="err" id="j-err" role="alert"></p><button class="btn">Join</button></form></div></div>`;return`<div class="band plum"><div class="in"><h1>${group&&mode=='live'?esc(group.name):'Reading Group'}</h1><p class="lead">${j?'You are in. Friends see only the selections you share, and never your full library.':'Join to share selections you choose, witness your friends, and vote in the tribunal. Your library and reading log stay private.'}</p><div class="row mt">${j&&mode=='live'&&group?.mine?act('rename','Rename the group','y'):''}${j?act('leave','Leave the group','o'):act('join','Join the group','y big')}</div></div></div>
<div class="band"><div class="in stack"><h2>Members</h2><div class="g3">${[...(S.club[me]?[me]:[]),...m].map(i=>{const c=S.club[i],s=c.selections||[];return`<div class="card"><h3>${i==me?'You':esc(who(i))}</h3><p>${s.filter(r=>r.accepted).length} accepted, ${s.filter(r=>r.accepted===false).length} rejected, ${s.filter(r=>r.completed_at).length} finished</p><p class="mut sm">${c.days?streakOf(c.days)+' day streak':'Streak not shared'}</p>${group?.mine&&mode=='live'&&i!=me?`<button class="lk sm" data-a="kick" data-id="${i}">Remove from group</button>`:''}</div>`}).join('')||'<p class="mut">Nobody has joined yet.</p>'}</div>
${mode=='live'?`<section class="card stack"><h2>Invite friends</h2><p>Send this link. Friends make a free account with an email and password, and that puts them in this group. Anyone who already has an account opens the link and presses Join.</p><label>Invite link<input id="invlink" readonly value="${esc(inviteUrl())}"></label><div class="row">${act('copy','Copy invite link','y')}${group.mine?act('newinvite','Replace the link','o'):''}</div>${group.mine?'<p class="mut sm">Replacing it stops the old link from working. Current members stay.</p>':''}</section>`:''}
<h2 class="mt">Group activity</h2>${groupFeed(ui.open.feed?200:12)}${feed().length>12&&!ui.open.feed?act('all','Show more','o','data-k="feed"'):''}</div></div>`};
V.profile=()=>{const s=cfg(),a=rows('sel'),c=(id,k,t,d)=>`<label class="ck"><input type="checkbox" id="${id}" data-s="${k}" ${s[k]?'checked':''}><span>${t}<br><span class="mut sm">${d}</span></span></label>`;return`<div class="band plum"><div class="in"><h1>Profile & Settings</h1><p class="lead">${pl(a.filter(r=>r.accepted).length,'selection')} accepted, ${n(a.filter(r=>r.accepted===false).length)} rejected, ${n(a.filter(r=>r.completed_at).length)} finished.</p></div></div>
<div class="band"><div class="in g2"><section class="card stack"><h2>House rules</h2><label>Rerolls before the tribunal<select id="s-rr" data-s="rerolls">${opt({0:'None. Brave.',1:'One',2:'Two',3:'Three',5:'Five'},s.rerolls)}</select></label><label>Days to start an accepted book<select id="s-sd" data-s="start_days">${opt({3:'3 days',7:'7 days',14:'14 days',30:'30 days'},s.start_days)}</select></label><label>Humor<select id="s-hu" data-s="humor">${opt({full:'Sassy',gentle:'Gentle'},s.humor)}</select></label>${c('s-tr','tribunal','Hold tribunals','Turn off to simply record rejections.')}</section>
<section class="card stack"><h2>Sharing</h2>${c('s-sh','share_default','Share new selections by default','You can still change it before each draw. Applies once you join the group.')}${c('s-st','share_streak','Show my streak to the group','Shares which days you read, not what.')}</section>
${mode=='live'?`<section class="card stack"><h2>Your account</h2><form data-f="name" class="stack" novalidate><label>Name your group sees<input id="p-name" maxlength="40" value="${esc(myName)}"></label><p class="err" id="p-err" role="alert"></p><button class="btn">Save name</button></form><div class="row">${act('pw','Change password','o')}${act('signout','Sign out','o')}</div></section>`:''}
<section class="card stack"><h2>Your data</h2><p>${pl(books().length,'book')}, ${pl(a.length,'selection')}, ${pl(Object.keys(S.sessions).length,'reading session')}. Other members cannot see your library. Whoever runs the site can reach its database.</p><div class="row">${mode=='live'?act('export','Download my data'):''}${mode=='live'?act('demo','Visit the demo shelf','o'):act('exitDemo','Leave the demo','o')}</div>${mode=='live'?'<button class="lk" data-a="bye">Delete my account</button>':''}</section></div></div>`};

/* ---------- sign in ---------- */
ui.auth='in';
V.auth=()=>{const up=ui.auth=='up',f=ui.auth=='forgot',inv=ui.join;return`<div class="band plum authb"><div class="in g2" style="align-items:center"><div>${judge}<h1>TBR Accountability Club</h1><p class="lead">${inv?'You have been summoned. Make an account or sign in to join your friends’ reading group.':'Spin a wheel, meet a mystery book, and answer to your friends for every excuse. Only books you already own.'}</p><div class="mt">${act('demo','Look around the demo shelf','o')}</div></div>
<form class="card stack" data-f="auth" novalidate><h2>${f?'Reset your password':up?'Make an account':'Sign in'}</h2>${up?'<label>Name your group sees<input id="a-name" maxlength="40" autocomplete="nickname"></label>':''}<label>Email<input id="a-email" type="email" autocomplete="email" autocapitalize="none"></label>${f?'':`<label>Password${up?' <span class="mut">8 characters or more</span>':''}<input id="a-pass" type="password" autocomplete="${up?'new-password':'current-password'}"></label>`}<p class="err" id="a-err" role="alert"></p><button class="btn y" id="a-go">${f?'Email me a reset link':up?'Make my account':'Sign in'}</button>
<div class="row sp"><button type="button" class="lk" data-a="authmode" data-v="${up||f?'in':'up'}">${up||f?'I have an account':'I need an account'}</button>${up||f?'':C.email?'<button type="button" class="lk" data-a="authmode" data-v="forgot">Forgot password</button>':'<span class="mut sm">Forgot your password? Ask whoever runs the club to reset it.</span>'}</div></form></div></div>`};
V.failed=()=>`<div class="band plum"><div class="in"><h1>The library doors are stuck</h1><p class="lead">Your books are safe, but they could not be loaded. Check your connection and try again.</p><div class="row mt">${act('retry','Try again','y')}${act('signout','Sign out','o')}</div></div></div>`;

/* ---------- render ---------- */
let route='dashboard',lastHtml='',down=false;
const navHtml=()=>{if(gate())return'';const nv=needsVote().length,pd=pending();return NAV.map(([k,t])=>`<a href="#${k}" ${k==route?'aria-current="page"':''}>${t.replace('&','&amp;')}${k=='tribunal'&&nv?`<i>${nv}</i>`:''}${pd&&k==(sealed(pd)?'blind-date':'choose')?'<i>1</i>':''}</a>`).join('')};
addEventListener('pointerdown',()=>down=true,true);for(const k of['pointerup','pointercancel'])addEventListener(k,()=>setTimeout(()=>{down=false;if(dirty&&!busy)paint()},60),true);
const gate=()=>mode=='auth'?'auth':mode=='failed'?'failed':null;
const go=r=>{if(location.hash=='#'+r)paint(1);else location.hash=r};
function paint(force){
  if(mode=='loading')return;
  const a=document.activeElement,v=$('#view');
  if(busy||(down&&!force)){dirty=true;return}
  if(!force&&a&&v.contains(a)&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)){dirty=true;return}
  dirty=false;const html=navHtml()+(late?'<div class="band yelb" style="padding-block:10px" role="status">The club’s records are not answering yet. What you see may be out of date.</div>':'')+V[gate()||route]();
  if(!force&&html===lastHtml)return;lastHtml=html;const id=a?.id,y=scrollY,open=$$('details[open]',v).map(d=>d.id);
  $('#demo').hidden=mode!='demo';document.body.classList.toggle('gate',!!gate());
  $('#nav').innerHTML=navHtml();v.innerHTML=html.slice(navHtml().length);
  open.forEach(i=>i&&$('#'+i)&&($('#'+i).open=true));if(id&&v.querySelector('#'+CSS.escape(id)))$('#'+CSS.escape(id)).focus({preventScroll:true});
  if(force!=='top')scrollTo(0,y);
  if($('#wheel'))drawWheel(pool(ui.f).yes,0);
  if(ui.reveal&&$('#flip')){if(ui.flipped)$('#flip').classList.add('on');else{ui.flipped=true;busy=true;$('#flip').getBoundingClientRect();requestAnimationFrame(()=>$('#flip')?.classList.add('on'));setTimeout(()=>{busy=false;if(dirty)paint()},still?0:1100)}}
}
function nav(){const h=location.hash.slice(1);if(h=='main')return;const r=NAV.some(x=>x[0]==h)?h:'dashboard';if(route=='blind-date'&&r!=route)ui.reveal=null;if(route=='choose'&&r!=route)ui.redeem=null;route=r;busy=false;paint('top');scrollTo(0,0);$('#nav a[aria-current]')?.scrollIntoView({block:'nearest',inline:'center'});document.title='TBR Accountability Club'}
addEventListener('hashchange',nav);
document.addEventListener('focusout',()=>setTimeout(()=>{if(dirty&&!busy)paint()},0));
let tT;function toast(t){const e=$('#toast');e.textContent=t;e.classList.add('on');clearTimeout(tT);tT=setTimeout(()=>e.classList.remove('on'),4200)}
function drawWheel(list,rot){const c=$('#wheel');if(!c)return;const w=c.clientWidth,r=devicePixelRatio||1;if(c.width!=Math.round(w*r))c.width=c.height=Math.round(w*r);const g=c.getContext('2d'),R=w/2,N=list.length||1,s=2*Math.PI/N;
  g.setTransform(r,0,0,r,0,0);g.clearRect(0,0,w,w);g.translate(R,R);g.fillStyle='#2d0a21';g.beginPath();g.arc(0,0,R,0,7);g.fill();g.rotate(rot-Math.PI/2);
  for(let i=0;i<N;i++){const b=list[i],[bg,t]=b?COLORS[(i%COLORS.length==0&&i==N-1&&N>1)?1:i%COLORS.length]:['#7a1f5c','#fff'];g.fillStyle=bg;g.beginPath();g.moveTo(0,0);g.arc(0,0,R-9,i*s,(i+1)*s);g.fill();
    if(b&&N<=44){g.save();g.rotate((i+.5)*s);g.fillStyle=t;g.font=`700 ${Math.min(15,Math.max(9,R*s*.5))}px Figtree,sans-serif`;g.textAlign='right';g.textBaseline='middle';let x=b.title;while(g.measureText(x).width>R*.62&&x.length>4)x=x.slice(0,-2);g.fillText(x==b.title?x:x.trim()+'…',R-18,0);g.restore()}}
  g.fillStyle='#ffd91f';g.beginPath();g.arc(0,0,R*.14,0,7);g.fill();g.fillStyle='#2d0a21';g.beginPath();g.arc(0,0,R*.05,0,7);g.fill()}
function spin(){const list=pool(ui.f).yes;if(!list.length||pending())return;const b=draw('wheel',list,ftext(ui.f)),i=list.indexOf(b),s=2*Math.PI/list.length,end=(still?0:12*Math.PI)-(i+.2+Math.random()*.6)*s,T=still?1:4600,t0=performance.now();busy=true;
  $$('#view button,#view select,#view input').forEach(e=>e.disabled=true);$('.wheel').scrollIntoView({block:'center',behavior:still?'auto':'smooth'});
  const done=()=>{busy=false;paint('top');scrollTo(0,0);toast('It is on the record.')};
  const f=t=>{if(!busy||!$('#wheel'))return;const k=Math.min(1,(t-t0)/T),rot=end*(1-Math.pow(1-k,3.4));drawWheel(list,rot);const a=((-rot)%(2*Math.PI)+2*Math.PI)%(2*Math.PI);$('#tick').textContent=list[Math.floor(a/s)%list.length].title;if(k<1)requestAnimationFrame(f);else setTimeout(done,still?0:900)};requestAnimationFrame(f)}

/* ---------- dialogs ---------- */
let modal=null;
const M={};
function open(k,x={},vals){modal={k,x};const d=$('#dlg');d.innerHTML=M[k](x);if(!d.open)d.showModal();if(vals)for(const i in vals){const e=d.querySelector('#'+CSS.escape(i));if(e&&e.type!='file'){if(/checkbox|radio/.test(e.type))e.checked=vals[i];else e.value=vals[i]}}d.scrollTop=0}
const shut=()=>{modal=null;$('#dlg').close()};
$('#dlg').addEventListener('close',()=>{modal=null;if(dirty)paint()});
const X=(t)=>`<div class="row sp"><h2 id="dlgt">${t}</h2><button class="lk" data-a="shut">Close</button></div>`;
M.book=({id})=>{const b=S.books[id];if(!b)return X('Book not found');const o=owned(b),p=picks(b),x=`data-id="${id}"`;return`${X(esc(b.title))}<div class="feat mt"><div>${cv(b)}</div><div class="stack"><p><b>${esc(b.author)}</b><br>${[FORMAT[b.format],len(b),[b.genre,b.subgenre].filter(Boolean).join(', '),b.series&&b.series+(b.series_no?' #'+b.series_no:'')].filter(Boolean).map(esc).join('<br>')}</p><p>${[...(b.moods||[]),...(b.themes||[])].map(t=>`<span class="chip">${esc(t)}</span>`).join(' ')}</p><p>${o?`Owned ${o.about?'about ':''}${pl(o.days,'day')}, going by ${o.src} (${o.about?o.date.slice(0,4)+', roughly':dstr(o.date)}).`:'Ownership date unknown.'} ${p.length?`Selected ${pl(p.length,'time')}, rejected ${rejects(b)}.`:'Never selected.'}</p><label>Status<select id="bstatus" ${x}>${opt(STATUS,b.status)}</select></label></div></div>
<div class="row mt">${b.confirmed?'':act('confirm','Yes, I own this','y',x)}${b.status=='reading'?act('log','Log reading','y',x):b.confirmed&&!queued(b)&&!b.resting?act('redeem','Redeem this book','y',x):''}${queued(b)?act('start','Start reading','y',x):''}${act('rest',b.resting?'Wake it up':'Let it rest','o',x)}${act('edit','Edit details','o',x)}</div>${b.resting?'<p class="mut mts">Resting books are left out of every draw and award. No questions asked.</p>':''}`};
M.edit=x=>{const{id}=x,b=S.books[id]||{format:'physical',status:'unread'},o=S.own[id]||{};x.was??=S.books[id]&&{...S.books[id]};const I=(k,t,v,x='')=>`<label>${t}<input id="e-${k}" value="${esc(v)}" ${x}></label>`;return`${X(id?'Edit book':'Add a book')}<form data-f="edit" class="mt" novalidate><div class="f2">
<div class="wide">${I('title',id?'Title':'Title or ISBN',b.title,`required maxlength="300" autocomplete="off" ${id?'':'placeholder="Start typing and pick your book"'}`)}<input type="hidden" id="e-cover" value="${esc(b.cover||'')}"><div class="mts">${act('covers','Look it up','o','type="button"')}${b.cover?' '+act('nocover','Use the drawn cover','o','type="button"'):''}</div><div id="covs" class="sugs" role="group" aria-label="Matching books" aria-live="polite"></div></div>${I('author','Author',b.author,'maxlength="200"')}<label>Format<select id="e-format">${opt(FORMAT,b.format)}</select></label>
${I('date',`When did you get it? <span class="mut">2019, 2019-06 or 2019-06-14</span>`,o.date_acquired?(o.ownership_date_confidence=='exact'?o.date_acquired:o.date_acquired.slice(0,4)):'','placeholder="Leave blank if unknown"')}<label>How sure are you?<select id="e-conf">${opt({exact:'That is the date',approximate:'Roughly then'},o.ownership_date_confidence||'exact')}</select></label>
${I('genre','Genre',b.genre,'list="gl"')}${I('subgenre','Subgenre',b.subgenre)}${I('pages','Pages',b.pages,'inputmode="numeric"')}${I('minutes','Audiobook length in minutes',b.minutes,'inputmode="numeric"')}
${I('moods','Moods <span class="mut">separated by commas</span>',(b.moods||[]).join(', '))}${I('themes','Themes <span class="mut">separated by commas</span>',(b.themes||[]).join(', '))}${I('series','Series',b.series)}${I('series_no','Number in series',b.series_no,'inputmode="numeric"')}
${id?'':`<label>Status<select id="e-status">${opt(STATUS,b.status)}</select></label>`}</div>
<datalist id="gl">${uniq('genre').map(g=>`<option value="${esc(g)}">`).join('')}</datalist>
<p class="mut sm mts">${C.photos&&mode=='live'?'Suggested genres, moods and themes are how Claude reads the published description and catalogue subjects, which are all it is sent. ':''}Blind date teasers use only what is saved here.</p><p class="err" id="e-err" role="alert"></p><div class="row mt sp"><button class="btn y" id="e-save">${id?'Save changes':'Add to my library'}</button>${id?`<button type="button" class="lk" data-a="del" data-id="${id}">Remove from library</button>`:''}</div></form>`};
M.del=({id})=>`${X('Remove this book?')}<p class="mt"><b>${esc(S.books[id]?.title)}</b> leaves your library for good. Its past selections stay on the permanent record.</p><div class="row mt">${act('dodel','Remove it','',`data-id="${id}"`)}${act('shut','Keep it','o')}</div>`;
M.log=({id,serve})=>{const r=books().filter(b=>b.status=='reading'||b.id==id),aud=S.books[id]?.format=='audiobook';return`${X(serve?'Serve your 30 minutes':'Log reading')}${r.length?`<form data-f="log" class="mt stack" novalidate><label>Book<select id="g-book">${opt(Object.fromEntries(r.map(b=>[b.id,b.title])),id)}</select></label><div class="f2"><label>Minutes read<input id="g-min" inputmode="numeric" value="${serve?30:''}"></label><label>Date<input type="date" id="g-date" max="${iso()}" value="${iso()}"></label><label class="wide">Where are you now? <span class="mut">${aud?'Minutes in':'Page number, or minutes in for audio'}, optional</span><input id="g-page" inputmode="numeric" value="${esc(S.books[id]?.current_page||'')}"></label></div><p class="err" id="g-err" role="alert"></p><button class="btn y">Save session</button></form>`:'<p class="mt">Start a book first, then log it here.</p><div class="mt"><a class="btn" href="#tracker" data-a="shut">Open the tracker</a></div>'}`};
M.reject=({id})=>{const r=S.sel[id],g=r.group_visible&&cfg().joined;return`${X(cfg().tribunal?'State your case':'Why not this one?')}<form data-f="reject" class="mt stack"><fieldset><legend>You are rejecting ${sealed(r)?'your mystery date':esc(r.title)} because:</legend>${REASONS.map((t,i)=>`<label class="ck"><input type="radio" name="why" id="why${i}" value="${i}"> ${t}</label>`).join('')}</fieldset>${cfg().tribunal?`<label>Statement to the court <span class="mut">(optional)</span><textarea id="r-plea" rows="2" maxlength="400"></textarea></label><p class="mut sm">${g?'Your group will see the book, your reason and this statement.':'This selection is private, so your own bookshelf will preside.'}</p>`:''}<p class="err" id="r-err" role="alert"></p><div class="row"><button class="btn y">${cfg().tribunal?'File the case':'Reject the book'}</button>${act('bypass','Skip it, legitimately','o',`type="button" data-id="${id}"`)}</div></form>`};
M.rename=()=>`${X('Rename the group')}<form data-f="rename" class="stack mt" novalidate><label>Group name<input id="rn-name" maxlength="60" value="${esc(group.name)}"></label><p class="mut sm">Everyone in the group sees the new name. Your invite link stays the same.</p><p class="err" id="rn-err" role="alert"></p><button class="btn y">Save name</button></form>`;
M.pw=()=>`${X('Change your password')}<form data-f="pw" class="stack mt" novalidate><label>New password <span class="mut">8 characters or more</span><input id="w-pass" type="password" autocomplete="new-password"></label><p class="err" id="w-err" role="alert"></p><button class="btn y">Save password</button></form>`;
M.bye=()=>`${X('Delete your account?')}<p class="mt">Your library, selections, cases, votes and reading log are erased for good, and you leave your group. There is no undo.</p><div class="row mt">${act('dobye','Delete everything')}${act('shut','Keep my account','o')}</div>`;
M.kick=({id})=>`${X('Remove this member?')}<p class="mt"><b>${esc(who(id))}</b> will no longer see the group. Replace the invite link too, or they can come straight back.</p><div class="row mt">${act('dokick','Remove them','',`data-id="${esc(id)}"`)}${act('shut','Keep them','o')}</div>`;
M.import=()=>`${X('Add many books')}<div class="stack mt"><p>Paste one book per line, like <b>Dracula by Bram Stoker</b>, or bring a CSV export from Goodreads, StoryGraph or a spreadsheet with a Title column. A data file downloaded from this club works too.</p><form data-f="parse" class="stack"><label>Paste a list or CSV<textarea id="i-text" rows="7"></textarea></label><label>Or choose a CSV file<input type="file" id="i-file" accept=".csv,.txt,.json,text/csv,text/plain,application/json"></label><label>Format when the list does not say<select id="i-format">${opt(FORMAT,'physical')}</select></label><p class="err" id="i-err" role="alert"></p><button class="btn y">Review the books</button></form></div>`;
M.photo=()=>`${X('Add from a photo')}<div class="stack mt"><p><b>Barcodes:</b> photograph the barcode on the back. Several books in one picture is fine, as long as each barcode is sharp.</p>${C.photos?'<p><b>Covers and spines:</b> photograph a stack or a shelf and the titles are read for you. Shelves work best a few books at a time, straight on.</p>':''}<div class="row"><label class="btn y file">Take a picture<input type="file" id="ph-cam" accept="image/*" capture="environment"></label><label class="btn o file">Choose pictures<input type="file" id="ph-pick" accept="image/*" multiple></label></div><p id="ph-msg" role="status"></p><p class="mut sm">You check the list before anything is added. ${C.photos?'Pictures with no barcode are sent to Anthropic’s Claude to be read. This site does not keep them.':'Pictures stay on your device.'}</p></div>`;
M.review=({list,dup,note,photo})=>`${X('Which of these do you own?')}${note?`<p class="mt"><b>${esc(note)}</b></p>`:''}<p class="mt">${pl(list.length,'new book')}${dup?`, plus ${dup} you already have`:''}. ${photo?'Untick anything that was misread or is not yours.':'Want-to-read lists often include books you do not own, so untick those.'}</p><form data-f="import" class="stack mt"><div class="row"><button type="button" class="tog" data-a="tick" data-v="1">Tick all</button><button type="button" class="tog" data-a="tick">Untick all</button></div><div class="rev">${list.map((b,i)=>`<label class="ck"><input type="checkbox" class="rv" value="${i}" ${b.maybe?'':'checked'}>${b.cover?`<img class="thumb" src="/api/cover?id=${esc(b.cover)}" alt="">`:''}<span>${esc(b.title)} <span class="mut sm">${esc(b.author)}. ${FORMAT[b.format]}, ${STATUS[b.status].toLowerCase()}${b.added_date?', added '+b.added_date:''}</span></span></label>`).join('')}</div><p id="i-prog" role="status"></p><button class="btn y" id="i-go">Add the ticked books</button></form>`;

/* ---------- CSV ---------- */
function csv(t){const o=[];let r=[],c='',q=false;for(let i=0;i<t.length;i++){const x=t[i];if(q){if(x=='"'){if(t[i+1]=='"'){c+='"';i++}else q=false}else c+=x}else if(x=='"')q=true;else if(x==','){r.push(c);c=''}else if(x=='\n'||x=='\r'){if(x=='\r'&&t[i+1]=='\n')i++;r.push(c);o.push(r);r=[];c=''}else c+=x}if(c||r.length){r.push(c);o.push(r)}return o.filter(r=>r.some(x=>x.trim()))}
const okDate=s=>{const m=/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/.exec(s||'');if(!m)return null;const d=`${m[1]}-${p2(m[2])}-${p2(m[3])}`;return iso(new Date(ms(d)))==d&&ms(d)<=Date.now()?d:null};
const num=v=>{const x=parseInt(String(v||'').replace(/[^\d.]/g,''));return x>0?x:null};
const tags=v=>[...new Set(String(v||'').split(',').map(s=>s.trim().toLowerCase()).filter(Boolean))].slice(0,12);
function parse(text,fmt){text=text.replace(/^\uFEFF/,'').trim();
  if(text[0]=='{')try{const j=JSON.parse(text),o=Object.fromEntries((j.book_ownership||[]).map(x=>[x.book_id,x])),s=(v,k)=>typeof v=='string'?v.slice(0,k):'';
    return dedupe((j.books||[]).filter(b=>b&&typeof b.title=='string').map(b=>({title:b.title.trim(),author:s(b.author,200),format:FORMAT[b.format]?b.format:fmt,genre:s(b.genre,100),subgenre:s(b.subgenre,100),pages:num(b.pages),minutes:num(b.minutes),moods:tags(b.moods),themes:tags(b.themes),series:s(b.series,200),series_no:+b.series_no||null,status:STATUS[b.status]?b.status:'unread',resting:!!b.resting,added_date:okDate(b.added_date),finished:okDate(b.finished),last_activity:okDate(b.last_activity),current_page:num(b.current_page),times_abandoned:num(b.times_abandoned)||0,acq:okDate(o[b.id]?.date_acquired),sure:o[b.id]?.ownership_date_confidence=='approximate'?'approximate':'exact'})))}catch{return{list:[],dup:0}}
 const R=csv(text),H=(R[0]||[]).map(h=>h.trim().toLowerCase()),at=(...k)=>k.map(x=>H.indexOf(x)).find(i=>i>=0)??-1,ti=at('title','book title','name');let out=[];
  if(ti>=0&&R.length>1){const I={a:at('author','authors','author name'),f:at('format','binding','media type'),s:at('exclusive shelf','read status','status'),p:at('number of pages','pages','page count'),m:at('minutes','duration (minutes)'),d:at('date added','added','date added to library'),o:at('owned?','owned','owned copies'),g:at('genre'),sg:at('subgenre'),mo:at('moods','mood'),th:at('themes'),se:at('series'),aq:at('date acquired','acquired')};
    out=R.slice(1).map(r=>{const v=k=>I[k]<0?'':(r[I[k]]||'').trim(),f=v('f').toLowerCase(),s=v('s').toLowerCase(),ow=v('o').toLowerCase();let title=(r[ti]||'').trim(),series=v('se'),no=null;const m=/^(.*\S)\s*\(([^()]+?),?\s*#([\d.]+)[^()]*\)$/.exec(title);if(m){title=m[1];series=series||m[2];no=+m[3]}
      return{title,author:v('a'),series,series_no:no,format:/audi/.test(f)?'audiobook':/kindle|ebook|e-book|digital|nook/.test(f)?'digital':/paper|hard|physical|print|cover|bound/.test(f)?'physical':fmt,status:/currently|^reading/.test(s)?'reading':/did-?\s*not|dnf/.test(s)?'dnf':/pause/.test(s)?'paused':/^read$|finished|completed/.test(s)?'finished':'unread',pages:num(v('p')),minutes:num(v('m')),added_date:okDate(v('d')),acq:okDate(v('aq')),genre:v('g'),subgenre:v('sg'),moods:tags(v('mo')),themes:tags(v('th')),maybe:I.o>=0?!(/^(yes|true|y)$/.test(ow)||+ow>0):/to-read|want/.test(s)}})}
  else out=text.split(/\r?\n/).map(l=>{l=l.replace(/^\s*(?:[-*•]|\d+[.)])\s+/,'').trim();const i=l.toLowerCase().lastIndexOf(' by ');return{title:(i>0?l.slice(0,i):l).replace(/[,–—-]\s*$/,'').trim(),author:i>0?l.slice(i+4).trim():'',format:fmt,status:'unread',moods:[],themes:[]}});
  return dedupe(out)}
function dedupe(out){
  const k=b=>(b.title+'|'+b.author).toLowerCase(),seen=new Set(books().map(k));let dup=0;const list=out.filter(b=>b.title&&(seen.has(k(b))?(dup++,false):(seen.add(k(b)),true)));return{list,dup}}

/* ---------- forms ---------- */
const val=i=>$('#'+i)?.value.trim()??'';
const F={
 edit(x){const id=x.id||uid(),err=t=>$('#e-err').textContent=t;if(!val('e-title'))return err('A book needs a title.');if(!x.id&&isbnOf(val('e-title')))return err('That is an ISBN. Look it up, or type the title.');
  const d=val('e-date');let own=null;if(d){const m=/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/.exec(d);if(!m)return err('Write the date as 2019, 2019-06 or 2019-06-14.');
    let full=`${m[1]}-${p2(m[2]||(m[1]==new Date().getFullYear()?1:7))}-${p2(m[3]||1)}`;if(+m[1]<1900||iso(new Date(ms(full)))!=full||ms(full)>Date.now())return err('That date does not exist yet, or ever.');own={date_acquired:full,ownership_date_confidence:m[3]?val('e-conf'):'approximate'}}
  const cover=val('e-cover')||null;
  const st=x.id?{}:{status:val('e-status'),confirmed:true,created_at:Date.now(),added_date:null,times_abandoned:0};
  const now={title:val('e-title'),author:val('e-author'),format:val('e-format'),genre:val('e-genre'),subgenre:val('e-subgenre'),pages:num(val('e-pages')),minutes:num(val('e-minutes')),moods:tags(val('e-moods')),themes:tags(val('e-themes')),series:val('e-series'),series_no:parseFloat(val('e-series_no'))||null,cover};
  // Write only what changed in the form, so details that arrived while it was open are kept.
  const nil=v=>JSON.stringify(v==null||v===''||v.length===0?null:v);if(x.was)for(const k in now)if(nil(now[k])==nil(x.was[k]))delete now[k];
  if(!x.id&&$('#tagmsg')?.dataset.done)markTried(id);
  put('books',id,{id,...st,...now});
  if(own)put('own',id,{id,book_id:id,user_id:me,...own});else if(S.own[id])put('own',id,null);
  shut();toast(x.id?'Saved.':'Added. It is already judging you.');paint(1);if(!x.id)fillNew([id])},
 log(){const b=S.books[val('g-book')],m=num(val('g-min')),d=val('g-date'),pg=num(val('g-page')),serve=modal.x.serve;if(!m&&!pg)return $('#g-err').textContent='Add minutes or your current place.';if(!okDate(d))return $('#g-err').textContent='Pick today or an earlier date.';
  const id=uid();put('sessions',id,{id,book_id:b.id,title:b.title,date:d,minutes:m,page:pg,created_at:Date.now()});if(b.status!='reading')setStatus(b,'reading');
  put('books',b.id,{last_activity:!b.last_activity||d>b.last_activity?d:b.last_activity,...(pg?{current_page:pg}:{})});
  if(serve&&S.cases[serve]&&m>=30)put('cases',serve,{sentence:'served'});shut();toast(serve&&m>=30?'Sentence served. You are free to go.':`Logged. Streak: ${pl(streakOf(myDays()),'day')}.`);paint(1)},
 reject(x){const i=$('[name=why]:checked')?.value;if(i==null)return $('#r-err').textContent='The court requires a reason, even a bad one.';const r=S.sel[x.id],plea=val('r-plea');
  if(!cfg().tribunal){put('sel',r.id,{accepted:false,status:'rejected',rejection_reason:REASONS[i]});shut();toast('Rejected and recorded.');return paint(1)}
  put('sel',r.id,{accepted:false,status:'tribunal',rejection_reason:REASONS[i]});const id=uid();
  put('cases',id,{id,user_id:me,book_id:r.book_id,selection_history_id:r.id,case_status:'open',verdict:null,created_at:Date.now(),reason:REASONS[i],plea,before_group:!!(r.group_visible&&cfg().joined)});shut();toast(`Case filed: You v. ${r.title}.`);go('tribunal')},
 async parse(){const f=$('#i-file').files[0],t=f?await f.text():$('#i-text').value;if(!t.trim())return $('#i-err').textContent='Paste a list or choose a file first.';const r=parse(t,val('i-format'));if(!r.list.length)return $('#i-err').textContent=r.dup?'You already have all of these.':'No titles found in that.';open('review',r)},
 async import(x){const pick=$$('.rv:checked').map(e=>x.list[e.value]);if(!pick.length)return $('#i-prog').textContent='Tick at least one book.';$('#i-go').disabled=true;busy=true;let fresh=[];
  try{const add=pick.map(({maybe,...b})=>({...b,id:uid()}));fresh=add;
    for(let i=0;i<add.length;i+=200){const part=add.slice(i,i+200);
      await putMany('books',part.map(({acq,sure,...b})=>({...b,title:b.title.slice(0,300),author:(b.author||'').slice(0,200),genre:(b.genre||'').slice(0,100),subgenre:(b.subgenre||'').slice(0,100),series:(b.series||'').slice(0,200),moods:b.moods||[],themes:b.themes||[],confirmed:true,resting:!!b.resting,times_abandoned:b.times_abandoned??(b.status=='dnf'?1:0),created_at:Date.now()})));
      const own=part.filter(b=>b.acq).map(b=>({id:b.id,book_id:b.id,date_acquired:b.acq,ownership_date_confidence:b.sure||'exact'}));if(own.length)await putMany('own',own);
      if($('#i-prog'))$('#i-prog').textContent=`${Math.min(i+200,add.length)} of ${add.length} shelved`}
  }catch{busy=false;if($('#i-go')){$('#i-go').disabled=false;$('#i-prog').textContent='Some books did not save. Import the list again: the ones that made it are skipped.'}return}
  busy=false;shut();toast(`${pl(pick.length,'book')} added.`);go('library');if(fresh.length<=60)fillNew(fresh.map(b=>b.id));else if(mode=='live')toast(`${pl(pick.length,'book')} added. That is a big batch, so press Fill in missing details when you are ready.`)}};
/* ---------- finding book details ---------- */
const plain=t=>{const s=String(t||'').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f'’]/g,'').replace(/&/g,' and ').replace(/[^\p{L}\p{N}]+/gu,' ').trim();return s.replace(/^(the|a|an) /,'')};
const short=t=>plain(String(t||'').split(/[:(]/)[0]),surname=a=>{const s=String(a||'').split(',');return plain(s.length>1&&!/\s/.test(s[0].trim())?s[0]:s[0]).split(' ').pop()};
const isbnOf=t=>{const s=t.replace(/[\s-]/g,'');return/^(97[89]\d{10}|\d{9}[\dXx])$/.test(s)?s:null};
async function find(p){const r=await fetch('/api/books?'+new URLSearchParams(p));if(!r.ok)throw new Error((await r.json().catch(()=>({}))).error||'The book catalogues are not answering.');return(await r.json()).books}
// The one book this title can only mean, or nothing. Two authors sharing a title is a question for the reader.
function sure(list,title,author){const t=plain(title),st=short(title),hit=list.filter(d=>(plain(d.title)==t||st&&short(d.title)==st)&&(!author||surname(d.author)==surname(author)||plain(d.author).split(' ').includes(surname(author))));
  if(!author&&new Set(hit.map(d=>surname(d.author))).size>1)return null;return hit.find(d=>d.cover)||hit[0]||null}
// Suggestions drawn from the published description. The server drops anything the description does not back up.
const tagJobs=new Map();
function tagsFor(title,author){const k=title+'|'+author;if(!tagJobs.has(k))tagJobs.set(k,askTags(title,author).catch(e=>{tagJobs.delete(k);throw e}));return tagJobs.get(k)}
async function askTags(title,author){const{data}=await sb.auth.getSession(),r=await fetch('/api/details',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+data.session?.access_token},body:JSON.stringify({title,author})}),j=await r.json().catch(()=>({}));if(!r.ok)throw Object.assign(new Error(j.error||'Suggestions are not answering.'),{full:r.status==429});return j}
const tagFill=(t,b)=>({...(!b.genre&&t.genre?{genre:t.genre}:{}),...(!b.subgenre&&t.subgenre?{subgenre:t.subgenre}:{}),...(!(b.moods||[]).length&&t.moods.length?{moods:t.moods}:{}),...(!(b.themes||[]).length&&t.themes.length?{themes:t.themes}:{})});
const details=(d,b={})=>({...(!b.author&&d.author?{author:d.author}:{}),...((!b.genre||b.genre=='Literary')&&d.genre&&d.genre!=b.genre?{genre:d.genre}:{}),...(!b.series&&d.series?{series:d.series,series_no:d.series_no}:{}),...(!b.pages&&d.pages&&b.format!='audiobook'?{pages:d.pages}:{}),...(d.cover&&(!b.cover||b.cover==d.was)?{cover:d.cover}:{})});
// New books fill in on their own after saving. The list is kept on this device, so closing the page only pauses it.
const pendKey=()=>'tbr-fill-'+me,pend=()=>{try{return JSON.parse(localStorage.getItem(pendKey()))||[]}catch{return[]}},setPend=a=>{try{localStorage.setItem(pendKey(),JSON.stringify(a.slice(-200)))}catch{}};
function fillNew(ids){if(mode!='live')return;setPend([...new Set([...pend(),...ids])]);if(!ui.finding)setTimeout(fillPending,900)}
function fillPending(){if(mode!='live'||ui.finding)return;const ids=pend().filter(id=>S.books[id]&&gaps(S.books[id]));setPend(ids);if(ids.length)findAll(new Set(ids))}
// If that book's form is already open, show what arrived in the boxes that are still empty.
function showIn(id,add){const x=modal?.k=='edit'&&modal.x;if(!x||x.id!=id)return;for(const k in add){setIn(k,Array.isArray(add[k])?add[k].join(', '):add[k],true);x.was[k]=add[k]}}
async function findAll(only){if(ui.finding)return only||toast('Already looking things up.');const todo=books().filter(b=>gaps(b)&&(!only||only.has(b.id)));if(!todo.length)return only||toast('Nothing is missing.');ui.finding=true;const m=mode,u=me;let hit=0,bad=0,k=0,none=0,full='';
  for(const b of todo){if(mode!=m||me!=u||!ui.finding)break;k++;const e=$('#covprog');if(e)e.textContent=`Looking up ${k} of ${todo.length}. ${hit} filled in.`;
    try{let got=false;const save=add=>{if(Object.keys(add).length&&S.books[b.id]&&me==u){got=true;put('books',b.id,add);showIn(b.id,add);dirty=true}};
      if(bare(b)||oldCover(b)){const d=sure(await find({title:b.title,...(b.author?{author:b.author}:{})}),b.title,b.author);if(d&&S.books[b.id])save(details(d,S.books[b.id]));else if(!d&&bare(b))none++;if(oldCover(b))markTried('cover-'+b.id)}
      if(S.books[b.id]?.genre=='Literary'&&!untagged(S.books[b.id]))markTried(b.id);
      const now=S.books[b.id];if(!full&&now?.author&&untagged(now)&&!tried.has(b.id))try{const t=await tagsFor(now.title,now.author);if(S.books[b.id])save(tagFill(t,S.books[b.id]));markTried(b.id)}catch(e){if(!e.full)throw e;full=e.message}
      bad=0;if(got)hit++;if(!full&&me==u)setPend(pend().filter(x=>x!=b.id))}
    catch{if(++bad>2){toast('The book catalogues are not answering. Try again later.');break}}
    if(k<todo.length)await wait(700)}
  ui.finding=false;if(mode!=m||me!=u)return;if(pend().some(id=>!todo.some(b=>b.id==id)))setTimeout(fillPending,900);
  if(bad<3)toast(`${hit||!none?`Filled in ${pl(hit,'book')}. `:''}${none?`${pl(none,'book')} could not be matched for certain, so open ${none>1?'them':'it'} and press Edit details. `:''}${full}`);paint(1)}
let sugs=[],sugNo=0,sugT;
const sugRow=(d,i)=>`<button type="button" class="sug" data-a="pickbook" data-v="${i}">${d.cover?`<img src="/api/cover?id=${esc(d.cover)}" alt="">`:'<span class="noimg"></span>'}<span><b>${esc(d.title)}</b><br><span class="mut sm">${esc([d.author,d.year,d.pages&&d.pages+' pages'].filter(Boolean).join(', '))}</span></span></button>`;
async function suggest(asked){const o=$('#covs'),t=val('e-title'),k=++sugNo;if(!o)return;if(t.length<3){o.innerHTML='';return}
  const isbn=isbnOf(t);if(asked||!sugs.length)o.innerHTML='<p class="mut sm mts">Searching.</p>';
  try{const a=$('#e-author'),au=a.value==a.dataset.auto?'':a.value.trim(),l=await find(isbn?{isbn}:{title:t,...(asked?{}:{typing:1}),...(au?{author:au}:{})});if(k!=sugNo||!$('#covs'))return;sugs=l;const one=asked&&modal?.x.id&&sure(l,t,a.value);if(one)return choose(l.indexOf(one));$('#covs').innerHTML=l.length?l.map(sugRow).join(''):`<p class="mut sm mts">${asked||isbn?'No match found. You can still fill it in yourself.':''}</p>`}
  catch(e){if(k==sugNo&&$('#covs'))$('#covs').innerHTML=`<p class="mut sm mts">${esc(/fetch|network/i.test(e.message)?'No connection.':e.message)} You can still fill it in yourself.</p>`}}
const setIn=(k,v,soft)=>{const e=$('#e-'+k);if(!e)return false;v=v==null?'':String(v);if(soft&&(!v||e.value.trim()))return false;if(e.value.trim()&&e.value!==e.dataset.auto&&!(k=='genre'&&v&&e.value=='Literary'))return false;e.value=v;e.dataset.auto=v;return!!v};
async function suggestTags(d,k){const o=$('#tagmsg');if(!o||!C.photos||!session||mode!='live')return;if(!d.author){o.textContent='Add the author before saving, and the genre, moods and themes can be suggested.';return}if(['genre','subgenre','moods','themes'].every(x=>val('e-'+x)))return;o.textContent='Reading the description for genre, moods and themes.';
  let t='';try{const r=await tagsFor(d.title,d.author);if(k!=sugNo||!$('#tagmsg'))return;const got=[['genre',r.genre],['subgenre',r.subgenre],['moods',r.moods.join(', ')],['themes',r.themes.join(', ')]].filter(([x,v])=>setIn(x,v,true)).map(x=>x[0]);$('#tagmsg').dataset.done=1;if(modal?.x.id)markTried(modal.x.id);
    t=got.length?`Suggested from the published description: ${got.join(', ').replace(/, ([^,]*)$/,' and $1')}. Change anything that looks off.`:r.found?'The description did not say enough to add more.':'No published description found, so the rest is up to you.'}catch(e){t=/fetch|network/i.test(e.message)?'':e.message}
  if(k==sugNo&&$('#tagmsg'))$('#tagmsg').textContent=t}
function choose(i){const d=sugs[i],k=++sugNo;fillIn(d);$('#covs').innerHTML=`${sugRow(d,i).replace('data-a="pickbook"','disabled')}<p class="mut sm mts">Filled in from ${esc(d.source)}. ${d.pages?'Page counts vary by edition, so check yours. ':''}<button type="button" class="lk" data-a="otherbooks">Not this one</button></p><p class="sm" id="tagmsg" role="status"></p>`;$('#e-err').textContent='';suggestTags(d,k)}
function fillIn(d){const set=setIn;for(const x of['subgenre','moods','themes'])set(x,'');
  $('#e-title').value=d.title;set('author',d.author);set('genre',d.genre);set('series',d.series);set('series_no',d.series_no);if($('#e-format').value!='audiobook')set('pages',d.pages);if(d.cover)$('#e-cover').value=d.cover}

/* ---------- photos ---------- */
let zx;const barcodes=()=>zx??=new Promise((ok,no)=>{const s=document.createElement('script');s.src='/vendor/zxing.js';s.onload=()=>{ZXingWASM.prepareZXingModule({overrides:{locateFile:f=>'/vendor/'+f}});ok(ZXingWASM)};s.onerror=()=>{zx=null;no(new Error('The barcode reader did not load. Try again.'))};document.head.append(s)});
async function shrink(file,max){const b=await createImageBitmap(file).catch(()=>{throw new Error('That picture could not be opened. A JPEG or PNG works.')}),k=Math.min(1,max/Math.max(b.width,b.height)),c=document.createElement('canvas');c.width=Math.max(1,Math.round(b.width*k));c.height=Math.max(1,Math.round(b.height*k));c.getContext('2d').drawImage(b,0,0,c.width,c.height);b.close();return c}
async function readPhoto(file){const c=await shrink(file,2600),z=await barcodes(),r=await z.readBarcodes(c.getContext('2d').getImageData(0,0,c.width,c.height),{formats:['EAN13'],tryHarder:true,maxNumberOfSymbols:30});
  const codes=[...new Set(r.filter(x=>x.isValid&&/^97[89]/.test(x.text)).map(x=>x.text))];if(codes.length)return{codes};
  if(!C.photos||!session)return{codes};
  const s=await shrink(file,2000),blob=await new Promise(f=>s.toBlob(f,'image/jpeg',.85)),{data}=await sb.auth.getSession(),x=await fetch('/api/photo',{method:'POST',headers:{'content-type':'image/jpeg',authorization:'Bearer '+data.session?.access_token},body:blob}),j=await x.json().catch(()=>({}));
  if(!x.ok)throw new Error(j.error||'The photo reader is not answering.');return{codes,read:j.books}}
async function fromPhotos(files){const dlg=modal,say=t=>{if(modal==dlg)$('#ph-msg').textContent=t},base={author:'',format:'physical',status:'unread',genre:'',series:'',series_no:null,pages:null,cover:null,moods:[],themes:[]},list=[],miss=[];let err='',blank=0;
  $$('.file input').forEach(i=>i.disabled=true);files=[...files].slice(0,12);
  for(const[i,f]of files.entries()){if(modal!=dlg)return;say(files.length>1?`Reading picture ${i+1} of ${files.length}.`:'Reading the picture.');
    try{const{codes,read=[]}=await readPhoto(f);if(!codes.length&&!read.length)blank++;
      for(const isbn of codes){say(`Found ${pl(codes.length,'barcode')}. Looking them up.`);const d=(await find({isbn}))[0];if(d)list.push({...base,title:d.title,...details(d,base)});else miss.push(isbn)}
      for(const[j,b]of read.entries()){say(`Read ${pl(read.length,'title')}. Looking up ${j+1}.`);const d=await find({title:b.title,...(b.author?{author:b.author}:{})}).then(l=>sure(l,b.title,b.author)).catch(()=>null);list.push({...base,...b,...(d?details(d,{...base,...b}):{})})}
    }catch(e){err=/fetch|network/i.test(e.message)?'No connection. Try again in a moment.':e.message}}
  if(modal!=dlg)return;$$('.file input').forEach(i=>{i.disabled=false;i.value=''});const r=dedupe(list),note=[miss.length&&`No record found for ISBN ${miss.join(', ')}. Add ${miss.length>1?'those':'that one'} by title.`,blank&&`${pl(blank,'picture')} had nothing readable.`,err].filter(Boolean).join(' ');
  if(r.list.length)return open('review',{...r,note,photo:true});
  say(r.dup?'You already have '+(r.dup>1?'all of these.':'that one.'):miss.length||err?note:C.photos?'Nothing readable in that. Try closer, in better light.':'No barcode found. Get closer, hold steady and keep the whole barcode in view.')}
document.addEventListener('error',e=>{if(e.target.tagName=='IMG')e.target.remove()},true);
const friendly=e=>/Invalid login/i.test(e.message)?'That email and password do not match.':/already registered|already exists/i.test(e.message)?'That email already has an account. Sign in instead.':/Email not confirmed/i.test(e.message)?'Check your email for a confirmation link first.':/fetch|network/i.test(e.message)?'No connection. Try again in a moment.':e.message;
Object.assign(F,{
 async auth(){const em=val('a-email'),pw=$('#a-pass')?.value||'',err=t=>$('#a-err')&&($('#a-err').textContent=t),b=$('#a-go'),kind=ui.auth;if(!sb)return err('Accounts are not connected yet. The demo shelf still works.');
  if(!/^\S+@\S+\.\S+$/.test(em))return err('Enter your email address.');if(kind=='up'&&!val('a-name'))return err('Add the name your group will see.');if(kind!='forgot'&&pw.length<(kind=='up'?8:1))return err(kind=='up'?'Use at least 8 characters for the password.':'Enter your password.');
  b.disabled=true;err('');ui.joinNow=!!ui.join;let x;try{x=kind=='up'?await sb.auth.signUp({email:em,password:pw,options:{data:{display_name:val('a-name')},emailRedirectTo:location.origin+(ui.join?'/?join='+encodeURIComponent(ui.join):'/')}}):kind=='forgot'?await sb.auth.resetPasswordForEmail(em,{redirectTo:location.origin}):await sb.auth.signInWithPassword({email:em,password:pw})}catch(e){x={error:e}}
  b.disabled=false;if(x.error){ui.joinNow=false;return err(friendly(x.error))}if(kind=='forgot')return err('If that email has an account, a reset link is on its way.');if(kind=='up'&&!x.data.session)err('Almost there. Open the confirmation link in your email.')},
 async newgroup(){const v=val('n-name');if(!v)return $('#n-err').textContent='Every society needs a name.';await rpc('create_group',{group_name:v},'n-err','Group created. Time to recruit a jury.')},
 async joingroup(){const c=codeOf(val('j-code'));if(!c)return $('#j-err').textContent='Paste an invite link or code.';if(await rpc('join_group',{code:c},'j-err','You are in. Behave accordingly.'))forget()},
 async name(){const v=val('p-name');if(!v)return $('#p-err').textContent='Add a name.';try{await ask(()=>sb.from('profiles').update({display_name:v}).eq('id',me));myName=v;toast('Saved.');document.activeElement?.blur();feedSoon();paint(1)}catch(e){$('#p-err').textContent=friendly(e)}},
 async rename(){const v=val('rn-name');if(!v)return $('#rn-err').textContent='Every society needs a name.';if(await rpc('rename_group',{group_name:v},'rn-err','Group renamed.'))shut()},
 async pw(){const v=$('#w-pass').value;if(v.length<8)return $('#w-err').textContent='Use at least 8 characters.';const{error}=await sb.auth.updateUser({password:v});if(error)return $('#w-err').textContent=friendly(error);shut();toast('Password changed.')}});
const codeOf=v=>{const m=/[?&]join=([\w-]+)/.exec(v);return(m?m[1]:v).trim().toLowerCase()};
const forget=()=>{ui.join='';try{sessionStorage.removeItem('join')}catch{}};
async function rpc(fn,args,errId,ok){try{await chain;await ask(()=>sb.rpc(fn,args));gen++;useFeed(await ask(()=>sb.rpc('club_feed')));toast(ok);paint(1);return true}catch(e){const el=errId&&$('#'+errId);if(el)el.textContent=friendly(e);else toast(friendly(e))}}
document.addEventListener('submit',e=>{const f=e.target.dataset.f;if(!f)return;e.preventDefault();F[f](modal?.x||{})});

/* ---------- actions ---------- */
const B=e=>S.books[e.dataset.id],st=s=>e=>{setStatus(B(e),s);if(modal)shut();toast({reading:'Page one awaits.',finished:'Finished! The shelf applauds.',paused:'Paused. It understands.',dnf:'Stopped. Life is short, books are many.'}[s]);paint(1)};
const A={shut,all(e){ui.open[e.dataset.k]=1;paint(1)},book:e=>open('book',{id:e.dataset.id}),edit:e=>open('edit',{id:e.dataset.id}),import:()=>open('import'),log:e=>open('log',{id:e.dataset.id}),del:e=>open('del',{id:e.dataset.id}),
 dodel(e){const id=e.dataset.id,q=pending();if(q?.book_id==id)return toast('Answer its pending selection first.');put('books',id,null);if(S.own[id])put('own',id,null);shut();toast('Removed.');paint(1)},
 confirm(e){put('books',e.dataset.id,{confirmed:true});open('book',{id:e.dataset.id});paint()},confirmall(){books().filter(b=>!b.confirmed).forEach(b=>put('books',b.id,{confirmed:true}));paint(1)},
 rest(e){const b=B(e);put('books',b.id,{resting:!b.resting});if(modal)shut();toast(b.resting?'Awake and eligible again.':'Resting. No questions asked. Find it in My Library.');paint(1)},
 inc(e){const f=ui[e.dataset.k],s=e.dataset.s;f.include=f.include.includes(s)?f.include.filter(x=>x!=s):[...f.include,s];paint(1)},clearf(e){ui[e.dataset.k]=newF();paint(1)},
 spin,accept(e){const r=S.sel[e.dataset.id];accept(r);ui.redeem=null;toast('Accepted. It is in your queue.');go('tracker')},
 reroll(e){const r=S.sel[e.dataset.id];put('sel',r.id,{accepted:false,status:'rerolled'});ui.redeem=null;toast(r.selection_method=='blind_date'?`You stood up ${r.title}.`:`${r.title} has been turned down, on the record.`);go(r.selection_method=='blind_date'?'blind-date':'choose')},
 reject:e=>open('reject',{id:e.dataset.id}),
 bypass(e){const r=S.sel[e.dataset.id];put('sel',r.id,{accepted:false,status:'bypassed',rejection_reason:REASONS[3]});ui.redeem=null;if(modal)shut();toast(`Excused from ${r.title}. No tribunal.`);paint(1)},
 meet(){const p=pool(ui.df).yes;if(!p.length||pending())return;ui.reveal=null;draw('blind_date',p,ftext(ui.df));paint('top');scrollTo(0,0)},
 acceptdate(e){accept(S.sel[e.dataset.id]);ui.reveal=e.dataset.id;ui.flipped=false;paint(1)},newdate(){ui.reveal=null;go('tracker')},
 redeem(e){if(modal)shut();if(pending()){toast('Answer your pending selection first.');return go(sealed(pending())?'blind-date':'choose')}ui.redeem=e.dataset.id;go('choose');scrollTo(0,0)},unredeem(){ui.redeem=null;paint(1)},
 doredeem(){const b=S.books[ui.redeem];if(!b||pending())return;draw('redeem',[b],['chosen for redemption']);if(b.queued_at&&b.status=='unread')put('books',b.id,{queued_at:null});ui.redeem=null;paint('top');scrollTo(0,0)},
 orn(){const o=ui.orn,u=books().filter(b=>b.confirmed&&!b.resting&&b.status=='unread'&&b.id!=o);if(u.length)ui.orn=u[rnd(u.length)].id;paint(1)},
 start:st('reading'),finish:st('finished'),pause:st('paused'),dnf:st('dnf'),unqueue(e){put('books',e.dataset.id,{queued_at:null});toast('Back on the shelf. The acceptance stays on record.');paint(1)},
 unlog(e){put('sessions',e.dataset.id,null);paint(1)},vis(e){const r=S.sel[e.dataset.id],g=!r.group_visible;put('sel',r.id,{group_visible:g});Object.values(S.cases).filter(c=>c.selection_history_id==r.id&&c.case_status=='open').forEach(c=>put('cases',c.id,{before_group:g}));paint(1)},
 join(){if(mode=='live')return;setCfg({joined:true,joined_at:Date.now()});shareNow();toast('You are in. Behave accordingly.');paint(1)},
 leave(){if(mode=='live')return rpc('leave_group',undefined,'','You left. Your shared selections are gone from the group.');setCfg({joined:false});put('club',me,null);toast('You left. Your shared selections are gone from the group.');paint(1)},
 kick:e=>open('kick',{id:e.dataset.id}),dokick(e){shut();rpc('remove_member',{member:e.dataset.id},'','Removed from the group.')},rename:()=>open('rename'),newinvite(){rpc('new_invite',undefined,'','New link ready. The old one no longer works.')},
 async copy(){try{await navigator.clipboard.writeText(inviteUrl());toast('Invite link copied.')}catch{$('#invlink').select();toast('Press copy on your keyboard.')}},
 authmode(e){ui.auth=e.dataset.v;paint(1)},pw:()=>open('pw'),bye:()=>open('bye'),async dobye(){try{await chain;await ask(()=>sb.rpc('delete_my_account'));shut();await sb.auth.signOut({scope:'local'});toast('Your account is gone. So is the evidence.')}catch(e){toast(friendly(e))}},
 async signout(){await chain;await sb.auth.signOut({scope:'local'})},retry(){boot()},findall(){findAll()},
 covers(){if(!val('e-title'))return $('#e-err').textContent='Add the title first.';suggest(true)},nocover(e){$('#e-cover').value='';e.textContent='Drawn cover it is'},photo:()=>open('photo'),
 pickbook(e){choose(+e.dataset.v)},
 otherbooks(){sugNo++;$('#covs').innerHTML=sugs.map(sugRow).join('')},
 witness(e){ballot(b=>({witnessed:{...b.witnessed,[e.dataset.id]:Date.now()}}));paint(1)},
 vote(e){const id=e.dataset.id,t=val('cm-'+id),o=S.ballots[me]?.votes?.[id];ballot(b=>({votes:{...b.votes,[id]:{id:me+'_'+id,tribunal_case_id:id,voter_id:me,vote:e.dataset.v,comment:t||o?.comment||'',created_at:Date.now()}}}));delete ui['cm-'+id];toast('Vote recorded.');paint(1)},
 comment(e){const id=e.dataset.id,t=val('cm-'+id);if(!t)return toast('Write a comment first.');const k=uid();ballot(b=>({comments:{...b.comments,[k]:{id:k,tribunal_case_id:id,comment:t,created_at:Date.now()}}}));delete ui['cm-'+id];paint(1)},
 rule(e){const c=S.cases[e.dataset.id],r=ruling(c,true);if(r)closeCase(c,r);paint(1)},
 shelfrule(e){const c=S.cases[e.dataset.id],k=c.reason==REASONS[3]?'justified':['unjustified','unjustified','dramatic','justified'][rnd(4)];closeCase(c,{kind:k,verdict:VERDICTS[k][rnd(VERDICTS[k].length)]});paint(1)},
 dismiss(e){put('cases',e.dataset.id,{case_status:'closed',verdict_kind:'withdrawn',verdict:'Case withdrawn for legitimate reasons. The court wishes you well.',sentence:null});paint(1)},
 repent(e){const c=S.cases[e.dataset.id],b=S.books[c.book_id];put('cases',c.id,{sentence:'repented'});put('sel',c.selection_history_id,{repented:true});if(b&&b.status!='reading')put('books',b.id,{queued_at:Date.now(),status:'unread'});toast('Growth. It is in your queue.');paint(1)},
 serve:e=>open('log',{serve:e.dataset.id,id:books().find(b=>b.status=='reading')?.id}),commute(e){put('cases',e.dataset.id,{sentence:'commuted'});paint(1)},
 tick(e){$$('.rv').forEach(c=>c.checked=!!e.dataset.v)},
 demo(){keep=mode=='live'?{S,me,group,names}:null;mode='demo';me='me';S=demoData(Date.now());reset();S.club.me={};shareNow();go('dashboard');scrollTo(0,0)},
 exitDemo(){if(mode!='demo')return;reset();if(keep){({S,me,group,names}=keep);keep=null;mode='live';go('dashboard');feedSoon()}else{me=null;group=null;S=blank();mode='auth';paint('top');scrollTo(0,0);if(session)boot()}},
 export(){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify({books:books(),book_ownership:Object.values(S.own),book_selection_history:rows('sel'),tribunal_cases:Object.values(S.cases),reading_sessions:Object.values(S.sessions),settings:cfg()},null,1)],{type:'application/json'}));a.download='tbr-library.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)}};
let keep=null,session=null;function reset(){Object.assign(ui,{f:newF(),df:newF(),reveal:null,redeem:null,share:null,orn:null,open:{}})}
document.addEventListener('click',e=>{const t=e.target.closest('[data-a]');if(t&&!t.disabled)A[t.dataset.a](t);else if(e.target.id=='dlg'&&modal?.k=='book')shut()});
document.addEventListener('change',e=>{const t=e.target,d=t.dataset;if(t.id.startsWith('ph-')){if(t.files.length)fromPhotos(t.files)}else if(d.fk){ui[d.fk][t.name]=t.value;paint(1)}else if(d.l){ui.lib[d.l]=t.value;$('#lgrid').innerHTML=libGrid()}else if(d.c=='share'){ui.share=t.checked}else if(d.s&&t.id.startsWith('s-')){setCfg({[d.s]:t.type=='checkbox'?t.checked:/^\d+$/.test(t.value)?+t.value:t.value});toast('Saved.')}else if(t.id=='bstatus'){setStatus(S.books[d.id],t.value);open('book',{id:d.id});paint()}});
document.addEventListener('input',e=>{if(e.target.id=='e-title'&&modal&&!modal.x.id){clearTimeout(sugT);sugT=setTimeout(()=>suggest(),450)}else if(e.target.id=='lq'){ui.lib.q=e.target.value;$('#lgrid').innerHTML=libGrid()}else if(e.target.id.startsWith('cm-'))ui[e.target.id]=e.target.value});
let rs;addEventListener('resize',()=>{clearTimeout(rs);rs=setTimeout(()=>{if(!busy&&$('#wheel'))drawWheel(pool(ui.f).yes,0)},150)});

/* ---------- start ---------- */
let booting=0;
async function boot(){const n=++booting;mode='loading';$('#view').innerHTML='<div class="band plum"><div class="in"><h1>Dusting off your shelf</h1><p class="lead">Fetching your books.</p></div></div>';lastHtml='';
  try{await load();if(n!==booting)return;mode='live';late=false;setTimeout(fillPending,1500);if(ui.join&&!group){const c=ui.join;const name=await ask(()=>sb.rpc('invite_preview',{code:c})).catch(()=>null);route='group';if(location.hash!='#group')history.replaceState(null,'','#group');
      // Signing up or in from the invite page is the yes. Someone already signed in still presses Join, so a stray link cannot add them.
      const go=ui.joinNow&&name;ui.joinNow=false;nav();if(go){if(await rpc('join_group',{code:c},'j-err',`You are in ${name}. Behave accordingly.`))forget();return}toast(name?`Press Join to enter ${name}.`:'That invite link has expired. Ask for a fresh one.');return}
    const other=ui.join&&group&&ui.join!=group.invite_code;ui.joinNow=false;if(ui.join)forget();nav();shareNow();if(other)toast(`You are already in ${group.name}. Leave it first to use a different invite.`)}
  catch(e){if(n!==booting)return;mode='failed';paint('top')}}
function signedOut(){booting++;me=null;group=null;names={};S=blank();keep=null;reset();if(modal)shut();mode='auth';paint('top');scrollTo(0,0)}
(async()=>{
  const q=new URLSearchParams(location.search);let j=q.get('join');try{if(j)sessionStorage.setItem('join',j);else j=sessionStorage.getItem('join')}catch{}
  ui.join=j?codeOf(j):'';if(ui.join)ui.auth='up';if(q.has('join'))history.replaceState(null,'',location.pathname+location.hash);
  if(!sb){mode='auth';paint('top');return}
  // Supabase asks for no awaited calls inside this callback, so the work is pushed to the next tick.
  sb.auth.onAuthStateChange((ev,s)=>setTimeout(()=>{session=s;if(ev=='PASSWORD_RECOVERY')open('pw');
    if(!s){if(mode=='demo'){keep=null}else if(mode!='auth')signedOut();return}
    if(mode=='demo'||me===s.user.id)return;me=s.user.id;S=blank();boot()},0))})();
}
