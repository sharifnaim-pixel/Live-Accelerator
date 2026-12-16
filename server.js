// خادم محلي: node server.js  ثم افتح http://localhost:5177/admin
const http=require('http'),fs=require('fs'),path=require('path');
const DIR=__dirname,DB=path.join(DIR,'data.json'),PORT=5177;
const PAGES={'/':'viewer.html','/viewer':'viewer.html','/admin':'admin.html','/viewer.js':'viewer.js'};
const TYPES={'.html':'text/html','.js':'text/javascript','.mp4':'video/mp4','.webm':'video/webm','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const send=(res,code,body,type='application/json')=>{res.writeHead(code,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(body)};
http.createServer((req,res)=>{
  // نقبل الطلبات الموجهة لهذا الجهاز فقط
  if(!/^(localhost|127\.0\.0\.1):5177$/.test(req.headers.host||''))return send(res,403,'{}');
  let url;try{url=decodeURIComponent(req.url.split('?')[0])}catch{return send(res,400,'{}')}
  if(url==='/data'&&req.method==='GET')return send(res,200,fs.existsSync(DB)?fs.readFileSync(DB):'{}');
  if(url==='/data'&&req.method==='POST'){
    if(req.headers['content-type']!=='application/json')return send(res,415,'{}');
    let b='';req.on('data',c=>{b+=c;if(b.length>1e6)req.destroy()});
    req.on('end',()=>{try{JSON.parse(b);fs.writeFileSync(DB,b);send(res,200,'{"ok":true}')}catch{send(res,400,'{}')}});
    return;
  }
  const file=PAGES[url]?path.join(DIR,PAGES[url]):url.startsWith('/media/')?path.join(DIR,'media',path.basename(url)):url.startsWith('/assets/')?path.join(DIR,'assets',path.basename(url)):null;
  if(!file||!fs.existsSync(file)||!fs.statSync(file).isFile())return send(res,404,'not found','text/plain');
  res.writeHead(200,{'Content-Type':TYPES[path.extname(file).toLowerCase()]||'application/octet-stream'});
  fs.createReadStream(file).pipe(res);
}).listen(PORT,'127.0.0.1',()=>console.log('اللوحة: http://localhost:5177/admin\nالشاشة: http://localhost:5177/viewer'));
