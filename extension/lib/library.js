'use strict';
const fs=require('node:fs/promises'), path=require('node:path');
const {constants}=require('node:fs');
const {createHash}=require('node:crypto');
const exts=['png','apng','jpg','jpeg','gif'];
const MAX=8*1024*1024;
function bounds(w,h,count=1){
  if(!w||!h||w>4096||h>4096||count<1||count>240||(count>1&&(w>1024||h>1024||w*h*count>48000000)))
    throw Error('尺寸或幀數超出上限');
  return {w,h,count,motion:count>1};
}
function inspect(b,name){
  const ext=path.extname(name).toLowerCase().slice(1);
  if(!exts.includes(ext)||b.length<10||b.length>MAX)throw Error('檔案格式或大小不符');
  if((ext==='png'||ext==='apng')&&b.subarray(0,8).toString('hex')==='89504e470d0a1a0a'){
    let w=0,h=0,n=1,k=0,data=false;
    for(let i=8;i<=b.length-12;){
      const size=b.readUInt32BE(i),kind=b.toString('ascii',i+4,i+8),p=i+8;
      if(size>b.length-i-12)break;
      if(kind==='IHDR'&&i===8&&size===13){w=b.readUInt32BE(p);h=b.readUInt32BE(p+4);}
      if(kind==='acTL'&&size===8){
        n=b.readUInt32BE(p);
        if(n>1&&(b[24]!==8||b[25]!==6))throw Error('動態 PNG 需為 8 位元 RGBA');
      }
      if(kind==='fcTL')k++;
      if(kind==='IDAT')data=true;
      if(kind==='IEND'&&data&&(n===1||k===n))return bounds(w,h,n);
      i+=size+12;
    }
  }
  if(ext==='gif'&&/^GIF8[79]a$/.test(b.toString('ascii',0,6))){
    const w=b.readUInt16LE(6),h=b.readUInt16LE(8);
    let i=13+((b[10]&128)?3*(2<<(b[10]&7)):0),n=0;
    function blocks(){while(i<b.length){const bytes=b[i++];if(bytes===0)return;i+=bytes;}}
    while(i<b.length){
      const t=b[i++];
      if(t===59&&n)return bounds(w,h,n);
      if(t===33){i++;blocks();}
      else if(t===44&&i+9<b.length){
        const x=b.readUInt16LE(i),y=b.readUInt16LE(i+2),a=b.readUInt16LE(i+4),d=b.readUInt16LE(i+6);
        if(!a||!d||x+a>w||y+d>h)break;
        const p=b[i+8];i+=10+((p&128)?3*(2<<(p&7)):0);
        blocks();n++;bounds(w,h,n);
      }else break;
    }
  }
  if((ext==='jpg'||ext==='jpeg')&&b[0]===255&&b[1]===216){
    for(let i=2;i+8<b.length;){
      if(b[i++]!==255)break;
      while(b[i]===255)i++;
      const m=b[i++];if(m===218||m===217||i+7>=b.length)break;
      const len=b.readUInt16BE(i);if(len<2||len>b.length-i)break;
      if([192,193,194].includes(m))return bounds(b.readUInt16BE(i+5),b.readUInt16BE(i+3));
      i+=len;
    }
  }
  throw Error('格式與副檔名不符或內容損毀');
}
function createLibrary(root,store){
  const dir=path.join(store,'stickers'), media=path.join(root,'media');
  const examples=require('./samples.json');
  const collator=new Intl.Collator('zh-Hant',{numeric:true});
  let items=new Map(),bad=[];
  const cache=new Map();
  const init=()=>fs.mkdir(dir,{recursive:true});
  const filename=s=>typeof s==='string'&&s&&s===path.basename(s)&&!/[\\/:*?"<>|\x00-\x1f]/.test(s)&&exts.includes(path.extname(s).slice(1).toLowerCase());
  async function read(f, sample){
    const st=await fs.lstat(f);
    if(!st.isFile()||st.isSymbolicLink())throw Error('只接受一般檔案');
    if(st.size>MAX)throw Error('超過 8 MiB');
    const stamp=[st.mtimeMs,st.ctimeMs,st.size].join('-'),old=cache.get(f);
    if(old?.stamp===stamp)return old;
    // Only packaged files use the build-verified index. Imports are always inspected.
    if(!old && sample && sample.bytes===st.size){
      const meta={stamp,...sample};
      cache.set(f,meta);
      return meta;
    }
    const bytes=await fs.readFile(f);
    const meta={stamp,...inspect(bytes,path.basename(f)),rev:createHash('sha256').update(bytes).digest('hex').slice(0,20)};
    cache.set(f,meta);
    return meta;
  }
  async function scan(selected){
    await init();
    const entries=new Map(),skips=[];
    async function load(file,user){
      const f=path.join(user?dir:media,file);
      try{
        const {rev,w,h,motion,count}=await read(f,user?null:examples[file]);
        const id=(user?'user/':'sample/')+file;
        const key=(user?'1.':'0.')+Buffer.from(file).toString('base64url')+'.'+rev;
        return {id,file,path:f,name:user?path.parse(file).name:examples[file].name,user,w,h,motion,count,key,rev};
      }catch(e){return {error:file+'（'+(e.code?'無法讀取':e.message)+'）'};}
    }
    // The overlay needs at most three user files. A full scan is reserved for
    // the gallery, manual refresh, and theme operations.
    let files;
    if(selected){
      files=[...new Set(selected.filter(id=>typeof id==='string'&&id.startsWith('user/'))
        .map(id=>id.slice(5)).filter(filename))];
    }else{
      const contents=await fs.readdir(dir,{withFileTypes:true});
      files=contents.filter(d=>d.isFile()&&filename(d.name)).map(d=>d.name);
    }
    const samples=Object.keys(examples);
    const names=samples.concat(files.sort(collator.compare));
    // Keep ordering stable and bound concurrent reads to four 8 MiB files.
    for(let i=0;i<names.length;i+=4){
      const batch=await Promise.all(names.slice(i,i+4).map((file,j)=>load(file,i+j>=samples.length)));
      for(const item of batch){
        if(item.error)skips.push(item.error);
        else entries.set(item.id,item);
      }
    }
    items=entries;bad=skips;
    if(!selected){
      const used=new Set(Array.from(items.values(),i=>i.path));
      for(const f of cache.keys())if(!used.has(f))cache.delete(f);
    }
    return items;
  }
  async function copy(sources){
    await init();
    const added=[],skips=[];
    for(const src of sources){
      let name=path.basename(src);
      try{
        if(!filename(name))throw Error('不支援的檔名');
        await read(src);
        if(path.dirname(src).toLowerCase()===dir.toLowerCase()){added.push('user/'+name);continue;}
        const {name:stem,ext}=path.parse(name);
        for(let n=1;;n++){
          const dest=path.join(dir,name);
          try{await fs.copyFile(src,dest,constants.COPYFILE_EXCL);break;}
          catch(e){if(e.code!=='EEXIST'||n>=999)throw e;name=stem+' ('+(n+1)+')'+ext;}
        }
        added.push('user/'+name);
      }catch(e){skips.push(name+'（'+(e.code?'無法複製':e.message)+'）');}
    }
    return {added,skips};
  }
  return {dir,init,scan,copy,get items(){return items;},get bad(){return bad;}};
}
module.exports={createLibrary,inspect,exts};
