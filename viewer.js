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
  // شريط نسبة التوظيف (0% يبقى بداية صغيرة ظاهرة)
  $('rateBar').style.width=(rate*100).toFixed(1)+'%';
  $('hireLink').textContent=isUrl(DATA.hireLink)?DATA.hireLink.replace(/^https?:\/\//,'').split('/')[0]:(DATA.hireLink||'[واتساب / إيميل التوظيف]');
  qr($('hireQr'),DATA.hireLink);
  logos();
  $('demo').hidden=!DATA.demo;
  open=MEMBERS.filter(m=>!m.h);
}

/* شريط شعارات الشركات: مجموعتان متطابقتان تتحركان باستمرار (60.75px/ث كما في التصميم) */
let logoKey='';
// كل شركة {n: الاسم، img: الشعار اختياري}؛ البيانات القديمة نص فقط. إن وُجد الشعار يظهر وحده، وإلا الاسم.
const isImg=x=>/\.(png|jpe?g|svg|webp)(\?|$)/i.test(x||'')||/^data:image/.test(x||'');
const company=x=>typeof x==='string'?(isImg(x)?{n:'',img:x}:{n:x}):x&&typeof x==='object'?{n:String(x.n||''),img:x.img||''}:null;
function logos(){
  const real=(DATA.logos||[]).map(company).filter(c=>c&&(c.n||c.img));
  const L=real.length?real:Array(9).fill({n:'[شعار الشركة]',ph:true});
  const k=JSON.stringify(L);if(k===logoKey)return;logoKey=k;
  // إن تعذّر تحميل الشعار يظهر الاسم مكانه
  const one=c=>c.img?`<div class="lg pic"><img src="${esc(c.img)}" alt="${esc(c.n)}" onerror="this.parentNode.classList.remove('pic');this.replaceWith(this.alt)"></div>`:`<div class="lg${c.ph?' ph':''}"><span>${esc(c.n)}</span></div>`;
  let set=L.slice();while(set.length*162<860)set=set.concat(L);  // مجموعة واحدة تملأ العرض على الأقل
  const w=set.length*162,el=$('logos');
  el.innerHTML=set.concat(set).map(one).join('');
  el.style.setProperty('--set',(document.documentElement.dir==='ltr'?-w:w)+'px');
  el.style.animationDuration=(w/60.75)+'s';
}

