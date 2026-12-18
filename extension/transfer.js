'use strict';
const fs=require('node:fs/promises'),path=require('node:path');
const {randomBytes}=require('node:crypto');
const {load,write,collect,parts,token,leaf,ok,checked}=require('./theme-pack');
const {allTokens}=require('./folder-art');
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const clone=x=>x===undefined?undefined:JSON.parse(JSON.stringify(x));
const group=['palette','folders','stickers'];
const filters={'Sky Theme':['skytheme']};
function overview({meta:m,data,bytes}){
  const s=m.stickers,f=m.folders,files=s?.list||[];
  const show=k=>{
    if(!k)return null;
    const b=data.get(k);
    const type=k.endsWith('.jpg')?'jpeg':k.split('.').pop();
    return {name:files.find(v=>v.key===k)?.name||'',src:'data:image/'+type+';base64,'+b.toString('base64')};
  };
  const rows=f?.active==='custom'&&!f.paused?f.rows:[],base=rows.find(r=>!r.name);
  const preview=['src','assets','docs'].map((name,i)=>{
    const r=rows.filter(t=>t.name)[i]||base||f?.back?.names.find(t=>t.name===name)||f?.back;
    return {name:r?.name||name,src:r?show(i===0?r.open:r.closed)?.src:null};
  });
  return {title:m.title,source:m.source,bytes,palette:m.palette,
    folders:f?{active:f.active,base:f.base,rows:f.rows.map(r=>r.name),preview}:null,
    stickers:s?{size:s.size,centerSize:s.centerSize,opacity:s.opacity,dim:s.dim,shown:s.shown,
      names:files.map(v=>v.name),motion:files.filter(v=>checked(data.get(v.key)).motion).length,
      placement:s.placement,left:show(s.left),leftShown:s.leftShown,leftSize:s.leftSize,leftOpacity:s.leftOpacity,leftDim:s.leftDim,corner:show(s.corner),center:show(s.center)}:null};
}
async function put(dir,name,b,created,tokenName=false){
  const key=token(b),file=path.join(dir,name);
  // All leaf names are locally generated. Never overwrite a user's file.
  const st=await fs.lstat(dir);ok(st.isDirectory()&&!st.isSymbolicLink(),'請使用一般本機圖片資料夾。');
  let handle;
  try{handle=await fs.open(file,'wx',0o600);}
  catch(e){
    if(e.code!=='EEXIST')throw e;
    const info=await fs.lstat(file);
    const same=info.isFile()&&!info.isSymbolicLink()&&info.size===b.length&&token(await fs.readFile(file))===key;
    ok(same||!tokenName,'本機圖示快取與預期內容不同。');return same;
  }
  try{await handle.writeFile(b);}catch(e){await handle.close();await fs.unlink(file).catch(()=>{});throw e;}
  await handle.close();created.push([file,key]);return true;
}
async function addStickers(lib,s,data,created){
  await lib.scan();
  const available=new Map(),byRev=new Map();
  for(const i of lib.items.values())if(!byRev.has(i.rev))byRev.set(i.rev,i);
  for(const {key,name} of s.list){
    const b=data.get(key),match=byRev.get(key.slice(0,20));
    if(match&&token(await fs.readFile(match.path))===key){available.set(key,match.id);continue;}
    const suffix=path.extname(key);
    let saved=false;
    for(let i=1;i<=999;i++){
      const filename=leaf(name)+(i===1?'':' ('+i+')')+suffix;
      if(await put(lib.dir,filename,b,created)){available.set(key,'user/'+filename);saved=true;break;}
    }
    ok(saved,'同名貼圖過多，請先整理圖庫。');
  }
  await lib.scan();
  for(const [k,id] of available)ok(lib.items.get(id)?.rev===k.slice(0,20),'無法載入新增的貼圖。');
  return available;
}
function createTransfer(env){
  const {api,ctx,lib,art,theme,iconTheme,set,palette,source,ns,choices}=env;
  let pending,undo;
  const config=(s,k)=>api.workspace.getConfiguration(s).inspect(k)?.globalValue;
  const setConf=(s,k,v)=>api.workspace.getConfiguration(s).update(k,v,api.ConfigurationTarget.Global);
  const state=k=>ctx.globalState.get(k);
  // Keep a single in-memory snapshot. Nothing outside the selected sections is restored.
  function snapshot(p){
    const values=[],keys=[];
    const keep=(section,...names)=>{for(const k of names)values.push([section,k,clone(config(section,k))]);};
    if(p.includes('palette')){
      keep('workbench','colorTheme','colorCustomizations');keep('editor','tokenColorCustomizations','semanticTokenColorCustomizations');
      keys.push('previous.colorTheme','palette.1.light','palette.1.dark');
    }
    if(p.includes('folders')){keep('workbench','iconTheme');keys.push('previous.iconTheme');}
    if(p.includes('stickers')){
      keep(ns,'showCorner','cornerSize','emptyEditorSize','cornerOpacity','dimOnHover','cornerSticker','emptyEditorSticker');
      keep(ns,'leftSticker','leftSize','leftOpacity','showLeft','leftDimOnHover');
      if(source==='fan')keep(ns,'cornerFile','emptyEditorFile','leftFile');
    }
    return {p,values,keys:keys.map(k=>[k,clone(state(k))]),art:p.includes('folders')?art.state():null};
  }
  async function restore(snap){
    const failures=[];
    const step=async fn=>{try{await fn();}catch(e){failures.push(e);}};
    if(snap.art&&!eq(art.state(),snap.art))await step(()=>art.replace(snap.art));
    for(const [s,k,v] of snap.values)if(!eq(config(s,k),v))await step(()=>setConf(s,k,v));
    for(const [k,v] of snap.keys)if(!eq(state(k),v))await step(()=>ctx.globalState.update(k,v));
    if(snap.art&&choices().icons==='custom')await step(()=>art.signal());
    ok(!failures.length,'有設定無法復原，請檢查設定檔與目錄的寫入權限。');
  }
  async function applyFolders(f,data,created){
    const mode=f.active,foreign=f.back&&!eq((await art.stock(f.base)).back,f.back);
    const pack={base:f.base,rows:f.rows};
    if(foreign){
      pack.back=f.back;
      if(f.paused||['all','folders'].includes(mode))pack.paused=true;
    }
    await fs.mkdir(art.directory,{recursive:true});
    for(const k of allTokens(pack))await put(art.directory,k,data.get(k),created,true);
    await art.replace(pack);
    const next=mode==='other'?'restore':foreign?'custom':mode==='custom'&&(!f.rows.length||f.paused)?f.base:mode;
    await iconTheme(next);
  }
  async function applyPictures(s,list){
    async function choose(name,ref){
      if(!ref){if(name==='emptyEditor')await set('emptyEditorSticker','off');return;}
      const item=lib.items.get(list.get(ref));ok(item,'找不到要套用的圖片。');
      if(source==='fan'&&item.user){
        await set(name+'File',item.file);await set(name+'Sticker','custom');
      }else await set(name+'Sticker',item.id);
    }
    await choose('corner',s.corner);await choose('emptyEditor',s.center);
    if(s.left){
      await choose('left',s.left);
      for(const [k,v] of [['leftSize',s.leftSize],['leftOpacity',s.leftOpacity],['leftDimOnHover',s.leftDim],['showLeft',s.leftShown]])await set(k,v);
    }
    for(const [k,v] of [['cornerSize',s.size],['cornerOpacity',s.opacity],['emptyEditorSize',s.centerSize],['dimOnHover',s.dim],['showCorner',s.shown]])await set(k,v);
  }
  async function commit(selection,nonce){
    ok(pending&&pending.nonce===nonce,'預覽已過期，請重新選擇檔案。');
    const {meta:m,data}=pending,sel=parts(selection);
    ok(sel.every(k=>m[k]),'請選擇主題檔內的項目。');
    const before=snapshot(sel),created=[];
    try{
      if(sel.includes('stickers'))await applyPictures(m.stickers,await addStickers(lib,m.stickers,data,created));
      if(sel.includes('folders'))await applyFolders(m.folders,data,created);
      if(sel.includes('palette')){
        await palette.save('light',m.palette.light,false,true);
        await palette.save('dark',m.palette.dark,false,true);
        const fallback=api.window.activeColorTheme.kind===api.ColorThemeKind.Dark?'dark':'light';
        await theme(m.palette.mode==='other'?fallback:m.palette.mode);
      }
      undo={before,after:snapshot(sel)};pending=undefined;
      return {note:'已套用「'+m.title+'」。切回編輯器即可查看。',applied:sel};
    }catch(e){
      await restore(before);
      for(const [file,key] of created.reverse()){
        try{
          const st=await fs.lstat(file);
          if(st.isFile()&&!st.isSymbolicLink()&&st.size<=8388608&&token(await fs.readFile(file))===key)await fs.unlink(file);
        }catch{}
      }
      await lib.scan();throw e;
    }
  }
  async function run(m){
    if(m.op==='close'){pending=undefined;return {dismiss:true};}
    if(m.op==='save'){
      await lib.scan();
      const bundle=await collect(env,m);
      const file=await api.window.showSaveDialog({title:'匯出整套主題',saveLabel:'儲存主題檔',filters,defaultUri:api.Uri.file(path.join(require('node:os').homedir(),'Documents',leaf(bundle.meta.title)+'.skytheme'))});
      if(!file)return {note:'已取消匯出。'};
      ok(file.scheme==='file','請選擇本機位置。');
      await write(file.fsPath,bundle.buffers);
      const size=bundle.bytes<1048576?Math.ceil(bundle.bytes/1024)+' KiB':(bundle.bytes/1048576).toFixed(2)+' MiB';
      return {note:'已匯出 '+path.basename(file.fsPath)+' · '+size,saved:true};
    }
    if(m.op==='read'){
      const files=await api.window.showOpenDialog({title:'匯入整套主題',openLabel:'預覽主題檔',filters,canSelectFiles:true,canSelectMany:false,canSelectFolders:false});
      if(!files?.length)return {note:'已取消選擇。'};
      ok(files[0].scheme==='file','請選擇本機檔案。');
      pending=undefined;
      const bundle=await load(files[0].fsPath);
      const nonce=randomBytes(12).toString('hex');
      pending={...bundle,nonce};
      return {incoming:overview(bundle),nonce,note:'預覽中，尚未更改設定。'};
    }
    if(m.op==='apply')return commit(m.parts,m.nonce);
    if(m.op==='undo'){
      ok(undo,'沒有可復原的匯入。');
      const {before,after}=undo;
      ok(eq(snapshot(before.p),after),'匯入後設定有變動，為保留新調整，請改用先前匯出的主題檔。');
      try{await restore(before);}catch(err){await restore(after);throw err;}
      undo=undefined;pending=undefined;
      return {note:'已復原匯入前的外觀。新貼圖保留在圖庫裡。',applied:before.p};
    }
    throw Error('無法辨識這項操作。');
  }
  return {run,canUndo:()=>!!undo,dispose:()=>{pending=undefined;}};
}
module.exports={createTransfer};
