/* ====== عدّل هنا البيانات الحقيقية ====== */
const DATA={
  demo:true,                 // false قبل البث الحقيقي: يوقف الدردشة والتبرعات الوهمية
  youtubeId:'',              // معرّف فيديو البث المباشر على يوتيوب
  startDate:'2026-12-16',    // تاريخ بدء البث (للعدّاد)
  programDays:90,
  earned:767, contracts:4, raised:1250, goal:5000,
  donateLink:'[رابط التبرع]', hireLink:'[واتساب / إيميل التوظيف]',
};
const CATS=['تقنية وتطوير','تصميم','تسويق ومحتوى'];
// [الاسم، المجال، الفئة، موظَّف؟]
const known=[]; // الأسماء الحقيقية تأتي من data.json
const MEMBERS=Array.from({length:40},(_,i)=>{
  if(known[i]){const[n,r,c,h]=known[i];return{n,r,c,h:!!h}}
  const c=i<20?0:i<32?1:2;
  return{n:'عضو '+(i+1),r:CATS[c],c,h:[20,21,22,32,33].includes(i)};
});
/* ======================================== */

const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const load=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch{return d}};
const fit=()=>$('screen').style.transform=`translate(-50%,-50%) scale(${Math.min(innerWidth/1920,innerHeight/1080)})`;
addEventListener('resize',fit);fit();

