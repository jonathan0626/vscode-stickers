function openStudio({$,send,icon,startModel,entries,settings,show}){
  let source=startModel.palette,folderData=startModel.folders,page,mode=settings().theme==='light'?'light':'dark';
  const drafts={dark:{...source.dark},light:{...source.light}};
  const slots={interface:['editor','sidebar','title','activity','status','terminal','text','accent','selection'],syntax:['comment','keyword','string','func','number','type']};
  const labels={editor:'編輯區',sidebar:'側欄',title:'標題列',activity:'活動列',status:'狀態列',text:'文字',accent:'強調色',terminal:'終端機',selection:'選取範圍',comment:'註解',keyword:'關鍵字',string:'字串',func:'函式',number:'數字',type:'型別'};
  const palettes={
    dark:[
      ['夜空',source.defaults.dark],
      ['薰衣草',{editor:'#221F38',sidebar:'#2D2949',title:'#363058',activity:'#42356A',status:'#59418A',text:'#F3EBFF',accent:'#CEABFF',terminal:'#1D1B31',selection:'#C790FF',comment:'#B0A4CA',keyword:'#FFADE1',string:'#96E2CA',func:'#AFCEFF',number:'#FFCF89',type:'#D2AAFF'}],
      ['深海',{editor:'#09252D',sidebar:'#10333F',title:'#143E4C',activity:'#194859',status:'#15605E',text:'#E3F9F7',accent:'#5AE1D5',terminal:'#081F26',selection:'#4CE3D4',comment:'#8BB8C3',keyword:'#FFB3AD',string:'#A0EAB7',func:'#83D8FD',number:'#FFCF7B',type:'#D7C3FF'}],
      ['黑糖',{editor:'#291F23',sidebar:'#35282C',title:'#433238',activity:'#4E3839',status:'#6A4140',text:'#FFF1E4',accent:'#FFBA86',terminal:'#211A1D',selection:'#F5A06F',comment:'#C5A9A2',keyword:'#FF9CB5',string:'#BCDDA0',func:'#FFD3A5',number:'#F7BB89',type:'#C4B2FD'}]
    ],
    light:[
      ['晴空',source.defaults.light],
      ['櫻花',{editor:'#FFFBFD',sidebar:'#FCEEF5',title:'#FADCEB',activity:'#F5CADD',status:'#F4C3D5',text:'#502D46',accent:'#AF356F',terminal:'#FFF5F9',selection:'#E67BAB',comment:'#8C5970',keyword:'#A02867',string:'#106958',func:'#5A479B',number:'#985113',type:'#914884'}],
      ['薄荷',{editor:'#F9FFFC',sidebar:'#E3F8F0',title:'#D0F2E6',activity:'#B5E6D8',status:'#BCE6D8',text:'#143F3B',accent:'#07746B',terminal:'#F2FBF7',selection:'#4FBFA4',comment:'#4B7167',keyword:'#984465',string:'#086553',func:'#1A5E92',number:'#905217',type:'#5C4D94'}],
      ['奶茶',{editor:'#FFFCF4',sidebar:'#F8F0DF',title:'#F5E6C7',activity:'#E7D1AB',status:'#EAD7B8',text:'#493B31',accent:'#985124',terminal:'#FFFBF0',selection:'#DBA75D',comment:'#796752',keyword:'#993F4C',string:'#3B6835',func:'#125F87',number:'#8E4715',type:'#705385'}]
    ]
  };
  let part='editor',group='interface',hue=210,saturation=0,value=0,busy=false;
  const col=()=>drafts[mode];
  const rgb=x=>x.slice(1).match(/../g).map(v=>parseInt(v,16));
  const hex=(...a)=>'#'+a.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('').toUpperCase();
  const lum=x=>rgb(x).reduce((t,p,i)=>{const n=p/255;return t+(n<=.04045?n/12.92:((n+.055)/1.055)**2.4)*[.2126,.7152,.0722][i];},0);
  const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
  function toHSV(c){
    const [r,g,b]=rgb(c).map(x=>x/255);
    value=Math.max(r,g,b);const d=value-Math.min(r,g,b);
    saturation=value?d/value:0;
    if(d)hue=(((value===r?(g-b)/d:value===g?2+(b-r)/d:4+(r-g)/d)*60)%360+360)%360;
  }
  function fromHSV(h,s,v){
    const f=n=>{const k=(n+h/60)%6;return v*(1-s*Math.max(0,Math.min(k,4-k,1)))*255;};
    return hex(f(5),f(3),f(1));
  }
  const row=(node,key,value)=>{for(const b of node.children)b.setAttribute('aria-pressed',String(b.dataset[key]===value));};
  const info=(name,t,error=false)=>{const el=$(name);el.textContent=t;el.classList.toggle('caution',error);};
  const dirty=()=>Object.keys(col()).some(k=>col()[k]!==source[mode][k]);
  function presets(){
    $('presets').replaceChildren();
    for(const [name,v] of palettes[mode]){
      const b=document.createElement('button');b.className='scheme';b.dataset.scheme=name;
      const dots=document.createElement('span');
      for(const k of ['editor','sidebar','accent','keyword','string']){
        const i=document.createElement('i');i.style.backgroundColor=v[k];dots.append(i);
      }
      b.append(dots,name);
      b.onclick=()=>{drafts[mode]={...v};paint(true);};
      $('presets').append(b);
    }
  }
  function paint(sync=false){
    const v=col(),x=v[part];
    if(sync)toHSV(x);
    $('currentPart').textContent=labels[part];$('colorWell').value=x;
    $('hex').value=x;$('hex').setAttribute('aria-invalid','false');
    $('sv').style.setProperty('--hue',fromHSV(hue,1,1));
    $('cursorDot').style.left=(saturation*100)+'%';$('cursorDot').style.top=(100-100*value)+'%';
    $('hue').value=Math.round(hue);
    const box=$('editorMock');
    for(const k in v)box.style.setProperty('--c-'+k,v[k]);
    for(const k of ['title','sidebar','status','terminal','activity'])box.style.setProperty('--ink-'+k,ratio(v[k],v.text)>4.45?v.text:lum(v[k])>.18?'#101B27':'#F7FBFF');
    box.style.setProperty('--sel',v.selection+'54');
    const contrast=ratio(v.text,v.editor);
    info('contrast','文字對比 '+contrast.toFixed(1)+' : 1'+(contrast<4.5?'　偏低':''),contrast<4.5);
    $('colorBar').replaceChildren();
    for(const k of ['editor','sidebar','activity','status','accent','keyword','type','string','number','text']){
      const b=document.createElement('button');b.style.backgroundColor=v[k];b.title=labels[k]+' '+v[k];b.setAttribute('aria-label',b.title);
      b.onclick=()=>{part=k;group=slots.syntax.includes(k)?'syntax':'interface';fields();paint(true);};$('colorBar').append(b);
    }
    [...$('presets').children].forEach((b,i)=>b.setAttribute('aria-pressed',String(Object.keys(v).every(k=>palettes[mode][i][1][k]===v[k]))));
    for(const btn of $('colorFields').children){
      const k=btn.dataset.part;btn.querySelector('i').style.backgroundColor=v[k];btn.querySelector('small').textContent=v[k];btn.setAttribute('aria-pressed',String(k===part));
    }
    $('paletteApply').disabled=busy;
    $('paletteApply').textContent=busy?'儲存中…':'套用至'+(mode==='light'?'晴空':'夜空');
    $('paletteReset').disabled=busy;
    $('discard').disabled=busy||!dirty();
    info('paletteStatus',dirty()?'預覽中，尚未更改 VS Code。':source.edited[mode]?'已儲存自訂配色。':'可從上方色票開始，或點選色塊調整。');
  }
  function fields(){
    row($('colorGroup'),'group',group);$('colorFields').replaceChildren();
    for(const k of slots[group]){
      const b=document.createElement('button');b.dataset.part=k;
      const t=document.createElement('span');t.textContent=labels[k];t.append(document.createElement('small'));b.append(document.createElement('i'),t);
      b.onclick=()=>{part=k;paint(true);};$('colorFields').append(b);
    }
  }
  function paletteMode(m){mode=m;row($('modes'),'mode',mode);presets();fields();paint(true);}
  for(const b of $('modes').children)b.onclick=()=>{if(!busy)paletteMode(b.dataset.mode);};
  for(const b of $('colorGroup').children)b.onclick=()=>{group=b.dataset.group;part=slots[group][0];fields();paint(true);};
  function changeHex(input){
    const s=input.trim().replace(/^#/,'').toUpperCase();
    if(!/^[\dA-F]{6}$/.test(s)){$('hex').setAttribute('aria-invalid','true');$('paletteApply').disabled=true;info('paletteStatus','請輸入六位色碼，例如 #91D6FF。',true);return;}
    col()[part]='#'+s;paint(true);
  }
  $('hex').oninput=e=>changeHex(e.target.value);
  $('hex').onfocus=e=>e.target.select();
  $('hex').onkeydown=e=>{if(e.key==='Escape')paint(true);};
  $('colorWell').oninput=e=>changeHex(e.target.value);
  $('hue').oninput=e=>{hue=Number(e.target.value);col()[part]=fromHSV(hue,saturation,value);paint();};
  const clamp=n=>Math.max(0,Math.min(1,n));
  function sv(e){
    const r=$('sv').getBoundingClientRect();saturation=clamp((e.clientX-r.left)/r.width);value=1-clamp((e.clientY-r.top)/r.height);
    col()[part]=fromHSV(hue,saturation,value);paint();
  }
  $('sv').onpointerdown=e=>{if(e.button===0){$('sv').setPointerCapture(e.pointerId);sv(e);}};
  $('sv').onpointermove=e=>{if($('sv').hasPointerCapture(e.pointerId))sv(e);};
  $('sv').onkeydown=e=>{
    const dx={ArrowRight:1,ArrowLeft:-1}[e.key]||0,dy={ArrowUp:1,ArrowDown:-1}[e.key]||0;
    if(!dx&&!dy)return;
    e.preventDefault();const delta=e.shiftKey?.1:.01;
    saturation=clamp(saturation+dx*delta);value=clamp(value+dy*delta);col()[part]=fromHSV(hue,saturation,value);paint();
  };
  $('discard').onclick=()=>{drafts[mode]={...source[mode]};paint(true);};
  function savePalette(op){if(busy)return;busy=true;paint();send('palette',{op,mode,colors:{...col()}});}
  $('paletteReset').onclick=()=>savePalette('reset');
  $('paletteApply').onclick=()=>savePalette('apply');
  function artImage(id){return entries().find(x=>x.id===id)?.src;}
  const whale='sample/whale.png';
  for(const name of ['src','assets','docs','tests']){
    const id=whale;
    const r=document.createElement('div');const img=new Image();img.src=artImage(id);img.alt='';r.append(img,name);$('mockDirs').append(r);
  }
  $('previewPet').src=artImage(whale);
  let kind='all',slot='closed',family='stock',base=(folderData.rows.length||folderData.back)?folderData.base:settings().icons==='all'?'all':'folders';
  let picked={closed:whale,open:whale},active=null,pending=false;
  const folderName=()=>kind==='all'?'':$('ruleName').value.trim();
  const match=name=>folderData.rows.find(r=>r.name.toLowerCase()===name.toLowerCase());
  const asset=k=>picked[k]?artImage(picked[k]):active?.[k+'Src'];
  function refreshSlots(){
    row($('scopePick'),'scope',kind);row($('basePick'),'base',base);row($('sourcePick'),'source',family);
    row(document.querySelector('.slotBox'),'slot',slot);
    $('ruleLabel').hidden=kind==='all';
    $('scopeTip').textContent=kind==='all'?'套用至全部資料夾，指定名稱的規則優先。':'比對完整名稱，不分大小寫。適用於各專案中的同名資料夾。';
    $('slotTitle').textContent=$('same').checked?'選擇資料夾圖示':slot==='closed'?'選擇收合圖示':'選擇展開圖示';
    for(const k of ['closed','open']){
      const img=asset($('same').checked?'closed':k)||artImage(whale);
      $(k+'Art').src=img;$(k==='closed'?'smallClosed':'smallOpen').src=img;
    }
    for(const t of $('realSize').querySelectorAll('span'))t.textContent=folderName()||'project';
    const invalid=kind==='name'&&(!folderName()||/[\\/:*?"<>|\x00-\x1f]/.test(folderName())||['.','..'].includes(folderName()));
    $('saveRule').disabled=invalid||pending;
    $('saveRule').textContent=pending?'儲存中…':match(folderName())?'更新並套用圖示':'套用圖示';
    $('uploadIcon').disabled=pending;
    for(const b of $('folderChoices').children)b.setAttribute('aria-pressed',String(b.dataset.pic===picked[slot]));
  }
  function buildList(){
    $('folderChoices').replaceChildren();
    const q=$('searchIcon').value.toLowerCase().trim();
    const imgs=entries().filter(x=>!x.motion&&x.user===(family==='mine')&&(!x.user||/\.(png|jpe?g)$/i.test(x.id))&&x.name.toLowerCase().includes(q));

    for(const x of imgs){
      const b=document.createElement('button');b.dataset.pic=x.id;b.title=x.name;b.setAttribute('aria-label',x.name);
      const im=new Image();im.alt='';im.loading='lazy';im.src=x.src;
      const title=document.createElement('span');title.textContent=x.name;b.append(im,title);
      b.onclick=()=>{picked[slot]=x.id;refreshSlots();info('folderStatus','預覽中，按套用後才會更換圖示。');};
      $('folderChoices').append(b);
    }
    $('folderEmpty').hidden=!!imgs.length;refreshSlots();
  }
  function setScope(v,r){
    active=r||null;kind=v;slot='closed';family='stock';$('ruleName').value=r?.name||'';$('searchIcon').value='';
    picked=r?{closed:null,open:null}:{closed:whale,open:whale};
    $('same').checked=r?r.closed===r.open:true;info('folderStatus','');
    buildList();
  }
  function dispatch(op,extra={}){
    if(pending)return;
    pending=true;refreshSlots();send('folderArt',{op,...extra});
  }
  function savedList(){
    $('ruleCount').textContent=folderData.rows.length+' 條規則';
    $('disableArt').hidden=settings().icons!=='custom';
    document.querySelector('#icons [data-value="custom"]').hidden=!folderData.rows.length&&!folderData.back;
    $('ruleList').replaceChildren();
    for(const r of folderData.rows){
      const row=document.createElement('div');row.className='savedRule';
      const btn=document.createElement('button');btn.className='editRule';
      const c=new Image(),o=new Image();c.src=r.closedSrc;o.src=r.openSrc;c.alt='';o.alt='';
      const name=document.createElement('span');name.textContent=r.name||'所有資料夾';btn.append(c,o,name);
      btn.title='編輯 '+name.textContent;btn.onclick=()=>setScope(r.name?'name':'all',r);
      const del=document.createElement('button');del.className='plain';del.textContent='移除規則';del.setAttribute('aria-label','移除規則 '+name.textContent);
      del.onclick=()=>dispatch('remove',{name:r.name});
      row.append(btn,del);$('ruleList').append(row);
    }
    if(folderData.back){const tip=document.createElement('p');tip.className='tip';tip.textContent=folderData.paused?'正在使用匯入的底圖。套用規則後啟用自訂圖示。':'未指定的資料夾會沿用匯入的底圖。';$('ruleList').append(tip);}
    else if(!folderData.rows.length)$('ruleList').textContent='還沒有規則。套用後可在這裡編輯或移除規則。';
  }
  for(const b of $('scopePick').children)b.onclick=()=>{const all=b.dataset.scope==='all';if(kind!==b.dataset.scope)setScope(b.dataset.scope,all?match(''):null);if(!all)$('ruleName').focus();};
  $('addRule').onclick=()=>{setScope('name');$('ruleName').focus();};
  $('ruleName').oninput=()=>{
    const r=match(folderName());
    if(active&&active.name.toLowerCase()!==folderName().toLowerCase()){
      active=null;picked={closed:picked.closed||whale,open:picked.open||whale};
    }
    info('folderStatus',r&&folderName()?'此名稱已有規則，按套用將更新。':'');refreshSlots();
  };
  for(const b of $('basePick').children)b.onclick=()=>{base=b.dataset.base;refreshSlots();};
  for(const b of document.querySelectorAll('[data-slot]'))b.onclick=()=>{
    slot=b.dataset.slot;if(slot==='open')$('same').checked=false;refreshSlots();
  };
  $('same').onchange=()=>{slot=$('same').checked?'closed':'open';refreshSlots();};
  for(const b of $('sourcePick').children)b.onclick=()=>{family=b.dataset.source;$('searchIcon').value='';buildList();};
  $('searchIcon').oninput=buildList;
  $('saveRule').onclick=()=>dispatch('set',{name:folderName(),...picked,same:$('same').checked,base});
  $('disableArt').onclick=()=>send('icons',{value:folderData.base});
  $('chooseLocal').onclick=$('uploadIcon').onclick=()=>{send('pickIcon',{slot});};
  const transfer=createShare({$,send,entries,settings,model:startModel,icon,info,live:()=>({source,folderData,dirty:['light','dark'].some(k=>Object.keys(drafts[k]).some(n=>drafts[k][n]!==source[k][n]))})});
  function changePage(next){
    if(!['gallery','folders','palette','share'].includes(next))return;
    page=next;
    for(const name of ['gallery','folders','palette','share'])$(name+'Page').hidden=name!==page;
    row($('pages'),'page',page);
    document.querySelector('header .actions').hidden=page!=='gallery';
    if(page==='share')transfer.draw();
    if(page==='folders'){
      if(!folderData.rows.length&&!folderData.back)base=settings().icons==='all'?'all':'folders';
      savedList();buildList();
    }
    if(page==='palette'){
      const actual=settings().theme;
      if(!dirty()&&actual!=='other'&&!busy)mode=actual;
      paletteMode(mode);
    }
    show(next);window.scrollTo(0,0);
  }
  for(const b of $('pages').children)b.onclick=()=>changePage(b.dataset.page);
  window.addEventListener('message',e=>{
    const m=e.data;if(!m?.settings)return;
    if(m.action==='transferResult'){
      if(m.applied){
        if(m.applied.includes('palette')){
          source=m.palette;drafts.dark={...source.dark};drafts.light={...source.light};
          mode=settings().theme==='light'?'light':'dark';
        }
        if(m.applied.includes('folders')){
          folderData=m.folders;base=folderData.base;setScope('all',match(''));savedList();
        }
      }
      transfer.receive(m);
    }
    if(page==='share'&&['catalog','settings','artSaved','paletteSaved'].includes(m.action))transfer.draw();
    if(m.action==='open'){
      if(m.folders)folderData=m.folders;
      if(m.palette){
        for(const k of ['dark','light'])if(Object.keys(drafts[k]).every(n=>drafts[k][n]===source[k][n]))drafts[k]={...m.palette[k]};
        source=m.palette;
      }
      if(m.page==='share')transfer.switchTo(m.shareMode||'save');
      changePage(m.page||'gallery');
    }
    if(m.action==='paletteSaved'){
      source=m.palette;drafts[m.mode]={...source[m.mode]};busy=false;paint(true);info('paletteStatus',m.note);
    }
    if(m.action==='iconPicked'&&m.id){
      slot=m.slot;picked[slot]=m.id;family='mine';$('searchIcon').value='';buildList();
      info('folderStatus','已加入本機圖庫，按套用後才會更換圖示。');
    }
    if(m.action==='artSaved'){
      pending=false;folderData=m.folders;
      const r=match(folderName());if(r)setScope(r.name?'name':'all',r);else setScope('all',match(''));
      savedList();info('folderStatus',m.note);
    }
    if(m.action==='catalog'&&page==='folders')buildList();
    if(m.action==='imported')changePage('gallery');
    if(m.action==='error'){
      pending=busy=false;refreshSlots();paint(true);
      info(m.forAction==='palette'?'paletteStatus':'folderStatus',m.note,true);
    }
    if(m.action==='settings'&&page==='folders')savedList();
  });
  savedList();setScope('all',match(''));if(startModel.page==='share')transfer.switchTo(startModel.shareMode||'save');changePage(startModel.page||'gallery');
}
