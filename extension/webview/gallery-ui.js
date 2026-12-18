(()=>{
'use strict';
const host=acquireVsCodeApi();
const $=id=>document.getElementById(id);
const originalModel=JSON.parse($('model').textContent);
let {entries,initial:target,settings:s,bad}=originalModel;
$('model').remove();
let selected=s[target]==='off'?entries[0]?.id:s[target],filter='all',pending=false;
const label={left:'檔案區',corner:'右下角',center:'空白畫面中央'};
const test={all:()=>true,mine:x=>x.user,motion:x=>x.motion,still:x=>!x.motion};
const send=(action,extra={})=>host.postMessage({action,...extra});
const byId=new Map();
const find=id=>byId.get(id);
const get=()=>find(selected)||entries[0];
const note=t=>$('notice').textContent=t;
function icon(id){
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use=document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+id);svg.append(use);svg.setAttribute('aria-hidden','true');return svg;
}
const preview=createPreview({$,icon,note});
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
  selected=id;preview.select(get());redraw();note('');
}
function render(){
  preview.resetGrid();
  byId.clear();
  const contents=document.createDocumentFragment();
  for(const a of entries){
    byId.set(a.id,a);
    const b=document.createElement('button');b.className='tile';b.dataset.id=a.id;
    const thumb=document.createElement('span');thumb.className='thumb';
    thumb.append(preview.thumbnail(a));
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
    contents.append(b);
  }
  const plus=document.createElement('button');plus.className='tile add';plus.id='add';
  const hint=document.createElement('span');hint.textContent='可一次選多張';
  plus.append(icon('addIcon'),'加入我的貼圖',hint);plus.onclick=()=>send('import');contents.append(plus);
  $('grid').replaceChildren(contents);
  $('query').parentElement.hidden=entries.length<7;
  if(entries.length<7)$('query').value='';
  display();redraw();preview.select(get());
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
  preview.refreshGrid();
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
    if(!entries.some(a=>a.id===selected))selected=entries[0]?.id;
    render();
  }
  if(m.action==='imported'){reset();select(m.pick);}
  if(m.action==='done'||m.action==='error')pending=false;
  if(m.note)note(m.note);
  redraw();
});
render();
openStudio({$,send,icon,startModel:originalModel,entries:()=>entries,settings:()=>s,show:page=>preview.setActive(page==='gallery')});
send('ready');
})();
