'use strict';
// Binary layout: signature, u32LE JSON length, UTF-8 metadata, contiguous images,
// SHA-256 over all preceding bytes. The format has no paths, scripts or URLs.
const fs=require('node:fs/promises'),path=require('node:path');
const {createHash,randomBytes}=require('node:crypto');
const {inspect}=require('./library');
const {safe,allTokens}=require('./folder-art');
const {clean}=require('./palette');
const SIG=Buffer.from('SKYTHEME'),MAX=128*1024*1024,MAX_META=1024*1024,MAX_IMG=8*1024*1024;
const digest=b=>createHash('sha256').update(b).digest('hex');
const ext=b=>b[0]===255?'jpg':b[0]===71?'gif':'png';
const token=b=>digest(b)+'.'+ext(b);
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x);
const titleOK=x=>typeof x==='string'&&x.length>0&&x.length<=56&&x.trim()===x&&!/[\x00-\x1f\x7f\\/:*?"<>|\u202A-\u202E\u2066-\u2069]/.test(x);
const ok=(v,msg='無法辨識這份主題檔，請重新匯出。')=>{if(!v)throw Error(msg);};
const bool=x=>typeof x==='boolean',size=(x,min,max)=>Number.isInteger(x)&&x>=min&&x<=max;
const label=name=>(typeof name==='string'?name:'').normalize('NFC').replace(/[\x00-\x1f\x7f\\/:*?"<>|\u202A-\u202E\u2066-\u2069]/g,'_').trim().slice(0,90).replace(/^[. ]+|[. ]+$/g,'')||'貼圖';
function leaf(name){
  const n=label(name);
  return /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*|$)/i.test(n)?'_'+n:n;
}
const checked=b=>{ok(Buffer.isBuffer(b)&&b.length>0&&b.length<=MAX_IMG,'單張圖片不可超過 8 MiB。');return inspect(b,'image.'+ext(b));};
async function regular(file,max){
  const st=await fs.lstat(file);
  ok(st.isFile()&&!st.isSymbolicLink()&&st.size>0&&st.size<=max,max===MAX?'請選擇 128 MiB 內的本機 .skytheme 檔。':'圖片遺失或超過 8 MiB，請重新選擇。');
  const data=await fs.readFile(file);ok(data.length===st.size,'讀取時檔案有變動，請再試一次。');return data;
}
function parts(p){
  ok(obj(p));const sections=['palette','folders','stickers'].filter(k=>p[k]===true);
  ok(sections.length,'請至少勾選一個項目。');return sections;
}
function validate(m,data){
  ok(obj(m)&&m.version===1,'此主題格式不支援，請確認版本。');
  ok(titleOK(m.title)&&['sky','fan'].includes(m.source));
  const needed=new Set(),v={title:m.title,source:m.source,version:1};
  if(m.palette!==undefined){
    const p=m.palette;ok(obj(p)&&['light','dark','other'].includes(p.mode));
    v.palette={mode:p.mode,light:clean(p.light),dark:clean(p.dark)};
  }
  if(m.folders!==undefined){
    const f=m.folders;
    ok(obj(f)&&['other','folders','all','custom'].includes(f.active)&&typeof f.base==='string');
    const value=safe(f);
    ok(f.active!=='custom'||value.rows.length||value.back);
    for(const t of allTokens(value)){
      const b=data.get(t);
      ok(b&&/\.(png|jpg)$/.test(t)&&!checked(b).motion,'缺少靜態資料夾圖示，請重新匯出。');
      needed.add(t);
    }
    v.folders={...value,active:f.active};
  }
  if(m.stickers!==undefined){
    const s=m.stickers;
    ok(obj(s)&&size(s.size,72,320)&&size(s.centerSize,100,256)&&size(s.opacity,10,100)&&bool(s.shown)&&bool(s.dim));
    ok(Array.isArray(s.list)&&s.list.length<=512,'每份主題最多 512 張貼圖。');
    const used=new Set(),list=s.list.map(a=>{
      ok(obj(a)&&typeof a.name==='string'&&a.name.length<=100&&data.has(a.key)&&!used.has(a.key),'主題內的貼圖清單有誤。');
      used.add(a.key);needed.add(a.key);
      return {name:leaf(a.name),key:a.key};
    });
    ok((s.corner===null||used.has(s.corner))&&(s.center===null||used.has(s.center))&&(!s.shown||s.corner!==null),'主題缺少已選取的貼圖。');
    v.stickers={corner:s.corner,center:s.center,shown:s.shown,dim:s.dim,size:s.size,centerSize:s.centerSize,opacity:s.opacity,list};
    if(s.left!==undefined){
      ok(used.has(s.left)&&bool(s.leftShown)&&bool(s.leftDim)&&size(s.leftSize,72,320)&&size(s.leftOpacity,10,100),'缺少檔案區貼圖或設定格式錯誤。');
      ok(s.placement===undefined||s.placement==='editor'||s.placement==='explorer','左側貼圖位置有誤。');
      Object.assign(v.stickers,{placement:'explorer',left:s.left,leftShown:s.leftShown,leftSize:s.leftSize,leftOpacity:s.leftOpacity,leftDim:s.leftDim});
    }
  }
  ok(v.palette||v.folders||v.stickers);ok(needed.size===data.size,'主題含未使用的檔案。');
  return v;
}
function encode(meta,data){
  const m=validate(meta,data);
  m.images=Array.from(data,([key,b])=>({key,length:b.length}));
  const json=Buffer.from(JSON.stringify(m));ok(json.length<=MAX_META);
  const len=Buffer.alloc(4);len.writeUInt32LE(json.length);
  const buffers=[SIG,len,json,...data.values()];
  const sha=createHash('sha256');for(const b of buffers)sha.update(b);
  buffers.push(sha.digest());
  ok(buffers.reduce((n,b)=>n+b.length,0)<=MAX,'主題超過 128 MiB，請縮小貼圖範圍。');
  return buffers;
}
function decode(buf){
  ok(buf.length>=46&&buf.length<=MAX&&buf.subarray(0,8).equals(SIG),'請選擇 .skytheme 主題檔。安裝用的 ZIP 或 VSIX 請先另行安裝。');
  const length=buf.readUInt32LE(8),end=buf.length-32;
  ok(length<=MAX_META&&length+12<=end&&digest(buf.subarray(0,end))===buf.subarray(end).toString('hex'),'主題檔損毀或不完整，請重新取得。');
  let m;try{m=JSON.parse(buf.toString('utf8',12,12+length));}catch{throw Error('無法讀取主題資料。');}
  ok(obj(m)&&Array.isArray(m.images)&&m.images.length<=768);
  const data=new Map();let pos=12+length;
  for(const row of m.images){
    ok(obj(row)&&size(row.length,1,MAX_IMG)&&pos+row.length<=end);
    const b=buf.subarray(pos,pos+row.length);pos+=row.length;
    ok(row.key===token(b)&&!data.has(row.key),'主題內的圖片不完整。');
    checked(b);data.set(row.key,b);
  }
  ok(pos===end);
  return {meta:validate(m,data),data,bytes:buf.length};
}
async function collect({lib,art,choices,palette,source},options){
  const selected=parts(options.parts),title=options.title?.trim();
  ok(titleOK(title),'請填入 1 到 56 字的主題名稱，避開檔名特殊符號。');
  const m={version:1,title,source},data=new Map(),c=choices();
  let total=0;
  function add(bytes,key){
    const t=token(bytes);ok(!key||key===t,'圖示內容有變動，請重新設定該規則。');
    if(!data.has(t)){
      checked(bytes);total+=bytes.length;
      ok(total<MAX&&data.size<768,'這份主題太大，請縮小貼圖範圍。');
      data.set(t,bytes);
    }
    return t;
  }
  if(selected.includes('palette')){
    const {light,dark}=palette.summary();m.palette={light,dark,mode:c.theme};
  }
  if(selected.includes('folders')){
    const f=art.state(),active=c.icons;
    const base=['all','folders'].includes(active)?active:f.base;
    let back=f.back;
    if(active==='all'||active==='folders'||(!back&&active==='custom')){
      const stock=await art.stock(base);
      back=stock.back;
      for(const [key,b] of stock.data)add(b,key);
    }
    const current={base,rows:f.rows,...(back?{back}:{}),active};
    if(f.paused&&active==='custom')current.paused=true;
    for(const key of allTokens(current))if(!data.has(key))add(await regular(path.join(art.directory,key),MAX_IMG),key);
    m.folders=current;
  }
  if(selected.includes('stickers')){
    ok(['active','mine','all'].includes(options.scope));
    const list=[],keys=new Map(),seen=new Set();
    const items=new Set([c.corner,c.center]);
    if(c.left&&c.left!=='off')items.add(c.left);
    for(const item of lib.items.values()){
      if(options.scope==='all'||(options.scope==='mine'&&item.user))items.add(item.id);
    }
    for(const id of items){
      if(id==='off')continue;
      const item=lib.items.get(id);ok(item,'有貼圖已移走，請重新選擇。');
      const b=await regular(item.path,MAX_IMG);
      ok(digest(b).startsWith(item.rev),'圖片已變更，請重新整理圖庫。');
      const key=add(b);keys.set(id,key);
      if(!seen.has(key)){list.push({key,name:leaf(item.name)});seen.add(key);}
      ok(list.length<=512,'每份主題最多 512 張貼圖，請縮小範圍。');
    }
    m.stickers={corner:keys.get(c.corner)||null,center:keys.get(c.center)||null,shown:c.shown&&c.corner!=='off',
      dim:c.dim,size:c.size,centerSize:c.centerSize,opacity:c.opacity,list};
    if(keys.has(c.left))Object.assign(m.stickers,{placement:'explorer',left:keys.get(c.left),leftShown:c.leftShown,leftSize:c.leftSize,leftOpacity:c.leftOpacity,leftDim:c.leftDim});
  }
  const buffers=encode(m,data);
  return {buffers,meta:m,bytes:buffers.reduce((n,b)=>n+b.length,0)};
}
async function write(file,buffers){
  ok(path.extname(file).toLowerCase()==='.skytheme','請使用 .skytheme 副檔名。');
  const tmp=path.join(path.dirname(file),'.sky-'+randomBytes(10).toString('hex')+'.tmp');
  const handle=await fs.open(tmp,'wx',0o600);
  try{
    try{for(const b of buffers)await handle.writeFile(b);await handle.sync();}finally{await handle.close();}
    await fs.rename(tmp,file);
  }catch(e){await fs.unlink(tmp).catch(()=>{});throw e;}
}
async function load(file){
  ok(path.extname(file).toLowerCase()==='.skytheme','請選擇 .skytheme 主題檔。');
  return decode(await regular(file,MAX));
}
module.exports={load,write,collect,parts,token,leaf,ok,checked,encode,decode};
