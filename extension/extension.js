'use strict';
const api=require('vscode');
const path=require('node:path');
const fs=require('node:fs');
const {spawn}=require('node:child_process');
const {createInterface}=require('node:readline');
const {randomBytes}=require('node:crypto');
const {createLibrary,exts}=require('./lib/library');
const {createPalette}=require('./lib/palette');
const {createTransfer}=require('./lib/transfer');
const variant='sky';
const {createFolders,id:customIcons}=require('./lib/folder-art');
const light='Sky Stickers · 晴空', dark='Sky Stickers · 夜空';
const themeColors=new Map([[light,'F5FBFF'],[dark,'102235']]);
const icons=['sky-stickers-folders','sky-stickers-all',customIcons];
const ns='skyStickers', sample='sample/penguin.gif', whale='sample/whale.png';
const within=(n,d,a,b)=>Number.isFinite(n)?Math.max(a,Math.min(b,Math.round(n))):d;
const msg=(s,...actions)=>api.window.showInformationMessage('vscode-stickers · '+s,...actions);
const warn=s=>api.window.showWarningMessage('vscode-stickers · '+s);
const cfg=()=>api.workspace.getConfiguration(ns);
const work=()=>api.workspace.getConfiguration('workbench');
function read(key, fallback, config = cfg()) {
  const entry = config.inspect(key);
  return entry?.globalValue ?? entry?.defaultValue ?? fallback;
}
const set=(k,v)=>cfg().update(k,v,api.ConfigurationTarget.Global);
const getTheme=()=>work().get('colorTheme');
const onWindows=()=>process.platform==='win32' && ['x64','arm64'].includes(process.arch);
async function activate(ctx){
  const lib=createLibrary(ctx.extensionPath,ctx.globalStorageUri.fsPath);
  const stickerKeys=['cornerSticker','emptyEditorSticker','leftSticker'];
  function selectedFiles(){
    const config=cfg();
    return stickerKeys.map(key=>read(key,'off',config));
  }
  await lib.scan(selectedFiles());
  const palette=createPalette(api,ctx),art=createFolders(ctx,lib);
  try{await art.restore();}catch{void warn('無法載入資料夾圖示，請開啟「資料夾圖示」檢查檔案。');}
  let activePage='gallery',shareMode='save',transferring=false;
  let child,previous='',state='idle',stopping=false,warned=false,overlayTimer;
  let panel,initial='corner',seq=0,rescanTimer,watcher,tail=Promise.resolve();
  const add=d=>ctx.subscriptions.push(d);
  const command=(n,run)=>add(api.commands.registerCommand(ns+'.'+n,async()=>{
    try{return await run();}catch(e){void warn('無法完成操作。'+e.message);}
  }));
  function choices(settings = work()){
    const config = cfg();
    const valueOf = (key, fallback) => read(key, fallback, config);
    const pick=(name,def)=>{
      const id=valueOf(name,def);
      return id==='off'||lib.items.has(id)?id:lib.items.has(def)?def:'off';
    };
    const theme=settings.get('colorTheme'),ic=settings.get('iconTheme');
    return {corner:pick('cornerSticker',sample),center:pick('emptyEditorSticker',whale),
      left:pick('leftSticker',whale),leftShown:!!valueOf('showLeft',true),leftSize:valueOf('leftSize',128),
      placement:'explorer',
      leftOpacity:valueOf('leftOpacity',100),leftDim:!!valueOf('leftDimOnHover',true),
      shown:!!valueOf('showCorner',true),theme:theme===light?'light':theme===dark?'dark':'other',
      icons:icons.includes(ic)?(ic===icons[0]?'folders':ic===customIcons?'custom':'all'):'other',
      size:valueOf('cornerSize',170),centerSize:valueOf('emptyEditorSize',218),opacity:valueOf('cornerOpacity',100),dim:valueOf('dimOnHover',true),
      available:onWindows(),conflict:theme?.startsWith('Hachiware · ')||false};
  }
  function launch(){
    if(child||stopping||!onWindows())return;
    const p=child=spawn(path.join(ctx.extensionPath,'SkyOverlay.exe'),[lib.dir],{
      cwd:ctx.extensionPath,windowsHide:true,shell:false,stdio:['pipe','pipe','ignore']});
    previous='';state='starting';
    const lines=createInterface({input:p.stdout});
    lines.on('line',line=>{
      if(child!==p)return;
      state=line;
      if(line==='invalid-image'&&!warned){warned=true;void warn('有張圖片無法解碼，請在貼圖圖庫換一張試試。');}
    });
    p.stdin.on('error',()=>{});
    const lost=()=>{
      lines.close();if(child!==p)return;
      child=undefined;state='failed';previous='';
      if(!stopping&&!warned){warned=true;void warn('浮圖未啟動。請確認 Windows 可以執行隨附的 SkyOverlay.exe。');}
    };
    p.once('error',lost);p.once('exit',lost);
  }
  function stop(){
    const p=child;child=undefined;state='hidden';previous='';
    if(p?.stdin.writable)p.stdin.end('quit\n');
  }
  function update(){
    if(stopping||transferring)return;
    const settings=work(),c=choices(settings),theme=settings.get('colorTheme'),anyTab=api.window.tabGroups.all.some(g=>g.tabs.length>0);
    const corner=c.shown?lib.items.get(c.corner)?.key||'off':'off';
    const left=c.leftShown?lib.items.get(c.left)?.key||'off':'off';
    const center=anyTab||!themeColors.has(theme)?'off':lib.items.get(c.center)?.key||'off';
    if(!onWindows()||c.conflict||(corner==='off'&&center==='off'&&left==='off')){stop();return;}
    let line='hide';
    if(api.window.state.focused&&!panel?.visible){
      launch();
      const zoom=Math.max(.5,Math.min(4,Math.pow(1.2,Number(api.workspace.getConfiguration('window').get('zoomLevel',0))||0)));
      const pid=Number(process.env.VSCODE_PID);
      const colors=settings.get('colorCustomizations')||{},key='editorGroup.emptyBackground';
      const bg=colors['['+theme+']']?.[key]||colors[key];
      const color=typeof bg==='string'&&/^#[0-9a-f]{6}$/i.test(bg)?bg.slice(1):themeColors.get(theme)||'102235';
      const tips=settings.get('tips.enabled',true)?(api.workspace.workspaceFolders?.length?3:4):0;
      line=['show',corner,center,within(c.size,170,72,320),within(c.centerSize,218,100,256),
        Math.round(within(c.opacity,100,10,100)*2.55),zoom.toFixed(3),Number.isSafeInteger(pid)?pid:0,tips,color,anyTab&&c.dim?1:0,0,0,
        left,within(c.leftSize,128,72,320),Math.round(within(c.leftOpacity,100,10,100)*2.55),c.leftDim?1:0,
        anyTab?1:0,c.placement].join(' ');
    }
    if(child?.stdin.writable&&previous!==line){previous=line;child.stdin.write(line+'\n');}
  }
  function sync(action='settings',extra={}){
    if(transferring&&action==='settings')return;
    if(panel)void panel.webview.postMessage({action,settings:choices(),...extra}).then(undefined,()=>{});
  }
  function entries(view){
    return [...lib.items.values()].map(({id,name,user,motion,w,h,count,path:f,rev})=>({
      id,name,user,motion,w,h,count,src:view.asWebviewUri(api.Uri.file(f)).toString()+'?v='+rev
    }));
  }
  function refresh(pick,selectedOnly=false){
    tail=tail.catch(()=>{}).then(async()=>{
      const token=++seq;
      const before=lib.items,skipped=lib.bad.join('\n');
      await lib.scan(selectedOnly&&!panel?selectedFiles():undefined);
      if(stopping||token!==seq)return;
      if(!pick&&before.size===lib.items.size&&skipped===lib.bad.join('\n')&&
          [...lib.items].every(([id,item])=>before.get(id)?.rev===item.rev))return;
      update();
      if(panel)sync('catalog',{entries:entries(panel.webview),pick,bad:lib.bad.slice(0,4)});
    });
    return tail;
  }
  function watch(){
    try{
      watcher=fs.watch(lib.dir,{persistent:false},()=>{
        clearTimeout(rescanTimer);
        rescanTimer=setTimeout(()=>{void refresh(undefined,true).catch(()=>{});},450);
      });
      watcher.on('error',()=>{watcher?.close();watcher=undefined;});
    }catch{}
  }
  watch();
  let webviewAssets;
  function assets() {
    if (!webviewAssets) {
      const load = file => fs.readFileSync(path.join(ctx.extensionPath, 'webview', file), 'utf8');
      const join = files => files.map(load).join('\n');
      webviewAssets = {
        template: load('gallery.html'),
        styles: join(['gallery.css', 'studio.css', 'share.css']),
        scripts: join(['preview.js', 'gallery-ui.js', 'studio.js', 'share-ui.js'])
      };
    }
    return webviewAssets;
  }
  function html(view){
    const nonce=randomBytes(18).toString('hex');
    const {template,styles,scripts}=assets();
    const start={entries:entries(view),initial,settings:choices(),bad:lib.bad.slice(0,4),page:activePage,shareMode,variant,canUndo:transfer.canUndo(),
      palette:palette.summary(),folders:art.viewState(view)};
    const parts={CSP:view.cspSource,NONCE:nonce,STYLE:styles,
      OPTIONS:JSON.stringify(start).replace(/</g,'\\u003c'),JS:scripts};
    return template.replace(/@@([A-Z]+)@@/g,(_,k)=>parts[k]);
  }
  async function open(where='corner',page='gallery',sharing='save'){
    shareMode=sharing;
    initial=where;activePage=page;
    await refresh();
    if(panel){panel.reveal(api.ViewColumn.Active);sync('open',{target:where,page,shareMode,palette:palette.summary(),folders:art.viewState(panel.webview)});return;}
    const p=panel=api.window.createWebviewPanel(ns+'.gallery','vscode-stickers',api.ViewColumn.Active,{
      enableScripts:true,enableCommandUris:false,retainContextWhenHidden:true,
      localResourceRoots:[api.Uri.joinPath(ctx.extensionUri,'media'),api.Uri.file(lib.dir),api.Uri.file(art.directory)]});
    p.iconPath=api.Uri.joinPath(ctx.extensionUri,'media','whale.png');
    p.onDidDispose(()=>{if(panel===p){transfer.dispose();panel=undefined;update();}});
    p.onDidChangeViewState(()=>{if(!stopping){update();if(p.visible)sync();}});
    let queue=Promise.resolve();
    p.webview.onDidReceiveMessage(m=>{
      if(!m||panel!==p||!p.active)return;
      queue=queue.catch(()=>{}).then(()=>receive(m));
      return queue;
    });
    async function receive(m){
      if(panel!==p||stopping)return;
      if(m.action==='ready'){sync();return;}
      try{
        let note='';
        switch(m.action){
          case 'transfer':{
            if(transferring)return;
            transferring=true;
            let outcome;
            try{
              outcome=await transfer.run(m);
              if(outcome.applied)await refresh();
            }catch(err){
              outcome={error:true,discard:m.op==='read',note:err.code?'無法存取主題或設定，請確認檔案位置與寫入權限。':err.message||'主題操作失敗。'};
            }finally{transferring=false;}
            if(panel===p)sync('transferResult',{...outcome,canUndo:transfer.canUndo(),...(outcome.applied?{
              entries:entries(p.webview),palette:palette.summary(),folders:art.viewState(p.webview)}:{})});
            return;
          }
          case 'palette':{
            if(!['light','dark'].includes(m.mode)||!['apply','reset'].includes(m.op))throw Error('無效的配色選項。');
            await palette.save(m.mode,m.colors,m.op==='reset');
            if(m.op==='apply')await theme(m.mode);
            sync('paletteSaved',{mode:m.mode,palette:palette.summary(),note:m.op==='reset'?'已還原這個模式的配色。':'已套用到'+(m.mode==='dark'?'夜空':'晴空')+'。'});
            return;
          }
          case 'pickIcon':{
            if(!['closed','open'].includes(m.slot))return;
            const paths=await api.window.showOpenDialog({title:'選擇資料夾圖示',openLabel:'加入圖庫並預覽',
              canSelectMany:false,canSelectFolders:false,canSelectFiles:true,defaultUri:api.Uri.file(lib.dir),filters:{'靜態圖示':['png','jpg','jpeg']}});
            if(!paths?.length){sync('iconPicked',{slot:m.slot});return;}
            if(paths[0].scheme!=='file')throw Error('請選擇本機的 PNG 或 JPG。');
            const {added}=await lib.copy([paths[0].fsPath]);
            if(!added.length)throw Error('無法匯入圖片，請確認格式與檔案大小。');
            await refresh();
            const file=lib.items.get(added[0]);
            if(!file||file.motion)throw Error('資料夾圖示請用靜態 PNG 或 JPG，動圖可以在貼圖圖庫使用。');
            sync('iconPicked',{slot:m.slot,id:file.id});return;
          }
          case 'folderArt':{
            const r=await art.update(m);
            await iconTheme(r.rows.length||r.back?'custom':r.base);
            sync('artSaved',{folders:art.viewState(p.webview),note:r.rows.length?'已套用至檔案總管。':r.back?'已套用匯入的資料夾底圖。':'已還原內建資料夾圖示。'});return;
          }
          case 'apply':{
            if(!['corner','center','left'].includes(m.target)||typeof m.id!=='string')return;
            if(m.id!=='off'&&!lib.items.has(m.id)){sync('error',{note:'這張圖片已移走，請重新選擇。'});return;}
            if(m.target==='center')await set('emptyEditorSticker',m.id);
            else{
              if(m.id!=='off')await set(m.target+'Sticker',m.id);
              await set(m.target==='left'?'showLeft':'showCorner',m.id!=='off');
            }
            note=m.id==='off'?'已關閉此位置的貼圖':m.target==='center'&&!themeColors.has(getTheme())?'已記住選擇，請套用晴空或夜空主題':'已套用，離開圖庫即可查看';
            if(m.target==='left'&&m.id!=='off')note='已套用。離開圖庫後按 Ctrl + Shift + E 開啟 Explorer。';
            break;
          }
          case 'import':await importFiles();break;
          case 'folder':await folder();break;
          case 'refresh':await refresh();note='已重新整理';break;
          case 'theme':if(['light','dark','restore'].includes(m.value))await theme(m.value);break;
          case 'icons':if(['folders','all','restore','custom'].includes(m.value))await iconTheme(m.value);break;
          case 'settings':await settings();break;
          case 'tune':{
            const key=m.key;
            if(['dimOnHover','leftDimOnHover'].includes(key)&&typeof m.value==='boolean')await set(key,m.value);
            if(key==='cornerSize'&&Number.isInteger(m.value))await set(key,within(m.value,170,72,320));
            if(key==='emptyEditorSize'&&Number.isInteger(m.value))await set(key,within(m.value,218,100,256));
            if(key==='leftSize'&&Number.isInteger(m.value))await set(key,within(m.value,128,72,320));
            if(['cornerOpacity','leftOpacity'].includes(key)&&Number.isInteger(m.value))await set(key,within(m.value,100,10,100));
            break;
          }
          default:return;
        }
        if(p===panel)sync('done',{note});
      }catch(e){if(p===panel)sync('error',{forAction:m.action,note:e.code?'設定或圖片無法寫入，請確認檔案權限。':e.message||'操作失敗，請檢查檔案及使用者設定。'});}
      finally{update();}
    }
    p.webview.html=html(p.webview);update();
  }
  async function folder(){
    await lib.init();
    if(!await api.env.openExternal(api.Uri.file(lib.dir)))void warn('無法開啟資料夾。'+lib.dir);
  }
  async function importFiles(){
    const source=await api.window.showOpenDialog({title:'匯入本機貼圖',openLabel:'匯入貼圖',
      defaultUri:api.Uri.file(lib.dir),canSelectMany:true,canSelectFiles:true,canSelectFolders:false,filters:{'圖片與動圖':exts}});
    if(!source?.length)return;
    const local=source.filter(u=>u.scheme==='file');
    if(!local.length){void warn('請從這台電腦的資料夾選擇圖片。');return;}
    const {added,skips}=await lib.copy(local.map(x=>x.fsPath));
    await refresh(added[0]);
    if(skips.length)void warn('已略過 '+skips.length+' 個檔案。'+skips.slice(0,3).join('、'));
    if(added.length&&!panel?.visible)await open();
    if(added.length)sync('imported',{pick:added[0],note:'已匯入 '+added.length+' 張，選好位置後即可套用'});
  }
  async function changeSetting(key,value,isOwn){
    const backup='previous.'+key;
    const current=work().get(key);
    if(value==='restore'){
      if(!isOwn(current))return;
      const old=ctx.globalState.get(backup);
      await work().update(key,old?.defined?old.value:undefined,api.ConfigurationTarget.Global);
      await ctx.globalState.update(backup,undefined);
    }else{
      if(!isOwn(current)){
        const old=work().inspect(key)?.globalValue;
        await ctx.globalState.update(backup,{defined:old!==undefined,value:old});
      }
      await work().update(key,value,api.ConfigurationTarget.Global);
    }
  }
  const theme=v=>changeSetting('colorTheme',v==='light'?light:v==='dark'?dark:'restore',x=>themeColors.has(x));
  const iconTheme=async v=>{
    if(v==='custom')await art.restore();
    await changeSetting('iconTheme',v==='folders'?icons[0]:v==='all'?icons[1]:v==='custom'?customIcons:'restore',x=>icons.includes(x));
    if(v==='custom')await art.signal();
  };
  const settings=()=>api.commands.executeCommand('workbench.action.openSettings','@ext:sky-tools.sky-stickers');
  const transfer=createTransfer({api,ctx,lib,art,theme,iconTheme,set,palette,source:variant,ns,choices});
  command('exportTheme',()=>open('corner','share','save'));
  command('importTheme',()=>open('corner','share','read'));
  command('gallery',()=>open());
  command('palette',()=>open('corner','palette'));
  command('folders',()=>open('corner','folders'));
  command('moveToExplorer',async()=>{
    if(!read('showLeft',true))await set('showLeft',true);
    await api.commands.executeCommand('workbench.view.explorer');
  });
  command('chooseLeft',()=>open('left'));
  command('toggleLeft',()=>set('showLeft',!read('showLeft',true)));
  command('center',()=>open('center'));
  command('import',importFiles);
  command('folder',folder);
  command('refresh',async()=>{await refresh();void msg('已重新整理，共 '+lib.items.size+' 張。');});
  command('settings',settings);
  command('toggle',()=>set('showCorner',!read('showCorner',true)));
  command('switchTheme',()=>theme(getTheme()===dark?'light':getTheme()===light?'dark':api.window.activeColorTheme.kind===api.ColorThemeKind.Dark?'dark':'light'));
  command('restore',async()=>{await iconTheme('restore');await theme('restore');await set('showCorner',false);await set('showLeft',false);void msg('已還原配色與圖示，並隱藏左右貼圖。');});
  function changed(){update();clearTimeout(overlayTimer);overlayTimer=setTimeout(update,180);}
  add(api.window.tabGroups.onDidChangeTabs(changed));add(api.window.tabGroups.onDidChangeTabGroups(changed));
  add(api.window.onDidChangeWindowState(update));add(api.window.onDidChangeActiveColorTheme(update));
  add(api.workspace.onDidChangeWorkspaceFolders(update));
  add(api.workspace.onDidChangeConfiguration(e=>{
    if(!transferring && stickerKeys.some(k=>e.affectsConfiguration(ns+'.'+k)) &&
       selectedFiles().some(id=>typeof id==='string'&&id.startsWith('user/')&&!lib.items.has(id))){
      void refresh(undefined,true).catch(()=>warn('無法讀取選用的圖片，請檢查貼圖資料夾。'));
    }
    if([ns,'workbench.colorTheme','workbench.iconTheme','workbench.colorCustomizations','workbench.tips.enabled','window.zoomLevel'].some(x=>e.affectsConfiguration(x))){update();sync();}
  }));
  add({dispose(){stopping=true;transfer.dispose();clearTimeout(overlayTimer);clearTimeout(rescanTimer);watcher?.close();panel?.dispose();stop();}});
  update();
  if(!ctx.globalState.get('welcomed')){
    await ctx.globalState.update('welcomed',true);
    void msg('開啟圖庫即可預覽範例或匯入圖片。','開啟貼圖圖庫').then(x=>{if(x&&!stopping)void open();});
  }
  return {getState:()=>state};
}
exports.activate=activate;
