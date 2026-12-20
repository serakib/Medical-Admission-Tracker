/* Personal study command center: daily goal, weekly activity and data-backed subject focus. */
(function () {
  'use strict';
  if (window.__matStudyCommandCenterInstalled) return;
  window.__matStudyCommandCenterInstalled = true;
  const app = window.app;
  const identity = () => typeof app?.getLocalIdentityKey === 'function' ? app.getLocalIdentityKey() : String(app?.authUser?.uid || 'visitor');
  const historyKey = () => 'med_practice_attempt_history_v1_' + identity();
  const goalKey = () => 'mat_daily_question_goal_v1_' + identity();
  const dateKey = ts => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Dhaka',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(ts));
  const todayKey = () => dateKey(Date.now());
  const read = key => { try { const v=JSON.parse(localStorage.getItem(key)||'{}'); return v&&typeof v==='object'&&!Array.isArray(v)?v:{}; } catch(_){return {};} };
  const esc = v => String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const subjects = {biology:{label:'জীববিজ্ঞান',icon:'fa-dna'},chemistry:{label:'রসায়ন',icon:'fa-flask'},physics:{label:'পদার্থবিজ্ঞান',icon:'fa-atom'},english:{label:'ইংরেজি',icon:'fa-language'},gk:{label:'সাধারণ জ্ঞান',icon:'fa-globe'}};
  const subjectId = v => {const s=String(v||'').toLowerCase();if(/bio|জীব/.test(s))return'biology';if(/chem|রসায়ন|রসায়ন/.test(s))return'chemistry';if(/phys|পদার্থ/.test(s))return'physics';if(/english|ইংরেজি/.test(s))return'english';if(/\bgk\b|general|সাধারণ/.test(s))return'gk';return'';};
  const goal = () => {const n=Number(localStorage.getItem(goalKey()));return Number.isFinite(n)&&n>=5&&n<=100?Math.round(n/5)*5:20;};
  const attempts = () => {const h=read(historyKey()),all=[];Object.values(h).forEach(e=>{if(!e||typeof e!=='object')return;const stamps=Array.isArray(e.attemptTimestamps)?e.attemptTimestamps:[],records=Array.isArray(e.attemptRecords)?e.attemptRecords:[];stamps.forEach((ts,i)=>{const n=Number(ts);if(!Number.isFinite(n)||n<=0)return;const rec=records.find(r=>Number(r?.timestamp)===n)||records[i]||{};all.push({key:String(e.key||e.question?.id||''),timestamp:n,subject:subjectId(rec.subject||e.subject||e.question?.subject),correct:rec.correct});});});return all;};
  const style = document.createElement('style');
  style.id='mat-study-command-styles';
  style.textContent = `
    #mat-study-command{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(280px,.85fr);gap:16px}
    #mat-study-command .msc-card{min-width:0;padding:clamp(17px,2vw,24px);border:1px solid var(--line,#e5eaf0);border-radius:22px;background:var(--surface,#fff);box-shadow:0 8px 25px rgba(15,23,42,.045)}
    #mat-study-command .msc-kicker{color:#059669;font-size:10px;font-weight:950;letter-spacing:.13em}
    #mat-study-command .msc-title{margin:5px 0 4px;color:var(--text,#172033);font-size:19px;font-weight:950}
    #mat-study-command .msc-sub{color:var(--muted,#718096);font-size:12px;line-height:1.7}
    #mat-study-command .msc-progress{height:11px;margin:19px 0 10px;overflow:hidden;border-radius:99px;background:rgba(148,163,184,.17)}
    #mat-study-command .msc-progress>span{display:block;width:0;height:100%;border-radius:inherit;background:linear-gradient(90deg,#10b981,#0ea5e9);transition:width .5s ease}
    #mat-study-command .msc-goal-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
    #mat-study-command .msc-count{font-size:clamp(25px,3vw,34px);font-weight:950;color:var(--text,#172033);font-variant-numeric:tabular-nums}
    #mat-study-command .msc-count small{font-size:12px;color:var(--muted,#718096);font-weight:750}
    #mat-study-command .msc-controls{display:flex;gap:7px}
    #mat-study-command .msc-controls button{width:36px;height:36px;border:1px solid var(--line,#e5eaf0);border-radius:11px;background:var(--surface,#fff);color:var(--text,#172033);font-weight:950;cursor:pointer}
    #mat-study-command .msc-controls button:hover{border-color:#10b981;color:#059669}
    #mat-study-command .msc-foot{display:flex;justify-content:space-between;gap:8px;color:var(--muted,#718096);font-size:11px}
    #mat-study-command .msc-bars{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));align-items:end;gap:9px;height:105px;margin-top:18px}
    #mat-study-command .msc-day{display:flex;flex-direction:column;align-items:center;justify-content:end;gap:7px;height:100%;min-width:0}
    #mat-study-command .msc-bar{display:flex;align-items:end;width:min(100%,28px);height:74px;overflow:hidden;border-radius:8px;background:rgba(148,163,184,.12)}
    #mat-study-command .msc-bar span{display:block;width:100%;min-height:0;border-radius:8px;background:linear-gradient(180deg,#34d399,#0ea5e9);transition:height .45s ease}
    #mat-study-command .msc-day small{font-size:10px;color:var(--muted,#718096)}
    #mat-study-command .msc-focus{display:flex;align-items:center;gap:13px;margin-top:17px;padding:14px;border:1px solid rgba(16,185,129,.2);border-radius:16px;background:linear-gradient(110deg,rgba(16,185,129,.07),rgba(14,165,233,.055))}
    #mat-study-command .msc-focus-icon{display:grid;place-items:center;flex:0 0 43px;width:43px;height:43px;border-radius:14px;background:rgba(16,185,129,.13);color:#059669;font-size:18px}
    #mat-study-command .msc-focus-copy{min-width:0;flex:1}
    #mat-study-command .msc-focus-copy strong{display:block;color:var(--text,#172033);font-size:13px;font-weight:950}
    #mat-study-command .msc-focus-copy small{display:block;margin-top:3px;color:var(--muted,#718096);font-size:11px;line-height:1.55}
    #mat-study-command .msc-focus button{flex:0 0 auto;padding:9px 12px;border:0;border-radius:11px;background:#078b70;color:white;font-size:11px;font-weight:900;cursor:pointer}
    #mat-study-command .msc-empty{margin-top:14px;padding:14px;border:1px dashed var(--line,#cbd5e1);border-radius:14px;color:var(--muted,#718096);font-size:12px;line-height:1.7}
    .dark #mat-study-command .msc-card{background:var(--surface,#111827);border-color:var(--line,rgba(148,163,184,.16))}
    .dark #mat-study-command .msc-title,.dark #mat-study-command .msc-count,.dark #mat-study-command .msc-focus-copy strong{color:var(--text,#f1f5f9)}
    @media(max-width:900px){#mat-study-command{grid-template-columns:1fr}}
    @media(max-width:480px){#mat-study-command{gap:10px}#mat-study-command .msc-card{padding:15px;border-radius:17px}#mat-study-command .msc-bars{gap:5px}#mat-study-command .msc-focus{align-items:flex-start;flex-wrap:wrap}#mat-study-command .msc-focus button{margin-left:56px}}
    @media(prefers-reduced-motion:reduce){#mat-study-command .msc-progress>span,#mat-study-command .msc-bar span{transition:none}}
  `;
  document.head.appendChild(style);
  function getData(){
    const list=attempts(),today=todayKey(),todayCount=new Set(list.filter(a=>dateKey(a.timestamp)===today).map(a=>a.key+'|'+a.timestamp)).size,counts=[];
    const dayFmt=new Intl.DateTimeFormat('en',{timeZone:'Asia/Dhaka',weekday:'short'});
    for(let offset=6;offset>=0;offset--){const d=new Date(Date.now()-offset*86400000),key=dateKey(d),n=new Set(list.filter(a=>dateKey(a.timestamp)===key).map(a=>a.key+'|'+a.timestamp)).size;counts.push({label:dayFmt.format(d),count:n});}
    const cutoff=Date.now()-30*86400000,by={};
    list.filter(a=>a.timestamp>=cutoff&&a.subject&&typeof a.correct==='boolean').forEach(a=>{const x=by[a.subject]||(by[a.subject]={total:0,correct:0});x.total++;if(a.correct)x.correct++;});
    const focus=Object.entries(by).filter(([,v])=>v.total>=5).sort((a,b)=>a[1].correct/a[1].total-b[1].correct/b[1].total)[0]||null;
    return {todayCount,counts,focus};
  }
  function render(){
    const home=document.getElementById('view-home'),stats=home?.querySelector('.mat-dashboard-stats');
    if(!home||!stats||home.classList.contains('hidden'))return;
    let panel=document.getElementById('mat-study-command');
    if(!panel){panel=document.createElement('section');panel.id='mat-study-command';panel.className='mat-dashboard-section';panel.setAttribute('aria-label','Personal study command center');stats.closest('.mat-dashboard-section')?.insertAdjacentElement('afterend',panel);}
    if(!panel||panel.dataset.renderedFor===identity()+'|'+todayKey())return;
    const data=getData(),target=goal(),pct=Math.min(100,Math.round(data.todayCount/target*100)),max=Math.max(1,...data.counts.map(x=>x.count));
    const bars=data.counts.map(d=>'<div class="msc-day" aria-label="'+esc(d.label+': '+d.count+' questions')+'"><div class="msc-bar"><span style="height:'+(d.count?Math.max(5,Math.round(d.count/max*100)):0)+'%"></span></div><small>'+esc(d.label)+'</small></div>').join('');
    let focusHtml;
    if(data.focus){const [id,st]=data.focus,meta=subjects[id];focusHtml='<div class="msc-focus"><span class="msc-focus-icon"><i class="fa-solid '+meta.icon+'" aria-hidden="true"></i></span><span class="msc-focus-copy"><strong>Focus next: '+meta.label+'</strong><small>গত ৩০ দিনে '+st.total+'টি attempt · accuracy '+Math.round(st.correct/st.total*100)+'%</small></span><button type="button" data-msc-focus="'+id+'">Practice now</button></div>';}
    else focusHtml='<div class="msc-empty">বিষয়ভিত্তিক focus সাজেস্ট করতে অন্তত একটি বিষয়ে ৫টি recent question attempt দরকার। Practice করলে এখানে আপনার data অনুযায়ী suggestion আসবে।</div>';
    panel.innerHTML='<article class="msc-card"><span class="msc-kicker">DAILY STUDY GOAL</span><h3 class="msc-title">আজকের প্রস্তুতি</h3><p class="msc-sub">নিজের গতিতে ছোট ছোট লক্ষ্য পূরণ করুন। Goal আপনার account অনুযায়ী সংরক্ষিত থাকবে।</p><div class="msc-goal-row"><div class="msc-count">'+data.todayCount+' <small>/ '+target+' questions</small></div><div class="msc-controls"><button type="button" data-msc-goal="-5" aria-label="Decrease daily goal">−</button><button type="button" data-msc-goal="5" aria-label="Increase daily goal">+</button></div></div><div class="msc-progress" role="progressbar" aria-label="Daily question goal" aria-valuemin="0" aria-valuemax="'+target+'" aria-valuenow="'+Math.min(data.todayCount,target)+'"><span style="width:'+pct+'%"></span></div><div class="msc-foot"><span>'+(pct>=100?'আজকের লক্ষ্য পূরণ হয়েছে — দারুণ!':(target-data.todayCount)+'টি প্রশ্ন বাকি')+'</span><span>'+pct+'% complete</span></div></article><article class="msc-card"><span class="msc-kicker">YOUR CONSISTENCY</span><h3 class="msc-title">শেষ ৭ দিনের Activity</h3><p class="msc-sub">Practice history-তে সংরক্ষিত প্রশ্নের attempt থেকে হিসাব করা।</p><div class="msc-bars">'+bars+'</div>'+focusHtml+'</article>';
    panel.dataset.renderedFor=identity()+'|'+todayKey();
    window.dispatchEvent(new Event('mat-study-command-ready'));
  }
  function refresh(force){const panel=document.getElementById('mat-study-command');if(force&&panel)panel.dataset.renderedFor='';render();}
  document.addEventListener('click',event=>{
    const gb=event.target.closest?.('[data-msc-goal]');
    if(gb){const next=Math.max(5,Math.min(100,goal()+Number(gb.dataset.mscGoal)));localStorage.setItem(goalKey(),String(next));refresh(true);return;}
    const fb=event.target.closest?.('[data-msc-focus]');
    if(fb){const id=fb.dataset.mscFocus;if(subjects[id]&&typeof app?.startSubjectExam==='function')app.startSubjectExam(id);}
  });
  function install(){
    if(!window.app)return;
    const submit=app.submitExam?.bind(app);
    if(submit&&!app.__mscSubmitWrapped){app.__mscSubmitWrapped=true;app.submitExam=function(...args){const result=submit(...args);window.setTimeout(()=>refresh(true),0);return result;};}
    const auth=app.setAuthState?.bind(app);
    if(auth&&!app.__mscAuthWrapped){app.__mscAuthWrapped=true;app.setAuthState=function(...args){const result=auth(...args);refresh(true);return result;};}
    render();
    const home=document.getElementById('view-home');
    if(home&&!home.__mscObserver&&'MutationObserver'in window){home.__mscObserver=new MutationObserver(()=>{if(!document.getElementById('mat-study-command'))render();});home.__mscObserver.observe(home,{childList:true,subtree:true});}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
  window.addEventListener('load',install,{once:true});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh(true);});
})();