const isUrl=u=>/^https?:\/\//.test(u||'');
let served=false,open=[];
function numbers(){
  const total=MEMBERS.length,hired=MEMBERS.filter(m=>m.h).length,rate=total?hired/total:0;
  $('total1').textContent=$('total2').textContent=total;
  $('left').textContent=total-hired;$('hired').textContent=hired;$('rate').textContent=Math.round(rate*100)+'%';
  // حلقة التوظيف: طول القوس = النسبة (محيط الدائرة 2πr)
  const C=2*Math.PI*50.4;$('ringArc').setAttribute('stroke-dasharray',rate?`${rate*C} ${C}`:`0 ${C}`);
  $('hireLink').textContent=isUrl(DATA.hireLink)?DATA.hireLink.replace(/^https?:\/\//,'').split('/')[0]:(DATA.hireLink||'[واتساب / إيميل التوظيف]');
  qr($('hireQr'),DATA.hireLink);
  logos();
  $('demo').hidden=!DATA.demo;
  open=MEMBERS.filter(m=>!m.h);
}

/* شريط شعارات الشركات: مجموعتان متطابقتان تتحركان باستمرار (60.75px/ث كما في التصميم) */
let logoKey='';
function logos(){
  const L=DATA.logos&&DATA.logos.length?DATA.logos:Array(9).fill('[شعار الشركة]');
  const k=JSON.stringify(L);if(k===logoKey)return;logoKey=k;
  const one=x=>`<div class="lg">${/\.(png|jpe?g|svg|webp)(\?|$)/i.test(x)||/^data:image/.test(x)?`<img src="${esc(x)}" alt="">`:esc(x)}</div>`;
  let set=L.slice();while(set.length*162<860)set=set.concat(L);  // مجموعة واحدة تملأ العرض على الأقل
  const w=set.length*162,el=$('logos');
  el.innerHTML=set.concat(set).map(one).join('');
  el.style.setProperty('--set',(document.documentElement.dir==='ltr'?-w:w)+'px');
  el.style.animationDuration=(w/60.75)+'s';
}

const opened=Date.now(),pad=n=>String(n).padStart(2,'0');
function clock(){
  const startAt=new Date(DATA.startDate+'T00:00:00').getTime();
  // في التجربة يبدأ العدّاد من فتح الصفحة، وفي البث الحقيقي من تاريخ البدء
  const s=Math.max(0,Math.floor((Date.now()-(served?DATA.liveSince:opened))/1000));
  $('timer').textContent=`${pad(Math.floor(s/3600))}:${pad(Math.floor(s/60)%60)}:${pad(s%60)}`;
  $('days').textContent=Math.max(0,DATA.programDays-Math.max(0,Math.floor((Date.now()-startAt)/864e5)));
}

// الاسم حسب لغة الشاشة (يعود للعربي إن لم يُكتب الإنجليزي)
const nm=m=>DATA.lang!=='en'?m.n:m.en||m.n.replace(/^عضو (\d+)$/,'Member $1');

// الصورة فوق الحرف الأول؛ إن تعذّر تحميلها يبقى الحرف
const pic=(m,cls)=>`<div class="${cls}">${esc(nm(m)[0])}${m.img?`<img src="${esc(m.img)}" alt="" onerror="this.remove()">`:''}</div>`;
// رمز QR حقيقي للروابط فقط، وإلا يبقى رمز التصميم المؤقت
function qr(el,url){
  if(!el||!window.QRCode||!isUrl(url))return;
  if(el.dataset.url===url)return;el.dataset.url=url;
  el.innerHTML='';const s=el.clientWidth-12;new QRCode(el,{text:url,width:s,height:s,correctLevel:QRCode.CorrectLevel.M});
}

/* بطاقة «تعرّف على موهبة» — تتبدّل كل 10 ثوانٍ */
let ti=0;
function talent(){
  const m=open[ti%open.length];ti++;if(!m)return;
  const box=$('talent');box.classList.add('swap');
  setTimeout(()=>{
    box.innerHTML=`<div class="kick"><span class="t-label acc"><img class="dot" src="assets/dot-accent.svg" alt="">تعرّف على موهبة</span><span class="t-caption mut" dir="ltr">${(ti-1)%open.length+1} / ${open.length}</span></div>
    <div class="member">${pic(m,'photo')}<div class="nameb"><b>${esc(nm(m))}</b>
      <div class="fieldrow"><span class="t-label acc">${esc(m.r)}</span><span class="avail t-caption acc"><img class="dot" src="assets/dot-accent.svg" alt="">متاح للعمل الآن</span></div></div></div>
    <p class="bio">${m.bio?esc(m.bio):`${esc(m.r)} <span>من غزة</span>`}</p>
    <div class="port"><div class="qr" style="width:88px;height:88px" id="tqr"><img class="ph" src="assets/qr-placeholder.svg" alt=""></div>
      <div class="scan"><div class="lbl"><div class="tile" style="width:18px;height:18px"><img src="assets/link.svg" alt=""></div><span class="t-strong">امسح للملف والتوظيف</span></div>
      <span class="t-caption mut">التالي خلال 10 ث</span><div class="tbar"><i id="tbar"></i></div></div></div>`;
    qr($('tqr'),m.url);
    requestAnimationFrame(()=>{box.classList.remove('swap');$('tbar').classList.add('run')});
  },box.children.length?400:0);
}

/* جدار الأعضاء: 10 بطاقات، تتبدّل الصفحات ثم الأقسام */
let cat=0,page=0;
function wall(){
  const L=MEMBERS.filter(m=>m.c===cat),pages=Math.max(1,Math.ceil(L.length/10));page%=pages;
  $('tabs').innerHTML='<div class="titled t-title">جدار الأعضاء</div><div class="tabs">'+CATS.map((c,i)=>`<button data-c="${i}" class="${i===cat?'on':''}">${c} (${MEMBERS.filter(m=>m.c===i).length})</button>`).join('')+'</div>';
  $('members').innerHTML=L.slice(page*10,page*10+10).map(m=>`<div class="m ${m.h?'hired':''}">${pic(m,'av')}<b>${esc(nm(m))}</b><small>${esc(m.r)}</small>${m.h?'<div class="stamp"><div class="tile"><img src="assets/check.svg" alt=""></div><span>تم التوظيف</span></div>':''}</div>`).join('');
}
$('tabs').onclick=e=>{const c=e.target.dataset.c;if(c===undefined)return;cat=+c;page=0;wall()};
function nextWall(){if(++page*10>=MEMBERS.filter(m=>m.c===cat).length){page=0;cat=(cat+1)%3}wall()}

/* شاشة البث: يوتيوب في الدوام، وقائمة التشغيل بعده (من لوحة الإدارة) */
const cfg=()=>served?DATA:load('cfg',{start:'09:00',end:'17:00',list:[]});
const mins=t=>{const[a,b]=t.split(':');return a*60+ +b};
const isAfter=()=>{const c=cfg(),d=new Date(),m=d.getHours()*60+d.getMinutes();return m<mins(c.start)||m>=mins(c.end)};
const PH=t=>`<div class="ph"><div class="tile" style="width:72px;height:72px"><img src="assets/videocam.svg" alt=""></div><span class="t-h2">${t}</span></div>`;
let key='',pi=0,pt;
function play(){
  clearTimeout(pt);const L=(cfg().list||[]).filter(i=>!i.url.startsWith('blob:')),h=$('media');
  // Nothing in the playlist: the looping "back soon" video (assets/back-soon.mp4, see deploy/back-soon/)
  if(!L.length){h.innerHTML='<video src="assets/back-soon.mp4" autoplay muted loop playsinline></video>';h.firstChild.onerror=()=>{h.innerHTML=PH('نعود قريباً')};return}
  const it=L[pi++%L.length];
  // a single video loops by itself (no reload flicker); several items play in turn, forever
  h.innerHTML=it.type==='video'?`<video src="${esc(it.url)}" autoplay muted playsinline${L.length===1?' loop':''}></video>`:`<img src="${esc(it.url)}" alt="">`;
  const el=h.firstChild;el.onerror=()=>{pt=setTimeout(play,2000)};
  if(it.type==='video')el.onended=play;else pt=setTimeout(play,Math.max(3,+it.dur||8)*1000);
}
// كاميرا المقدّم: على سيرفر البث، يرسل OBS الكاميرا إلى السيرفر ويخبرنا /api/camera متى تكون متصلة.
// محلياً لا يوجد هذا المسار فتبقى الشاشة كما هي.
let cam=null;
async function camPoll(){
  let c=null;try{const r=await fetch('/api/camera',{cache:'no-store'});if(r.ok){const j=await r.json();if(j.ready&&j.url)c=j.url}}catch{}
  if(c!==cam){cam=c;stage()}
}
// ضيوف من برّا (من لوحة التحكم): يظهرون بجانب كاميرا القاعة. "hall" نسخة WebRTC من كاميرا القاعة بنفس تأخير الضيوف.
let G={hall:null,guests:[]};
async function stagePoll(){
  try{const r=await fetch('/api/stage',{cache:'no-store'});if(r.ok){const j=await r.json();if(JSON.stringify(j)!==JSON.stringify(G)){G=j;stage()}}}catch{}
}
function guestGrid(){
  const tiles=[];
  const camSrc=G.hall||cam;
  if(camSrc)tiles.push({url:camSrc,name:'',title:''});
  for(const g of G.guests)tiles.push(g);
  const n=tiles.length,cols=n<=1?1:n<=4?2:3,rows=Math.ceil(n/cols);
  return `<div class="gg" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">`+
    tiles.map(t=>`<div class="gt"><iframe src="${esc(t.url)}" allow="autoplay"></iframe>${t.name?`<div class="gn"><b>${esc(t.name)}</b>${t.title?`<small>${esc(t.title)}</small>`:''}</div>`:''}</div>`).join('')+'</div>';
}
function stage(){
  // في وضع التجربة نعرض شاشة البث المباشر دائماً، إلا إذا أُضيفت قائمة تشغيل
  // على سيرفر البث: الكاميرا متصلة = بث مباشر. انفصلت = قائمة "نعود قريباً" من لوحة الإدارة تتكرر (أو فيديو نعود قريباً إن كانت فارغة).
  // "مباشر" يدوياً يبقي مساحة البث، و"استراحة" يدوياً تعرض القائمة حتى مع اتصال الكاميرا.
  const after=served?DATA.mode==='break'||(DATA.mode!=='live'&&!cam&&!G.guests.length):isAfter()&&!(DATA.demo&&!(cfg().list||[]).length);
  const k=after?'a'+JSON.stringify(cfg().list):'live'+DATA.youtubeId+'|'+cam+'|'+JSON.stringify(G);
  if(k===key)return;key=k;clearTimeout(pt);pi=0;
  $('liveTx').textContent=after?'نعود قريباً':'مباشر';$('live').className=after?'after':'';
  if(after)play();
  else if(G.guests.length)$('media').innerHTML=guestGrid();
  else if(cam)$('media').innerHTML=`<iframe src="${esc(cam)}" allow="autoplay; fullscreen" style="background:#000"></iframe>`;
  else $('media').innerHTML=DATA.youtubeId?`<iframe src="https://www.youtube.com/embed/${encodeURIComponent(DATA.youtubeId)}?autoplay=1&mute=1" allow="autoplay"></iframe>`:PH('مساحة البث الحي');
}

/* دردشة وتفاعلات وتنبيه تبرع */
const BADGE={yt:'<img src="assets/youtube.svg" alt="">',fb:'f',in:'in'};
// دردشة يوتيوب الحقيقية: على سيرفر البث يقرأها /api/chat من YouTube API، وتُدمج مع تعليقات لوحة الإدارة.
let ytMsgs=[],ytSeen=null,ytAlert=null;
function renderMsgs(){
  const all=[...(served?DATA.msgs||[]:[]),...ytMsgs].sort((a,b)=>(a.at||0)-(b.at||0)).slice(-5);
  $('msgs').innerHTML='';all.forEach(m=>msg(m.p,m.w,m.t,m.at));
}
async function chatPoll(){
  try{
    const r=await fetch('/api/chat',{cache:'no-store'});if(!r.ok)return;
    const j=await r.json(),ids=(j.msgs||[]).map(m=>m.id).join();
    if(ids!==ytSeen){ytSeen=ids;ytMsgs=(j.msgs||[]).slice(-5);renderMsgs()}
    const a=(j.alerts||[]).slice(-1)[0],aid=a?a.id:0;
    if(ytAlert!==null&&aid&&aid!==ytAlert)showAlert(a.name,a.amt,a.text);
    ytAlert=aid;
  }catch{}
}
function msg(p,w,t,at){
  p=BADGE[p]?p:'yt';
  const d=document.createElement('div');d.className='msg '+p;
  d.innerHTML=`<span class="pf ${p}">${BADGE[p]}</span><div class="ct"><div class="meta"><span class="who t-strong">${esc(w)}</span><span class="t-caption mut">${new Date(at||Date.now()).toTimeString().slice(0,5)}</span></div><div class="tx">${esc(t)}</div></div>`;
  $('msgs').append(d);while($('msgs').children.length>5)$('msgs').firstChild.remove();
}
// ترتيب الحبوب كما في التصميم (من اليمين): 🔥 💪 🎉 / ❤ 👏
const R={'🔥':540,'💪':410,'🎉':320,'❤':1200,'👏':860};
const EC={'🔥':'e-acc','💪':'e-brand','🎉':'e-acc','❤':'e-live','👏':'e-acc'};
const reacts=()=>$('reacts').innerHTML=Object.entries(R).map(([e,n])=>`<span class="rp"><i class="${EC[e]}">${e}</i><span class="t-label sec">${n>=1000?(n/1000).toFixed(1)+'K':n}</span></span>`).join('');
function bubble(e){
  const s=document.createElement('div');s.className='bub '+EC[e];s.textContent=e;
  s.style.insetInlineStart=(9+Math.random()*24)+'px';$('stage').append(s);setTimeout(()=>s.remove(),3000);
}
function demoRun(){
  const S=[['yt','سارة محمود','متى سيتم الإعلان عن الوظائف الجديدة؟'],['fb','خالد يوسف','شركتنا تبحث عن مطوّر Flutter، كيف أتواصل؟'],['in','محمد الكيلاني','أتمنى التوفيق لكل الأعضاء، مستوى مميز حقاً']];
  S.forEach(s=>msg(...s));let i=0;
  setInterval(()=>msg(...S[i++%S.length]),5000);
  setInterval(()=>{const e=Object.keys(R)[Math.random()*5|0];R[e]++;reacts();bubble(e)},1200);
  const donate=()=>showAlert('أحمد سمير',100,'بالتوفيق لجميع الأعضاء');
  donate();setInterval(donate,20000);
}
let alertT;
function showAlert(name,amt,text){
  $('alert').innerHTML=`<div class="tile" style="width:56px;height:56px;display:grid;place-items:center;font-size:28px">🎁</div><div><span class="t-label acc">تبرع جديد!</span><div class="t-h2">${esc(name)}</div>${text?`<span class="t-label sec">«${esc(text)}»</span>`:''}</div><div class="amt">${/^[\d.]/.test(String(amt))?'$':''}${esc(amt)}</div>`;
  $('alert').classList.remove('hide');clearTimeout(alertT);alertT=setTimeout(()=>$('alert').classList.add('hide'),8000);
}
/* المظهر (فاتح/داكن) واللغة (عربي/إنجليزي) */
const EN={
'برنامج التوظيف عن بُعد':'Remote Hiring Program','موهبة من غزة جاهزة للعمل الآن':'Gaza talents ready to work now',
'يومًا على نهاية البرنامج':'days left in the program','منذ بدء البث':'Live for',
'الأعضاء المحتاجون للتوظيف':'Members seeking jobs','من أصل':'of','عضوًا':'members','تم توظيفهم':'Hired','نسبة التوظيف':'Hiring rate',
'تعرّف على موهبة':'Meet the talent','متاح للعمل الآن':'Available now','من غزة':'from Gaza',
'امسح للملف والتوظيف':'Scan to view & hire','التالي خلال 10 ث':'Next in 10s','مباشر':'LIVE','نعود قريباً':'Back soon','مساحة البث الحي':'Live stream area',
'تبرع جديد!':'New donation!','الدردشة المجمّعة':'Combined chat',
'[شعار الشركة]':'[Company logo]','جدار الأعضاء':'Members wall','تقنية وتطوير':'Tech & Development','تصميم':'Design','تسويق ومحتوى':'Marketing & Content',
'تطوير ويب':'Web development','تطبيقات جوال':'Mobile apps','تصميم جرافيك':'Graphic design','تصميم UI/UX':'UI/UX design','تسويق رقمي':'Digital marketing','تحسين محركات البحث':'SEO','إعلانات مدفوعة':'Paid ads','استشارات هندسية':'Engineering consulting','هندسة بيانات':'Data engineering','مونتاج فيديو':'Video editing','تصميم معماري':'Architectural design','سوشيال ميديا':'Social media',
'تم التوظيف':'Hired','للشركات':'For companies','وظّف موهبة من غزة':'Hire a talent from Gaza','امسح لملفات الأعضاء':'Scan for member profiles','[واتساب / إيميل التوظيف]':'[WhatsApp / hiring email]','بيانات تجريبية — لا تبثّها':'Demo data — do not broadcast'};
const tr=s=>{
  const k=s.trim();if(!k)return s;
  const tab=k.match(/^(.+) \((\d+)\)$/);
  const v=tab&&EN[tab[1]]?`${EN[tab[1]]} (${tab[2]})`:EN[k];
  return v?s.replace(k,()=>v):s;
};
function translate(){
  const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
  while(n=w.nextNode()){
    if(n.parentElement.closest('.msg,script,style'))continue;  // تعليقات الناس تبقى كما كُتبت
    if(n.nodeValue!==n.out)n.ar=n.nodeValue;
    n.out=DATA.lang==='en'?tr(n.ar):n.ar;
    if(n.nodeValue!==n.out)n.nodeValue=n.out;
  }
}
function applyLook(){
  const h=document.documentElement,en=DATA.lang==='en',dirChanged=h.dir!==(en?'ltr':'rtl');
  h.classList.toggle('dark',DATA.theme==='dark');h.lang=en?'en':'ar';h.dir=en?'ltr':'rtl';
  if(dirChanged){logoKey='';logos()}  // اتجاه حركة الشعارات يتبع اتجاه اللغة
  translate();
}
new MutationObserver(translate).observe(document.body,{childList:true,subtree:true,characterData:true});
applyLook();

/* بيانات لوحة الإدارة (عند التشغيل عبر server.js) */
let raw='',lastAlert=null;
async function sync(){
  if(!location.protocol.startsWith('http'))return;
  try{
    const t=await(await fetch('/data')).text();if(t===raw)return;
    const d=JSON.parse(t);if(!d.members)return;
    const first=!served;raw=t;served=true;Object.assign(DATA,d,{demo:false});MEMBERS.splice(0,MEMBERS.length,...d.members.filter(m=>!m.off));
    applyLook();
    if(first)Object.keys(R).forEach(k=>R[k]=0);
    numbers();clock();wall();stage();reacts();
    // أعد رسم بطاقة الموهبة نفسها لتأخذ اللغة والأسماء الجديدة
    ti=first?0:Math.max(0,ti-1);talent()
    renderMsgs();
    const id=d.alert?d.alert.id:0;
    if(lastAlert!==null&&id&&id!==lastAlert)showAlert(d.alert.name,d.alert.amt,d.alert.text);
    lastAlert=id;
  }catch(e){console.error(e)}
}
(async()=>{
  numbers();await sync();
  if(!served){reacts();if(DATA.demo)demoRun();talent()}
  clock();wall();stage();setInterval(sync,2000);
  if(served){camPoll();setInterval(camPoll,3000);stagePoll();setInterval(stagePoll,2000);chatPoll();setInterval(chatPoll,3000)}
})();
setInterval(clock,1000);setInterval(talent,10000);setInterval(nextWall,12000);setInterval(stage,5000);
