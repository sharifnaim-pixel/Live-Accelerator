/* ====== عدّل هنا البيانات الحقيقية ====== */
const DATA={
  demo:true,                 // false قبل البث الحقيقي: يُخفي شارة «بيانات تجريبية»
  youtubeId:'',              // معرّف فيديو البث المباشر على يوتيوب
  startDate:'2026-12-16',    // تاريخ بدء البث (للعدّاد)
  programDays:90,
  earned:767, contracts:4,   // الفريلانس: قيمة المشاريع ($) وعددها
  hireLink:'[واتساب / إيميل التوظيف]',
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
  $('flProjects').textContent=(+DATA.contracts||0).toLocaleString('en-US');
  $('flAmount').textContent='$'+Math.round(+DATA.earned||0).toLocaleString('en-US');
  // حلقة التوظيف: طول القوس = النسبة (محيط الدائرة 2πr)
  const C=2*Math.PI*55;$('ringArc').setAttribute('stroke-dasharray',rate?`${rate*C} ${C}`:`0 ${C}`);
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
  // العدّ التنازلي لنهاية البرنامج: تاريخ البدء + مدة البرنامج بالأيام
  const left=Math.max(0,Math.floor((startAt+(+DATA.programDays||0)*864e5-Date.now())/1000));
  $('cdD').textContent=Math.floor(left/86400);$('cdH').textContent=pad(Math.floor(left/3600)%24);
  $('cdM').textContent=pad(Math.floor(left/60)%60);$('cdS').textContent=pad(left%60);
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
    <div class="port"><div class="qr" style="width:104px;height:104px" id="tqr"><img class="ph" src="assets/qr-placeholder.svg" alt=""></div>
      <div class="scan"><div class="lbl"><div class="tile" style="width:18px;height:18px"><img src="assets/link.svg" alt=""></div><span class="t-strong">امسح للملف والتوظيف</span></div>
      <div class="tbar"><i id="tbar"></i></div></div></div>`;
    qr($('tqr'),m.url);fitName(box.querySelector('.nameb b'));
    requestAnimationFrame(()=>{box.classList.remove('swap');$('tbar').classList.add('run')});
  },box.children.length?400:0);
}

// الاسم الطويل يظهر كاملاً: يصغر الخط حتى يدخل في سطرين على الأكثر
function fitName(b){
  if(!b)return;let f=24;b.style.fontSize=f+'px';
  while(f>16&&b.scrollHeight>b.clientHeight+1){f-=1;b.style.fontSize=f+'px'}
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
let G={hall:null,hallWhep:null,delay:0,guests:[]};
async function stagePoll(){
  try{const r=await fetch('/api/stage',{cache:'no-store'});if(r.ok){const j=await r.json();if(JSON.stringify(j)!==JSON.stringify(G)){G=j;stage()}}}catch{}
}
function guestGrid(){
  const tiles=[];
  const camSrc=G.hall||cam;
  if(camSrc)tiles.push({url:camSrc,whep:G.hall?G.hallWhep:null,name:'',title:''});
  for(const g of G.guests)tiles.push({...g,delay:G.delay||0});
  const media=t=>t.whep?`<video data-whep="${esc(t.whep)}" data-delay="${+t.delay||0}" autoplay playsinline></video>`:`<iframe src="${esc(t.url)}" allow="autoplay"></iframe>`;
  const one=(t,x='')=>`<div class="gt${x}">${media(t)}${t.name?`<div class="gn"><b>${esc(t.name)}</b>${t.title?`<small>${esc(t.title)}</small>`:''}</div>`:''}</div>`;
  // a guest sharing their screen: the screen big, everyone else in a column beside it
  const sh=tiles.find(t=>t.sharing);
  if(sh){
    const rest=tiles.filter(t=>t!==sh);
    if(!rest.length)return `<div class="gg">${one(sh,' share')}</div>`;
    return `<div class="gg" style="grid-template-columns:1fr 24%;grid-template-rows:repeat(${Math.max(rest.length,3)},1fr)">`+
      one(sh,' share" style="grid-row:1/-1')+rest.map(t=>one(t)).join('')+'</div>';
  }
  const n=tiles.length,cols=n<=1?1:n<=4?2:3,rows=Math.ceil(n/cols);
  return `<div class="gg" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">`+tiles.map(t=>one(t)).join('')+'</div>';
}
/* The screen's own WebRTC players (WHEP). The hall reaches the server later than a guest (OBS → tunnel → relay),
   so a guest's picture and voice are held back by G.delay ms (set in the dashboard) to stay in step with the hall. */
