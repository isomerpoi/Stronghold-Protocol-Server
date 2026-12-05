import { artPath, imageAt, loadStyleImages, effectOverlays } from './style-art.js';
import { battleView } from './battle-view.js';
import {WIDTH, HEIGHT, DEFAULT_STYLE, STYLES, SURFACES, EFFECTS, GROUND, adjacent, exampleMap, validateMap} from '/client-shared/workshop-map.js';

const DRAFT='sp.workshop.draft.v1';
const colours=['#67e8c7','#ffcd71','#efa3e3','#83baff'];
const labels={style:'战场风格',art:'地块素材',ground:'部署地形',effect:'特殊地板',route:'敌人路线'};
let atlasPromise;
async function loadArt(style) {
  if(!atlasPromise)atlasPromise=fetch('/assets/local/map/autochess/tiles.json').then(r=>{if(!r.ok)throw Error('缺少地块素材表');return r.json();}).catch(e=>{atlasPromise=null;throw e;});
  const atlas=await atlasPromise;
  const picture=style===DEFAULT_STYLE?await imageAt(atlas.source.D.path):(await loadStyleImages(style)).D;
  return Object.fromEntries(Object.keys(SURFACES).map(key=>{
    const sample=document.createElement('canvas'); sample.width=sample.height=128;
    sample.getContext('2d').drawImage(picture,...atlas.board3d[key].rect,0,0,128,128);
    return [key,sample];
  }));
}
function readDraft(){
  try { const m=JSON.parse(localStorage.getItem(DRAFT)); if (m?.v===1 && m.cells?.length===36 && Array.isArray(m.routes) && m.routes.length) return m; } catch {}
  return exampleMap();
}
function stepTo(cells,start,end) {
  const queue=[start], parent=new Map([[start,-1]]);
  for(let j=0;j<queue.length;j++){
    const i=queue[j];
    if(i===end){const path=[]; for(let n=i;n!==start;n=parent.get(n)) path.unshift(n); return path;}
    for(const n of [i-1,i+1,i-WIDTH,i+WIDTH]) {
      if(n<0 || n>=cells.length || !adjacent(i,n) || parent.has(n) || !['road','floor'].includes(cells[n].ground)) continue;
      parent.set(n,i); queue.push(n);
    }
  }
  return [];
}
function button(text,click,options={}){
  const el=document.createElement('button'); el.type='button'; el.textContent=text;
  if(options.className) el.className=options.className;
  el.disabled=Boolean(options.disabled); el.addEventListener('click',click);
  return el;
}
export function mountEditor(root,options) {
  root.classList.add('ws');root.lang='zh-CN';
  root.innerHTML='<div class="ws-board"><canvas class="ws-gl" hidden aria-hidden="true"></canvas><canvas class="ws-edit" tabindex="0" aria-label="可编辑战场，方向键选格，空格铺设"></canvas></div><header class="ws-header"><h1>地图工坊</h1><label class="ws-title"><input aria-label="地图名称" maxlength="32"></label><div class="ws-views"></div><div class="ws-head-actions"></div></header><aside class="ws-palette"><div class="ws-tray-head"><strong>素材库</strong></div><div class="ws-tabs"></div><div class="ws-tools"></div></aside><button type="button" class="ws-reopen" hidden>打开素材库</button><footer><div class="ws-controls"></div><span class="ws-pos"></span><span role="status"></span><div class="ws-foot-actions"></div></footer>';
  const q=s=>root.querySelector(s),canvas=q('.ws-edit'),status=q('[role=status]'),name=q('.ws-title input'),readOnly=Boolean(options.readOnly);
  let map=structuredClone(options.current||readDraft()),tab='style',routeNo=0,rot=0,focusCell=-1,showMarks=false;
  map.style=Object.hasOwn(STYLES,map.style)?map.style:DEFAULT_STYLE;
  let images={},effectImages={},activeStroke=null,trailStart=0,alive=true,busy=false,inBattle=true,artStyle='';
  const say=text=>{status.textContent=text;};
  const field=battleView(q('.ws-gl'),canvas,()=>({map,images,effectImages,marks:showMarks,focus:focusCell,tab,trail:trailStart,selectedRoute:routeNo}),{version:options.version,failed:()=>say('战场数据加载失败，请重新打开工坊。')});
  function resize(){
    const rect=q('.ws-board').getBoundingClientRect();if(!rect.width||!rect.height)return;
    const upper=q('.ws-header').getBoundingClientRect(),lower=q('footer').getBoundingClientRect(),tray=q('.ws-palette').getBoundingClientRect();
    const padding={left:10,right:10,top:upper.bottom-rect.top+6,bottom:rect.bottom-lower.top+6};
    if(!q('.ws-palette').hidden){
      if(matchMedia('(max-width:620px) and (orientation:portrait)').matches)padding.bottom=Math.max(padding.bottom,rect.bottom-tray.top+6);
      else padding.left=Math.max(padding.left,tray.right-rect.left+8);
    }
    field.resize(Math.round(rect.width),Math.round(rect.height),padding,inBattle?30:0);
  }
  function switchView(value){inBattle=value;focusCell=-1;updateLine();
    for(const b of q('.ws-views').children)b.setAttribute('aria-pressed',String((b.dataset.view==='battle')===value));
    resize();field.draw();
  }
  for(const [v,label] of [['battle','战场视角'],['grid','俯视视角']]){
    const b=button(label,()=>switchView(v==='battle'));b.dataset.view=v;q('.ws-views').append(b);
  }
  function drawer(open){q('.ws-palette').hidden=!open;q('.ws-reopen').hidden=open;resize();}
  q('.ws-tray-head').append(button('收起',()=>drawer(false)));q('.ws-reopen').onclick=()=>drawer(true);
  function refreshArt(){
    const style=map.style||DEFAULT_STYLE;if(artStyle===style)return;artStyle=style;
    loadArt(style).then(v=>{if(alive&&artStyle===style){images=v;panel();draw();}}).catch(()=>{if(alive&&artStyle===style){artStyle='';say('材质加载失败，请重新选择风格。');}});
  }
  const history=[], future=[], selected={art:'concrete',ground:'road',effect:'infection'};
  name.value=map.name;name.readOnly=readOnly;
  function persist(){
    if(readOnly)return;
    try{localStorage.setItem(DRAFT,JSON.stringify(map));}catch{say('设备存储空间不足，请导出地图。');}
  }
  function remember(){ history.push(structuredClone(map)); if(history.length>80)history.shift();future.length=0; }
  function transfer(from,to){
    if(!from.length)return;
    to.push(map);map=from.pop();routeNo=Math.min(routeNo,map.routes.length-1);name.value=map.name;
    persist();panel();draw();controls();
  }
  name.onchange=()=>{if(name.value!==map.name){remember();map.name=name.value;persist();controls();}};
  function draw(){refreshArt();field.draw();}
  function updateLine(){q('.ws-pos').textContent=focusCell<0?'':('第 '+(focusCell%WIDTH+1)+' 列 · 第 '+(Math.floor(focusCell/WIDTH)+1)+' 行');}
  function panel(){
    const tabs=q('.ws-tabs'),tools=q('.ws-tools');tabs.replaceChildren();tools.replaceChildren();
    Object.entries(labels).forEach(([key,label])=>{
      const b=button(label,()=>{tab=key;panel();controls();draw();});b.setAttribute('aria-pressed',String(key===tab));tabs.append(b);
    });
    tools.dataset.tab=tab;
    const grid=document.createElement('div');grid.className='ws-options';tools.append(grid);
    if(tab==='route'){
      const legend=document.createElement('p');legend.textContent='从出生点开始，逐格点选或拖动到蓝门。';tools.prepend(legend);
      map.routes.forEach((route,n)=>{
        const b=button('路线 '+(n+1)+'　·　'+route.length+' 格',()=>{routeNo=n;panel();draw();});
        b.style.setProperty('--swatch',colours[n]);b.setAttribute('aria-pressed',String(n===routeNo));grid.append(b);
      });
      if(!readOnly){
        const mutate=fn=>{remember();fn();persist();panel();draw();controls();};
        grid.append(button('＋ 新增路线',()=>mutate(()=>{map.routes.push([]);routeNo=map.routes.length-1;}),{disabled:map.routes.length>=4}),
          button('重画这条路线',()=>mutate(()=>{map.routes[routeNo]=[];})),
          button('移除这条路线',()=>mutate(()=>{map.routes.splice(routeNo,1);routeNo=Math.max(0,routeNo-1);}),{disabled:map.routes.length<=1}));
      }
      return;
    }
    const values={style:STYLES,art:SURFACES,ground:GROUND,effect:EFFECTS}[tab];
    for(const [i,[key,val]] of Object.entries(values).entries()){
      const layer=tab;
      const label=layer==='art'&&map.style!==DEFAULT_STYLE?'地块 '+String(i+1).padStart(2,'0'):Array.isArray(val)?val[0]:val;
      const b=button('',()=>{
        if(layer==='style'){
          if(map.style!==key){remember();map.style=key;images={};persist();controls();draw();}
        }else selected[layer]=key;
        panel();
      },{disabled:readOnly});
      b.className='ws-card';b.setAttribute('aria-pressed',String(layer==='style'?map.style===key:selected[layer]===key));b.setAttribute('aria-label',label);
      if(layer==='art'&&images[key]){
        const tile=images[key].cloneNode();tile.getContext('2d').drawImage(images[key],0,0);b.append(tile);
      }else if(layer!=='art'){
        const img=document.createElement('img');img.alt='';img.draggable=false;
        img.src=layer==='style'?artPath(key,'preview'):artPath(layer,key);b.append(img);
      }
      const caption=document.createElement('span');caption.textContent=label;b.append(caption);
      b.draggable=layer!=='style'&&!readOnly;
      b.ondragstart=e=>{e.dataTransfer.setData('text/plain',layer+'/'+key);selected[layer]=key;};grid.append(b);
    }
    if(tab==='art'&&!readOnly)tools.append(button('旋转素材　'+(rot*90)+'°',()=>{rot=(rot+1)%4;panel();},{className:'ws-rotate'}));
  }
  function controls(){
    const bar=q('.ws-controls');bar.replaceChildren();
    if(!readOnly)bar.append(button('撤销',()=>transfer(history,future),{disabled:!history.length}),button('重做',()=>transfer(future,history),{disabled:!future.length}));
    bar.append(button(showMarks?'隐藏标记':'显示标记',()=>{showMarks=!showMarks;controls();draw();}),
      button(trailStart?'停止预演':'▶ 路线预演',()=>{
        if(trailStart)trailStart=0;
        else{try{validateMap(map);}catch(e){say(e.message);return;}trailStart=performance.now();}
        draw();
        controls();
      }));
  }
  function point(e){
    const b=canvas.getBoundingClientRect();
    return field.pick((e.clientX-b.left)*canvas.width/b.width,(e.clientY-b.top)*canvas.height/b.height);
  }
  function stroke(i){
    if(tab==='style'||i<0||readOnly||busy||!activeStroke||activeStroke.last===i)return;
    activeStroke.last=i;const c=map.cells[i];
    if(tab==='route'){
      const r=map.routes[routeNo];
      if(!['floor','road'].includes(c.ground)){say('路线只能经过可通行的地面');return;}
      if(!r.length){r.push(i);}
      else if(r.at(-1)===i)return;
      else if(r.length>1&&r.at(-2)===i)r.pop();
      else {
        const next=stepTo(map.cells,r.at(-1),i);
        if(!next.length||next.length+r.length>72){say('无法连通，请更换路线或修改地形');return;}
        r.push(...next);
      }
    }else if(tab==='art'){c.art=selected.art;c.rot=rot;}
    else if(tab==='ground'){c.ground=selected.ground;if(c.ground==='wall')c.effect='none';}
    else if(c.ground==='wall'){say('请先换成可使用效果的地形');return;}
    else c.effect=selected.effect;
    activeStroke.changed=true;focusCell=i;updateLine();draw();
  }
  function start(){activeStroke={last:-1,before:structuredClone(map),changed:false};}
  function finish(){if(activeStroke?.changed){history.push(activeStroke.before);if(history.length>80)history.shift();future.length=0;persist();controls();if(tab==='route')panel();}activeStroke=null;}
  canvas.onpointerdown=e=>{if(readOnly||tab==='style'||e.button!==0)return;e.preventDefault();canvas.focus();canvas.setPointerCapture(e.pointerId);start();stroke(point(e));};
  canvas.onpointermove=e=>{const i=point(e);focusCell=i;updateLine();if(activeStroke)stroke(i);else draw();};
  canvas.onpointerup=canvas.onpointercancel=canvas.onlostpointercapture=()=>finish();
  canvas.onpointerleave=()=>{if(!activeStroke){focusCell=-1;updateLine();draw();}};
  canvas.ondragover=e=>e.preventDefault();
  canvas.ondrop=e=>{e.preventDefault();if(readOnly)return;const [layer,key]=e.dataTransfer.getData('text/plain').split('/');
    const lib={art:SURFACES,ground:GROUND,effect:EFFECTS}[layer];if(!lib||!Object.hasOwn(lib,key))return;
    tab=layer;selected[layer]=key;start();stroke(point(e));finish();panel();
  };
  canvas.onkeydown=e=>{
    if(e.key===' '||e.key==='Enter'){e.preventDefault();if(!readOnly){start();stroke(Math.max(0,focusCell));finish();}return;}
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-WIDTH,ArrowDown:WIDTH}[e.key];
    if(delta){e.preventDefault();focusCell=Math.max(0,Math.min(WIDTH*HEIGHT-1,Math.max(0,focusCell)+delta));updateLine();draw();}
  };
  const foot=q('.ws-foot-actions'),head=q('.ws-head-actions');
  const exp=button('导出',()=>{try{
    const valid=validateMap(map);const url=URL.createObjectURL(new Blob([JSON.stringify(valid,null,2)],{type:'application/json'}));
    const a=document.createElement('a');a.href=url;a.download=valid.name+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }catch(e){say(e.message);}});
  if(document.fullscreenEnabled){const full=button('全屏',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen();}catch{say('当前设备使用铺满窗口模式');}});head.append(full);}
  head.append(exp);
  if(!readOnly){
    const file=document.createElement('input');file.type='file';file.accept='.json,application/json';file.hidden=true;
    file.onchange=async()=>{const f=file.files[0];if(!f)return;try{if(f.size>65536)throw Error('文件过大');const loaded=validateMap(JSON.parse(await f.text()));remember();map=loaded;name.value=map.name;routeNo=0;persist();panel();controls();draw();say('已导入地图');}catch(e){say('导入失败 · '+e.message);}file.value='';};
    head.append(button('导入',()=>file.click()),file);
  }
  if(options.close)head.append(button('关闭',options.close));
  if(options.apply&&!readOnly){
    async function submit(clear){
      if(busy)return;
      try{const m=clear?null:validateMap(map);busy=true;root.inert=true;say('房间正在同步地图…');await options.apply(m);}
      catch(e){say('应用失败 · '+(e.detail||e.message));}
      finally{busy=false;root.inert=false;}
    }
    if(options.current)foot.append(button('恢复官方地图',()=>submit(true)));
    foot.append(button('应用到好友房',()=>submit(false),{className:'ws-primary'}));
  }else if(!options.roomCode){
    const link=document.createElement('a');link.href='/v024/';link.className='ws-primary';link.textContent='进入游戏大厅';foot.append(link);
  }
  say(readOnly?'房间地图预览':options.roomCode?'房间 '+options.roomCode+'　·　应用后，队友将同步这张地图':'草稿已保存在此设备。在联合模拟的好友房中可应用这张地图。');
  const observer=new ResizeObserver(resize);
  for(const el of [root,q('.ws-header'),q('footer'),q('.ws-palette')])observer.observe(el);
  panel();controls();switchView(true);field.active(true);refreshArt();
  effectOverlays().then(entries=>{effectImages=entries;if(alive)draw();}).catch(()=>{});
  return ()=>{alive=false;observer.disconnect();field.destroy();};
}
