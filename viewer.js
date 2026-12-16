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

let served=false,open=[];
function numbers(){
const total=MEMBERS.length,hired=MEMBERS.filter(m=>m.h).length;
$('total1').textContent=$('total2').textContent=total;
$('left').textContent=total-hired;$('hired').textContent=hired;$('rate').textContent=Math.round(hired/total*100)+'%';
$('ticks').innerHTML=MEMBERS.map((_,i)=>`<i class="${i<hired?'on':''}"></i>`).join('');
const usd=v=>'$'+v.toLocaleString('en');
$('earned').textContent=usd(DATA.earned);$('contracts').textContent=DATA.contracts;$('raised').textContent=usd(DATA.raised);$('goal').textContent=usd(DATA.goal);
$('goalBar').style.width=Math.min(100,DATA.raised/DATA.goal*100)+'%';
$('giveLink').textContent=DATA.donateLink;$('hireLink').textContent=(DATA.hireLink||'').replace(/^https?:\/\//,'').split('/')[0];
[...document.querySelectorAll('.give .qr')].forEach((el,i)=>qr(el,i?DATA.hireLink:DATA.donateLink));
$('logos').innerHTML=DATA.logos&&DATA.logos.length?DATA.logos.map(n=>`<span>${esc(n)}</span>`).join(''):'<span>[شعار الشركة]</span>'.repeat(10);
$('demo').hidden=!DATA.demo;
open=MEMBERS.filter(m=>!m.h);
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
const av=m=>`<div class="av">${esc(nm(m)[0])}${m.img?`<img src="${esc(m.img)}" alt="" onerror="this.remove()">`:''}</div>`;
// رمز QR حقيقي للروابط فقط
function qr(el,url){
  if(!el||!window.QRCode||!/^https?:\/\//.test(url||''))return;
  el.innerHTML='';el.style.border='0';el.style.padding='5px';
  const s=el.clientWidth-10;new QRCode(el,{text:url,width:s,height:s,correctLevel:QRCode.CorrectLevel.M});
}

/* بطاقة «تعرّف على موهبة» */
let ti=0;
function talent(){
  const m=open[ti%open.length];ti++;if(!m)return;
  $('talent').innerHTML=`<div class="hd"><h2>تعرّف على موهبة</h2><span>${(ti-1)%open.length+1} / ${open.length}</span></div>
  <div class="who">${av(m)}<div><b>${esc(nm(m))}</b>${esc(m.r)} <span class="tag">● متاح للعمل الآن</span></div></div>
  <p style="margin-top:14px;font-size:15px">من غزة</p>
  <div class="qrrow"><div><b>امسح للملف والتوظيف</b><br><span style="color:var(--mut)">التالي خلال 10 ث</span></div><div class="qr" id="tqr">QR</div></div>`;
  qr($('tqr'),m.url);
}

/* جدار الأعضاء: 10 بطاقات، تتبدّل الصفحات ثم الأقسام */
let cat=0,page=0;
function wall(){
  const L=MEMBERS.filter(m=>m.c===cat),pages=Math.ceil(L.length/10);page%=pages;
  $('tabs').innerHTML='<h2>جدار الأعضاء</h2>'+CATS.map((c,i)=>`<button data-c="${i}" class="${i===cat?'on':''}">${c} (${MEMBERS.filter(m=>m.c===i).length})</button>`).join('');
  $('members').innerHTML=L.slice(page*10,page*10+10).map(m=>`<div class="m ${m.h?'hired':''}">${av(m)}${esc(nm(m))}<small>${esc(m.r)}</small>${m.h?'<div class="stamp">✓ تم التوظيف</div>':''}</div>`).join('');
}
$('tabs').onclick=e=>{const c=e.target.dataset.c;if(c===undefined)return;cat=+c;page=0;wall()};
function nextWall(){if(++page*10>=MEMBERS.filter(m=>m.c===cat).length){page=0;cat=(cat+1)%3}wall()}

/* شاشة البث: يوتيوب في الدوام، وقائمة التشغيل بعده (من لوحة الإدارة) */
const cfg=()=>served?DATA:load('cfg',{start:'09:00',end:'17:00',list:[]});
const mins=t=>{const[a,b]=t.split(':');return a*60+ +b};
const isAfter=()=>{const c=cfg(),d=new Date(),m=d.getHours()*60+d.getMinutes();return m<mins(c.start)||m>=mins(c.end)};
const PH=t=>`<div class="ph" style="display:grid;place-content:center"><div class="ic">🎥</div><b>${t}</b></div>`;
let key='',pi=0,pt;
function play(){
  clearTimeout(pt);const L=(cfg().list||[]).filter(i=>!i.url.startsWith('blob:')),h=$('media');
  if(!L.length){h.innerHTML=PH('نعود قريباً');return}
  const it=L[pi++%L.length];
  h.innerHTML=it.type==='video'?`<video src="${esc(it.url)}" autoplay muted playsinline></video>`:`<img src="${esc(it.url)}" alt="">`;
  const el=h.firstChild;el.onerror=()=>{pt=setTimeout(play,2000)};
  if(it.type==='video')el.onended=play;else pt=setTimeout(play,Math.max(3,+it.dur||8)*1000);
}
function stage(){
  // في وضع التجربة نعرض شاشة البث المباشر دائماً، إلا إذا أُضيفت قائمة تشغيل
  const after=served?DATA.mode==='break'||(DATA.mode!=='live'&&isAfter()):isAfter()&&!(DATA.demo&&!(cfg().list||[]).length);
  const k=after?'a'+JSON.stringify(cfg().list):'live'+DATA.youtubeId;
  if(k===key)return;key=k;clearTimeout(pt);pi=0;
  $('live').textContent=after?'● نعود قريباً':'● مباشر';$('live').className=after?'after':'';
  if(after)play();
  else $('media').innerHTML=DATA.youtubeId?`<iframe src="https://www.youtube.com/embed/${encodeURIComponent(DATA.youtubeId)}?autoplay=1&mute=1" allow="autoplay"></iframe>`:PH('مساحة البث الحي');
}

/* دردشة وتفاعلات وتنبيه تبرع — للتجربة فقط */
const PF={yt:'▶',fb:'f',in:'in'};
function msg(p,w,t,at){
  const d=document.createElement('div');d.className='msg';
  d.innerHTML=`<div><span class="pf ${PF[p]?p:'yt'}">${PF[p]||'▶'}</span>${esc(w)}<small>${new Date(at||Date.now()).toTimeString().slice(0,5)}</small></div>${esc(t)}`;
  $('msgs').append(d);while($('msgs').children.length>5)$('msgs').firstChild.remove();
}
const R={'🔥':540,'💪':410,'🎉':320,'❤️':1200,'👏':860};
const reacts=()=>$('reacts').innerHTML=Object.entries(R).map(([e,n])=>`<span>${e} ${n>=1000?(n/1000).toFixed(1)+'K':n}</span>`).join('');
function demoRun(){
  const S=[['yt','سارة محمود','متى سيتم الإعلان عن الوظائف الجديدة؟'],['fb','خالد يوسف','شركتنا تبحث عن مطوّر Flutter، كيف أتواصل؟'],['in','محمد الكيلاني','أتمنى التوفيق لكل الأعضاء، مستوى مميز حقاً']];
  S.forEach(s=>msg(...s));let i=0;
  setInterval(()=>msg(...S[i++%S.length]),5000);
  setInterval(()=>{const e=Object.keys(R)[Math.random()*5|0];R[e]++;reacts();const s=document.createElement('span');s.className='fl';s.textContent=e;s.style.left=(3+Math.random()*8)+'%';$('stage').append(s);setTimeout(()=>s.remove(),3000)},900);
  const donate=()=>showAlert('أحمد سمير',100,'بالتوفيق لجميع الأعضاء');
  donate();setInterval(donate,20000);
}
let alertT;
function showAlert(name,amt,text){$('alert').innerHTML=`<span class="ic" style="width:54px;height:54px;font-size:26px">🎁</span><div><b style="color:var(--yellow)">تبرع جديد!</b><div style="font-size:26px;font-weight:800">${esc(name)}</div>${text?'«'+esc(text)+'»':''}</div><div class="amt">$${esc(amt)}</div>`;$('alert').classList.remove('hide');clearTimeout(alertT);alertT=setTimeout(()=>$('alert').classList.add('hide'),8000);
}
/* المظهر (فاتح/داكن) واللغة (عربي/إنجليزي) */
const EN={
'برنامج التوظيف عن بُعد':'Remote Hiring Program','موهبة من غزة جاهزة للعمل الآن':'Gaza talents ready to work now',
'دخل الأعضاء ·':'earned ·','عقود':'contracts','من هدف':'of goal','يوماً على نهاية البرنامج':'days left in program','منذ بدء البث':'Live for',
'الأعضاء المحتاجين للتوظيف':'Members seeking jobs','من أصل':'of','عضواً':'members','تم توظيفهم':'Hired','نسبة التوظيف':'Hiring rate',
'تعرّف على موهبة':'Meet the talent','● متاح للعمل الآن':'● Available now','من غزة · [سنوات الخبرة] · [أبرز مشروع أو عميل]':'From Gaza · [Years of experience] · [Top project or client]',
'امسح للملف والتوظيف':'Scan to view & hire','التالي خلال 10 ث':'Next in 10s','● مباشر':'● LIVE','● نعود قريباً':'● Back soon','نعود قريباً':'Back soon','مساحة البث الحي':'Live stream area',
'تبرع جديد!':'New donation!','الدردشة المجمّعة':'Combined chat','🎁 ادعم البرنامج':'🎁 Support the program','امسح الرمز للتبرع':'Scan to donate','[رابط التبرع]':'[Donation link]',
'[شعار الشركة]':'[Company logo]','جدار الأعضاء':'Members wall','تقنية وتطوير':'Tech & Development','تصميم':'Design','تسويق ومحتوى':'Marketing & Content',
'تطوير ويب':'Web development','تطبيقات جوال':'Mobile apps','من غزة':'From Gaza','تصميم جرافيك':'Graphic design','تصميم UI/UX':'UI/UX design','تسويق رقمي':'Digital marketing','تحسين محركات البحث':'SEO','إعلانات مدفوعة':'Paid ads','استشارات هندسية':'Engineering consulting','هندسة بيانات':'Data engineering','مونتاج فيديو':'Video editing','تصميم معماري':'Architectural design','سوشيال ميديا':'Social media','✓ تم التوظيف':'✓ Hired','💼 للشركات':'💼 For companies','وظّف موهبة من غزة':'Hire a talent from Gaza','امسح لملفات الأعضاء':'Scan for member profiles','[واتساب / إيميل التوظيف]':'[WhatsApp / hiring email]','بيانات تجريبية — لا تبثّها':'Demo data — do not broadcast'};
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
  const h=document.documentElement,en=DATA.lang==='en';
  h.classList.toggle('dark',DATA.theme==='dark');h.lang=en?'en':'ar';h.dir=en?'ltr':'rtl';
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
    $('msgs').innerHTML='';d.msgs.forEach(m=>msg(m.p,m.w,m.t,m.at));
    const id=d.alert?d.alert.id:0;
    if(lastAlert!==null&&id&&id!==lastAlert)showAlert(d.alert.name,d.alert.amt,d.alert.text);
    lastAlert=id;
  }catch(e){console.error(e)}
}
(async()=>{
  numbers();await sync();
  if(!served){reacts();if(DATA.demo)demoRun();talent()}
  clock();wall();stage();setInterval(sync,2000);
})();
setInterval(clock,1000);setInterval(talent,10000);setInterval(nextWall,12000);setInterval(stage,5000);