// البث المتأخر عن الواقع (deploy/control/delay.js): العدّادات تسبق بمقدار التأخير، فتكون صحيحة عند عرضها على يوتيوب
let late=0;
const opened=Date.now(),pad=n=>String(n).padStart(2,'0');
function clock(){
  const startAt=new Date(DATA.startDate+'T00:00:00').getTime();
  // في التجربة يبدأ العدّاد من فتح الصفحة، وفي البث الحقيقي من تاريخ البدء
  const s=Math.max(0,Math.floor((Date.now()+late-(served?DATA.liveSince:opened))/1000));
  $('timer').textContent=`${pad(Math.floor(s/3600))}:${pad(Math.floor(s/60)%60)}:${pad(s%60)}`;
  // العدّ التنازلي لنهاية البرنامج: تاريخ البدء + مدة البرنامج بالأيام
  const left=Math.max(0,Math.floor((startAt+(+DATA.programDays||0)*864e5-Date.now()-late)/1000));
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
let ti=0,tick=0,agi=0,agRun=0;
/* جدول الفعاليات وتحديات اليوم والفعاليات القادمة: تظهر بدل بطاقة الموهبة: بعد موهبتين تمرّ الصفحات الثلاث وراء بعض (10 ثوانٍ لكل صفحة) ثم تعود الموهبة.
   المصدر /api/agenda (الموقع)؛ محلياً بلا سيرفر التحكم تظهر بيانات تجريبية. */
let AGENDA=null;   // من /api/agenda على سيرفر البث (الفعاليات والتحديات من موقع المسرّعة)
async function agendaLoad(){try{const r=await fetch('/api/agenda',{cache:'no-store'});if(r.ok)AGENDA=await r.json()}catch{}}
const agHas=a=>a&&(a.today.length||a.challenges.length||a.upcoming.length);
const AGENDA_DEMO={today:[{time:'10:00',title:'جلسة لايف: بناء ملف عمل قوي',sub:'Frontend · بث مباشر'},{time:'13:30',title:'يوم مفتوح',sub:'ألعاب وفعاليات للمتدربين'},{time:'16:00',title:'مقابلات مع الشركات',sub:'جميع التخصصات'}],
 challenges:[{time:'حتى 20:00',title:'تحدي تصميم واجهة تطبيق توصيل',sub:'UI/UX · فردي'},{time:'حتى 23:59',title:'تحدي API بسيط بـ Node',sub:'Backend · فرق'}],
 upcoming:[{day:'05',mon:'يناير',title:'منافسة المبرمجين',sub:'Full Stack'},{day:'08',mon:'يناير',title:'ورشة تسويق رقمي',sub:'بث مباشر'},{day:'12',mon:'يناير',title:'يوم التوظيف',sub:'للشركات الشريكة'}]};
const AGSEC=[['جدول الفعاليات','today'],['تحديات اليوم','challenges'],['فعاليات قادمة','upcoming']];
const agSecs=()=>{const A=AGENDA||AGENDA_DEMO;return AGSEC.filter(x=>(A[x[1]]||[]).length)};   // الصفحات الفارغة تُتخطّى
function agenda(){
  const A=AGENDA||AGENDA_DEMO,box=$('talent'),secs=agSecs();
  if(!secs.length)return;
  const S=secs[agi++%secs.length],L=(A[S[1]]||[]).slice(0,4);
  box.classList.add('swap');
  setTimeout(()=>{
    box.innerHTML=`<div class="ag"><div class="agtabs">${secs.map(x=>`<span class="${x===S?'on':''}">${x[0]}</span>`).join('')}</div>`
     +(L.length?L.map(r=>`<div class="row"><div class="dt">${r.day?`<b>${esc(r.day)}</b><small>${esc(r.mon||'')}</small>`:`<b style="font-size:16px">${esc(r.time||'')}</b>`}</div><div class="inf"><b>${esc(r.title)}</b><span>${esc(r.sub||'')}</span></div></div>`).join(''):'<div class="empty">لا يوجد شيء معلن الآن</div>')+'</div>';
    box.classList.remove('swap');
  },400);
}
function talent(){
  if(agRun>0){agRun--;agenda();return}
  if(++tick%3===0&&(AGENDA?agHas(AGENDA):!served)){agRun=agSecs().length-1;agi=0;agenda();return}
  const m=open[ti%open.length];ti++;if(!m)return;
  const box=$('talent');box.classList.add('swap');
  setTimeout(()=>{
    box.innerHTML=`<div class="kick"><span class="t-strong acc"><img class="dot" src="assets/dot-accent.svg" alt="">تعرّف على موهبة</span><span class="cnt t-caption sec" dir="ltr">${(ti-1)%open.length+1} / ${open.length}</span></div>
    <div class="tbody">
      <div class="tinfo">
        <div class="member">${pic(m,'photo')}<div class="nameb"><b>${esc(nm(m))}</b><span class="t-label acc">${esc(m.r)}</span></div></div>
        <span class="avail t-caption acc"><img class="dot" src="assets/dot-accent.svg" alt="">متاح للعمل الآن</span>
        <p class="bio">${m.bio?esc(m.bio):`${esc(m.r)} <span>من غزة</span>`}</p>
      </div>
      <div class="tqr"><div class="qr" style="width:204px;height:204px" id="tqr"><img class="ph" src="assets/qr-placeholder.svg" alt=""></div>
        <div class="lbl"><div class="tile" style="width:20px;height:20px"><img src="assets/link.svg" alt=""></div><span class="t-strong">امسح للملف والتوظيف</span></div></div>
    </div>
    <div class="tbar"><i id="tbar"></i></div>`;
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
  $('tabs').innerHTML='<div class="titled t-title">جدار الأعضاء</div><div class="tabs">'+CATS.map((c,i)=>`<button data-c="${i}" class="c${i}${i===cat?' on':''}"><i></i>${c} (${MEMBERS.filter(m=>m.c===i).length})</button>`).join('')+'</div>'
    +(pages>1?'<div class="pages">'+Array.from({length:pages},(_,i)=>`<i class="${i===page?'on':''}"></i>`).join('')+'</div>':'');
  $('members').innerHTML=L.slice(page*10,page*10+10).map(m=>`<div class="m c${m.c} ${m.h?'hired':''}"><div class="mtop">${pic(m,'av')}<div class="mt"><b>${esc(nm(m))}</b><small>${esc(m.r)}</small></div></div>`
    +`<div class="mst">${m.h?'<div class="tile"><img src="assets/check.svg" alt=""></div><span>تم التوظيف</span>':'<i></i><span>متاح للعمل</span>'}</div></div>`).join('');
}
$('tabs').onclick=e=>{const b=e.target.closest('button');if(!b)return;cat=+b.dataset.c;page=0;wall()};
function nextWall(){if(++page*10>=MEMBERS.filter(m=>m.c===cat).length){page=0;cat=(cat+1)%3}wall()}

/* شاشة البث: يوتيوب في الدوام، وقائمة التشغيل بعده (من لوحة الإدارة) */
const cfg=()=>served?DATA:load('cfg',{start:'09:00',end:'17:00',list:[]});
const mins=t=>{const[a,b]=t.split(':');return a*60+ +b};
const isAfter=()=>{const c=cfg(),d=new Date(),m=d.getHours()*60+d.getMinutes();return m<mins(c.start)||m>=mins(c.end)};
const PH=t=>`<div class="ph"><div class="tile" style="width:72px;height:72px"><img src="assets/videocam.svg" alt=""></div><span class="t-h2">${t}</span></div>`;
let key='',pi=0,pt;
// The stream's sound is what the server's own Chromium plays (it opens this page as localhost), so the break videos must
// play WITH sound there. Any other browser (the dashboard's screen, a visitor) keeps them muted, and a browser that
// refuses sound falls back to muted instead of showing a frozen picture.
const SOUND=location.hostname==='localhost'||location.hostname==='127.0.0.1';
function sound(v){
  if(!SOUND)return;
  v.muted=false;v.volume=1;
  const p=v.play();if(p&&p.catch)p.catch(()=>{v.muted=true;v.play().catch(()=>{})});
}
function play(){
  clearTimeout(pt);const L=(cfg().list||[]).filter(i=>!i.url.startsWith('blob:')),h=$('media');
  // Nothing in the playlist: the looping "back soon" video (assets/back-soon.mp4, see deploy/back-soon/)
  if(!L.length){h.innerHTML=`<video src="assets/back-soon.mp4" autoplay ${SOUND?'':'muted '}loop playsinline></video>`;h.firstChild.onerror=()=>{h.innerHTML=PH('نعود قريباً')};sound(h.firstChild);return}
  const it=L[pi++%L.length];
  // a single video loops by itself (no reload flicker); several items play in turn, forever
  h.innerHTML=it.type==='video'?`<video src="${esc(it.url)}" autoplay ${SOUND?'':'muted '}playsinline${L.length===1?' loop':''}></video>`:`<img src="${esc(it.url)}" alt="">`;
  const el=h.firstChild;el.onerror=()=>{pt=setTimeout(play,2000)};
  if(it.type==='video'){el.onended=play;sound(el)}else pt=setTimeout(play,Math.max(3,+it.dur||8)*1000);
}
// كاميرا المقدّم: على سيرفر البث، يرسل OBS الكاميرا إلى السيرفر ويخبرنا /api/camera متى تكون متصلة.
// محلياً لا يوجد هذا المسار فتبقى الشاشة كما هي.
let cam=null;
async function camPoll(){
  let c=null;try{const r=await fetch('/api/camera',{cache:'no-store'});if(r.ok){const j=await r.json();late=j.delay||0;if(j.ready&&j.url)c=j.url}}catch{}
  if(c!==cam){cam=c;stage()}
}
// كاميرا القاعة في متصفح خارج السيرفر (زر «شاشة البث»): WebRTC (WHEP) مباشرة في <video>، لا صفحة المشغّل في iframe،
// لأن خادم الويب قد يمنع كل الإطارات (X-Frame-Options: DENY). العرض كله في طلب واحد، فلا نحتاج ترويسة Location.
let rtcStop=null;
function rtcPlay(url){
  const v=document.createElement('video');v.autoplay=v.muted=v.playsInline=true;v.style.cssText='background:#000;object-fit:contain';
  $('media').replaceChildren(v);
  const u=new URL(url,location.href),whep=new URL('whep'+u.search,u);
  let pc=null,timer=0,off=false;
  const again=ms=>{clearTimeout(timer);if(off)return;if(pc){pc.onconnectionstatechange=null;pc.close();pc=null}timer=setTimeout(start,ms)};
  async function start(){
    const p=pc=new RTCPeerConnection();timer=setTimeout(()=>again(0),15000);   // no picture in 15 s: try again
    p.addTransceiver('video',{direction:'recvonly'});p.addTransceiver('audio',{direction:'recvonly'});
    p.ontrack=e=>{if(v.srcObject!==e.streams[0])v.srcObject=e.streams[0];v.play().catch(()=>{})};
    p.onconnectionstatechange=()=>{if(['failed','disconnected'].includes(p.connectionState))again(2000)};
    v.onplaying=()=>clearTimeout(timer);
    try{
      await p.setLocalDescription(await p.createOffer());
      if(p.iceGatheringState!=='complete')await new Promise(r=>{p.addEventListener('icegatheringstatechange',()=>{if(p.iceGatheringState==='complete')r()});setTimeout(r,1500)});
      const r=await fetch(whep,{method:'POST',headers:{'Content-Type':'application/sdp'},body:p.localDescription.sdp,signal:AbortSignal.timeout(10000)});
      if(!r.ok)throw Error('WHEP '+r.status);
      const sdp=await r.text();if(p===pc)await p.setRemoteDescription({type:'answer',sdp});
    }catch(e){if(p===pc){console.warn('hall camera:',e.message);again(3000)}}
  }
  start();
  return()=>{off=true;clearTimeout(timer);if(pc){pc.onconnectionstatechange=null;pc.close();pc=null}v.srcObject=null};
}
function stage(){
  // في وضع التجربة نعرض شاشة البث المباشر دائماً، إلا إذا أُضيفت قائمة تشغيل
  // على سيرفر البث: الكاميرا متصلة = بث مباشر. انفصلت أو توقف OBS = قائمة "نعود قريباً" من لوحة الإدارة تتكرر
  // (أو فيديو نعود قريباً إن كانت فارغة)، في كل الأوضاع. "استراحة" يدوياً تعرض القائمة حتى مع اتصال الكاميرا.
  const after=served?DATA.mode==='break'||!cam:isAfter()&&!(DATA.demo&&!(cfg().list||[]).length);
  const k=after?'a'+JSON.stringify(cfg().list):'live'+DATA.youtubeId+'|'+cam;
  if(k===key)return;key=k;clearTimeout(pt);pi=0;if(rtcStop){rtcStop();rtcStop=null}
  $('liveTx').textContent=after?'نعود قريباً':'مباشر';$('live').className=after?'after':'';
  if(after)play();
  else if(cam&&cam.startsWith('/rtc/'))rtcStop=rtcPlay(cam);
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
'تم التوظيف':'Hired','متاح للعمل':'Available','الفريلانس':'Freelance','للشركات':'For companies','وظّف موهبة من غزة':'Hire a talent from Gaza','امسح لملفات الأعضاء':'Scan for member profiles','[واتساب / إيميل التوظيف]':'[WhatsApp / hiring email]','بيانات تجريبية — لا تبثّها':'Demo data — do not broadcast'};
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
  if(served){camPoll();setInterval(camPoll,3000)}
})();
if(location.hostname!=='file'){agendaLoad();setInterval(agendaLoad,300000)}
setInterval(clock,1000);setInterval(talent,10000);setInterval(nextWall,12000);setInterval(stage,5000);