let players=[];
function closePlayers(){players.forEach(f=>f());players=[]}
function connectPlayers(){document.querySelectorAll('#media video[data-whep]').forEach(v=>players.push(whepPlay(v,v.dataset.whep,+v.dataset.delay||0)))}
function whepPlay(v,url,delay){
  let pc=null,stop=false,t=null;
  const retry=()=>{if(stop)return;try{pc&&pc.close()}catch{}clearTimeout(t);t=setTimeout(go,3000)};
  const go=async()=>{
    if(stop)return;
    pc=new RTCPeerConnection();
    pc.addTransceiver('video',{direction:'recvonly'});pc.addTransceiver('audio',{direction:'recvonly'});
    const ms=new MediaStream();v.srcObject=ms;
    pc.ontrack=e=>{
      ms.addTrack(e.track);
      if(delay){if('jitterBufferTarget' in e.receiver)e.receiver.jitterBufferTarget=delay;else e.receiver.playoutDelayHint=delay/1000}
      v.play().catch(()=>{v.muted=true;v.play().catch(()=>{})});   // a normal browser only autoplays muted
    };
    pc.onconnectionstatechange=()=>{if(['failed','disconnected'].includes(pc.connectionState))retry()};
    try{
      await pc.setLocalDescription(await pc.createOffer());
      await new Promise(ok=>{if(pc.iceGatheringState==='complete')return ok();const w=setTimeout(ok,2000);pc.addEventListener('icegatheringstatechange',()=>pc.iceGatheringState==='complete'&&(clearTimeout(w),ok()))});
      const r=await fetch(url,{method:'POST',headers:{'Content-Type':'application/sdp'},body:pc.localDescription.sdp});
      if(r.status!==201)throw new Error('whep '+r.status);
      await pc.setRemoteDescription({type:'answer',sdp:await r.text()});
    }catch{retry()}
  };
  go();
  return()=>{stop=true;clearTimeout(t);try{pc&&pc.close()}catch{}};
}
function stage(){
  // في وضع التجربة نعرض شاشة البث المباشر دائماً، إلا إذا أُضيفت قائمة تشغيل
  // على سيرفر البث: الكاميرا متصلة = بث مباشر. انفصلت = قائمة "نعود قريباً" من لوحة الإدارة تتكرر (أو فيديو نعود قريباً إن كانت فارغة).
  // "مباشر" يدوياً يبقي مساحة البث، و"استراحة" يدوياً تعرض القائمة حتى مع اتصال الكاميرا.
  const after=served?DATA.mode==='break'||(DATA.mode!=='live'&&!cam&&!G.guests.length):isAfter()&&!(DATA.demo&&!(cfg().list||[]).length);
  const k=after?'a'+JSON.stringify(cfg().list):'live'+DATA.youtubeId+'|'+cam+'|'+JSON.stringify(G);
  if(k===key)return;key=k;clearTimeout(pt);pi=0;closePlayers();
  $('liveTx').textContent=after?'نعود قريباً':'مباشر';$('live').className=after?'after':'';
  if(after)play();
  else if(G.guests.length){$('media').innerHTML=guestGrid();connectPlayers()}
  else if(cam)$('media').innerHTML=`<iframe src="${esc(cam)}" allow="autoplay; fullscreen" style="background:#000"></iframe>`;
  else $('media').innerHTML=DATA.youtubeId?`<iframe src="https://www.youtube.com/embed/${encodeURIComponent(DATA.youtubeId)}?autoplay=1&mute=1" allow="autoplay"></iframe>`:PH('مساحة البث الحي');
}

/* المظهر (فاتح/داكن) واللغة (عربي/إنجليزي) */
const EN={
'برنامج التوظيف عن بُعد':'Remote Hiring Program','موهبة من غزة جاهزة للعمل الآن':'Gaza talents ready to work now',
'باقي على نهاية':'Time left in','البرنامج':'the program','يوم':'days','ساعة':'hrs','دقيقة':'min','ثانية':'sec','منذ بدء البث':'Live for',
'الأعضاء المحتاجون للتوظيف':'Members seeking jobs','من أصل':'of','عضوًا':'members','تم توظيفهم':'Hired','نسبة التوظيف':'Hiring rate',
'تعرّف على موهبة':'Meet the talent','متاح للعمل الآن':'Available now','من غزة':'from Gaza',
'امسح للملف والتوظيف':'Scan to view & hire','مباشر':'LIVE','نعود قريباً':'Back soon','مساحة البث الحي':'Live stream area',
'التوظيف والفريلانس':'Hiring & freelance','مشاريع فريلانس':'Freelance projects','قيمة المشاريع':'Projects value',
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
let raw='';
async function sync(){
  if(!location.protocol.startsWith('http'))return;
  try{
    const t=await(await fetch('/data')).text();if(t===raw)return;
    const d=JSON.parse(t);if(!d.members)return;
    const first=!served;raw=t;served=true;Object.assign(DATA,d,{demo:false});MEMBERS.splice(0,MEMBERS.length,...d.members.filter(m=>!m.off));
    applyLook();
    numbers();clock();wall();stage();
    // أعد رسم بطاقة الموهبة نفسها لتأخذ اللغة والأسماء الجديدة
    ti=first?0:Math.max(0,ti-1);talent();
  }catch(e){console.error(e)}
}
(async()=>{
  numbers();await sync();
  if(!served)talent();
  clock();wall();stage();setInterval(sync,2000);
  if(served){camPoll();setInterval(camPoll,3000);stagePoll();setInterval(stagePoll,2000)}
})();
setInterval(clock,1000);setInterval(talent,10000);setInterval(nextWall,12000);setInterval(stage,5000);
