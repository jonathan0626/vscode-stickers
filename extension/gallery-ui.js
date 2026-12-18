(()=>{
'use strict';
const host=acquireVsCodeApi();
const $=id=>document.getElementById(id);
const originalModel=JSON.parse($('model').textContent);
let {entries,initial:target,settings:s,bad}=originalModel;
let page=originalModel.page||'gallery';
$('model').remove();
let selected=s[target]==='off'?entries[0]?.id:s[target],filter='all',pending=false,playing,serial=0;
const label={left:'檔案區',corner:'右下角',center:'空白畫面中央'};
const test={all:()=>true,mine:x=>x.user,motion:x=>x.motion,still:x=>!x.motion};
const send=(action,extra={})=>host.postMessage({action,...extra});
const find=id=>entries.find(x=>x.id===id);
const get=()=>find(selected)||entries[0];
const note=t=>$('notice').textContent=t;
function icon(id){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+id);svg.append(use);svg.setAttribute('aria-hidden','true');return svg;
}
function img(item){
  const e=new Image();e.alt=item.name;e.src=item.src;e.draggable=false;return e;
}
function dispose(){
  serial++;
  if(!playing)return;
  playing.live=false;clearTimeout(playing.timer);playing.decoder?.close();playing=undefined;
}
function controls(){
  const enabled=!!playing;
  $('pauseBtn').hidden=!enabled;
  $('replay').hidden=!get()?.motion;
  const paused=playing?.paused;
  $('pauseBtn').replaceChildren(icon(paused?'play':'pause'));
  $('pauseBtn').title=paused?'繼續播放':'暫停大圖';
  $('pauseBtn').setAttribute('aria-label',$('pauseBtn').title);
}
async function preview(a){
  dispose();controls();
  if(page!=='gallery')return;
  if(!a){$('large').replaceChildren();return;}
  const fallback=img(a);
  $('large').replaceChildren(fallback);
  if(!a.motion||!window.ImageDecoder)return;
  const ver=serial;
  try{
    const data=await (await fetch(a.src)).arrayBuffer();
    if(ver!==serial)return;
    const decoder=new ImageDecoder({data,type:/\.gif$/i.test(a.id)?'image/gif':'image/png',preferAnimation:true});
    const p=playing={decoder,live:true,paused:false,next:0,timer:0};
    await decoder.tracks.ready;
    if(!p.live)return;
    const count=decoder.tracks.selectedTrack?.frameCount;
    if(!count||count<=1)throw Error('static');
    const c=document.createElement('canvas');
    c.width=a.w;c.height=a.h;c.setAttribute('role','img');c.setAttribute('aria-label',a.name);
    const g=c.getContext('2d');
    async function frame(){
      if(!p.live||p.paused||p.busy||document.hidden)return;
      p.busy=true;
      try{
        const n=p.next,start=performance.now();
        const {image}=await decoder.decode({frameIndex:n});
        if(!p.live||p.paused){image.close();return;}
        if(c.parentElement!==$('large'))$('large').replaceChildren(c);
        g.clearRect(0,0,a.w,a.h);g.drawImage(image,0,0,a.w,a.h);
        const wait=Math.max(10,image.duration/1000||70);
        image.close();p.next=(n+1)%count;
        p.timer=setTimeout(frame,Math.max(9,wait-(performance.now()-start)));
      }catch{if(p.live){dispose();controls();$('large').replaceChildren(fallback);}}
      finally{p.busy=false;}
    }
    p.run=frame;controls();void frame();
  }catch{if(ver===serial){dispose();controls();$('large').replaceChildren(fallback);}}
}
$('pauseBtn').onclick=()=>{
  if(playing){playing.paused=!playing.paused;clearTimeout(playing.timer);if(!playing.paused)void playing.run();controls();}
};
$('replay').onclick=()=>void preview(get());
document.addEventListener('visibilitychange',()=>{if(playing?.run){clearTimeout(playing.timer);if(!document.hidden)void playing.run();}});
window.addEventListener('pagehide',dispose);
function bg(day){
  $('stage').dataset.sky=day?'day':'night';
  $('switchBg').replaceChildren(icon(day?'moon':'sun'));
}
bg(document.body.classList.contains('vscode-light'));
$('switchBg').onclick=()=>bg($('stage').dataset.sky!=='day');
function used(){return (target==='corner'&&!s.shown)||(target==='left'&&!s.leftShown)?'off':s[target];}
function sliders(){
  $('centerLabel').textContent=$('emptyEditorSize').value+' px';
  $('sizeLabel').textContent=$('cornerSize').value+' px';
  $('opacityLabel').textContent=$('cornerOpacity').value+'%';
  $('leftSizeLabel').textContent=$('leftSize').value+' px';
  $('leftOpacityLabel').textContent=$('leftOpacity').value+'%';
  const corner=target!=='center',px=Number($(corner?target+'Size':'emptyEditorSize').value);
  const scale=corner?Math.pow(px/320,0.45)*1.08:px/256*1.06;
  $('large').style.transform='scale('+scale.toFixed(3)+')';
  $('large').style.opacity=corner?String(Number($(target+'Opacity').value)/100):'1';
}
function redraw(){
  const a=get(),on=used()===a?.id;
  $('name').textContent=a?.name||'請匯入圖片';
  $('meta').textContent=a?(a.user?'我的':'範例')+' · '+(a.motion?'動態':'靜態')+' · '+a.w+' × '+a.h:'';
  $('centerSliders').hidden=target!=='center';
  $('emptyEditorSize').value=s.centerSize;
  $('sliders').hidden=target!=='corner';
  $('leftSliders').hidden=target!=='left';
  $('centerTip').hidden=target!=='center'||s.theme!=='other';
  $('apply').disabled=!a||on||pending;
  $('apply').replaceChildren(...(on?[icon('check')]:[]),document.createTextNode(pending?'儲存中…':on?'已選為'+label[target]:'套用到'+label[target]));
  $('hide').textContent=target==='center'?'恢復 VS Code 標誌':'隱藏'+label[target]+'貼圖';
  $('hide').hidden=used()==='off';$('hide').disabled=pending;
  for(const el of $('positions').children)el.setAttribute('aria-pressed',String(el.dataset.pos===target));
  for(const el of $('grid').querySelectorAll('[data-id]')){
    el.setAttribute('aria-pressed',String(el.dataset.id===a?.id));
    el.querySelector('.mark').hidden=el.dataset.id!==used();
  }
  for(const k of ['theme','icons'])for(const el of $(k).children)el.setAttribute('aria-pressed',String(el.dataset.value===(s[k]==='other'?'restore':s[k])));
  $('leftSize').value=s.leftSize;$('leftOpacity').value=s.leftOpacity;$('leftDimOnHover').checked=s.leftDim;
  $('cornerSize').value=s.size;$('cornerOpacity').value=s.opacity;$('dimOnHover').checked=s.dim;
  sliders();
  $('warning').hidden=s.available&&!s.conflict;
  $('warning').textContent=!s.available?'此裝置可以瀏覽圖庫，浮圖需要 Windows x64 桌面版。':'為避免與現有浮圖重疊，請先切換至晴空或夜空配色。';
  $('skips').hidden=!bad?.length;
  $('skips').textContent='已略過 '+(bad||[]).join('、');
}
function select(id){
  if(!find(id))return;
  selected=id;void preview(get());redraw();note('');
}
function render(){
  $('grid').replaceChildren();
  for(const a of entries){
    const b=document.createElement('button');b.className='tile';b.dataset.id=a.id;
    const thumb=document.createElement('span');thumb.className='thumb';
    const i=img(a);i.loading='lazy';thumb.append(i);
    const cap=document.createElement('span');cap.className='caption';cap.textContent=a.name;cap.title=a.name;
    const tag=document.createElement('span');tag.className='tag';if(a.motion)tag.append(icon('play'));
    tag.append((a.user?'我的':'範例')+' · '+(a.motion?'動態':'靜態'));
    const mark=document.createElement('span');mark.className='mark';mark.append(icon('check'));
    b.append(thumb,cap,tag,mark);
    b.setAttribute('aria-label',a.name+(a.motion?'，動態':'，靜態'));b.onclick=()=>select(a.id);
    b.onkeydown=e=>{
      if(!['ArrowRight','ArrowLeft','ArrowUp','ArrowDown'].includes(e.key))return;
      const all=[...$('grid').querySelectorAll('[data-id]:not([hidden])')];
      const cols=all.filter(i=>i.offsetTop===all[0].offsetTop).length;
      const next=all[all.indexOf(b)+({ArrowRight:1,ArrowLeft:-1,ArrowUp:-cols,ArrowDown:cols})[e.key]];
      e.preventDefault();if(next){next.focus();select(next.dataset.id);}
    };
    $('grid').append(b);
  }
  const plus=document.createElement('button');plus.className='tile add';plus.id='add';
  const hint=document.createElement('span');hint.textContent='可一次選多張';
  plus.append(icon('addIcon'),'加入我的貼圖',hint);plus.onclick=()=>send('import');$('grid').append(plus);
  $('query').parentElement.hidden=entries.length<7;
  if(entries.length<7)$('query').value='';
  display();redraw();void preview(get());
}
function display(){
  for(const b of $('filters').children){
    const f=b.dataset.filter;
    b.querySelector('small').textContent=entries.filter(test[f]).length;
    b.setAttribute('aria-pressed',String(filter===f));
  }
  const q=$('query').value.toLowerCase().trim();
  let first,found=false;
  for(const b of $('grid').querySelectorAll('[data-id]')){
    const a=find(b.dataset.id);
    b.hidden=!test[filter](a)||!a.name.toLowerCase().includes(q);
    if(!b.hidden){if(!first)first=a;if(a.id===selected)found=true;}
  }
  $('none').hidden=!!first||filter==='mine'&&!q;
  if(!found&&first)select(first.id);
}
function reset(){filter='all';$('query').value='';display();}
$('reset').onclick=reset;$('query').oninput=display;
for(const b of $('filters').children)b.onclick=()=>{filter=b.dataset.filter;$('query').value='';display();};
for(const b of $('positions').children)b.onclick=()=>{
  const follow=selected===s[target];
  target=b.dataset.pos;
  if(follow&&find(s[target])){reset();select(s[target]);}
  else{redraw();note('');}
};
for(const k of ['theme','icons'])for(const b of $(k).children)b.onclick=()=>send(k,{value:b.dataset.value});
function apply(id){if(pending)return;pending=true;redraw();send('apply',{id,target});}
$('apply').onclick=()=>apply(get().id);$('hide').onclick=()=>apply('off');
for(const k of ['import','folder','refresh','settings'])$(k).onclick=()=>send(k);
for(const key of ['cornerOpacity','cornerSize','emptyEditorSize','dimOnHover','leftSize','leftOpacity','leftDimOnHover']){
  $(key).oninput=sliders;
  $(key).onchange=()=>{
    const value=(key==='dimOnHover'||key==='leftDimOnHover')?$(key).checked:Number($(key).value);
    s[{leftSize:'leftSize',leftOpacity:'leftOpacity',leftDimOnHover:'leftDim',cornerOpacity:'opacity',cornerSize:'size',emptyEditorSize:'centerSize',dimOnHover:'dim'}[key]]=value;
    send('tune',{key,value});
  };
}
window.addEventListener('message',e=>{
  const m=e.data;
  if(!m||!m.settings)return;
  s=m.settings;
  if(m.action==='transferResult'&&m.applied){
    entries=m.entries;
    if(m.applied.includes('stickers')){
      filter='all';$('query').value='';selected=s[target]==='off'?entries[0]?.id:s[target];

    }
    render();
  }
  if(m.action==='open'){target=m.target;reset();select(s[target]==='off'?entries[0]?.id:s[target]);}
  if(m.action==='catalog'){
    entries=m.entries;bad=m.bad;
    if(m.pick){selected=m.pick;filter='all';$('query').value='';}
    if(!find(selected))selected=entries[0]?.id;
    render();
  }
  if(m.action==='imported'){reset();select(m.pick);}
  if(m.action==='done'||m.action==='error')pending=false;
  if(m.note)note(m.note);
  redraw();
});
render();
openStudio({$,send,icon,startModel:originalModel,entries:()=>entries,settings:()=>s,show:n=>{page=n;if(n!=='gallery')dispose();else void preview(get());}});
send('ready');
})();
