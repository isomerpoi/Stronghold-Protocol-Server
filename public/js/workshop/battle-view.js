import {stageForField} from '/client-shared/regions.js';
import { buildWorkshopStage, indexAt, position } from '/client-shared/workshop-map.js';
import { DEFAULT_VERSION, versionById } from '/client-shared/versions.js';
import { fitCamera, pickTile, tileQuad } from '../render/projection.js';
import { TILE_H } from '../render/style.js';
import { AREAS, classifyStage } from '../render/board3d/layout.js';

const FIELD={r0:9,r1:12,c0:2,c1:10};
const artFallback={hatch:'hatch',padReinf:'plateS',padEquip:'plateM',concrete:'concrete',goldSide:'steel'};
const routeColours=['#70f2d0','#ffcd71','#efa3e3','#83baff'];

function polygon(ctx,pts,fill,stroke,width=1) {
  ctx.beginPath();pts.forEach(({x,y},i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));ctx.closePath();
  if(fill){ctx.fillStyle=fill;ctx.fill();}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();}
}
function drawSurface(ctx,image,points,rot){
  const corners=[points[3],points[2],points[1],points[0]];
  const p=[0,1,2,3].map(i=>corners[(i+rot)%4]);
  // Two affine triangles share the projected diagonal, including on taller/deeper boards.
  ctx.save();polygon(ctx,[p[0],p[1],p[2]]);ctx.clip();
  ctx.transform(p[1].x-p[0].x,p[1].y-p[0].y,p[2].x-p[1].x,p[2].y-p[1].y,p[0].x,p[0].y);
  ctx.drawImage(image,0,0,1,1);ctx.restore();
  ctx.save();polygon(ctx,[p[0],p[2],p[3]]);ctx.clip();
  ctx.transform(p[2].x-p[3].x,p[2].y-p[3].y,p[3].x-p[0].x,p[3].y-p[0].y,p[0].x,p[0].y);
  ctx.drawImage(image,0,0,1,1);ctx.restore();
}
const cachedBase=new Map();
function loadBase(version){
  if (!cachedBase.has(version)){
    const dir=version===DEFAULT_VERSION?'':'/'+versionById(version).dir.replace(/\/$/,'');
    const dataRoot=version==='act3autochess@V3_1'?'/data':version==='act3autochess@V3_1F'?'/data':version==='act3autochess@V3_1U'?'/data':'/data';
    const table=async name=>{const r=await fetch(dataRoot+dir+'/'+name+'.json');if(!r.ok)throw Error('无法取得战场数据');return r.json();};
    const pending=Promise.all([table('stages'),table('config')]).then(([stages,cfg])=>{
      const mode=Object.entries(cfg.modes).find(([k,m])=>!k.includes('training')&&m.stages?.length);
      return stageForField(stages[mode[1].stages[0]],0);
    }).catch(err=>{cachedBase.delete(version);throw err;});
    cachedBase.set(version,pending);
  }
  return cachedBase.get(version);
}

export function battleView(layer,overlay,getState,options) {
  const ctx=overlay.getContext('2d'), version=options.version||'act3autochess@V3_1';
  let cam=fitCamera({r0:8.6,r1:12.2,c0:1.7,c1:10.3},{width:overlay.width,height:overlay.height},{margin:.25,headroom:.7});
  let base,board,grid,stage,signature='',revision=0,dead=false,on=false,raf=0,lastTime=0,needsPaint=true,started=false;
  const height=(r,c)=>grid?.[r]?.[c]?.h||0;
  function sync(map){
    if(!base)return;
    const sig=JSON.stringify([map.style,map.cells,map.routes.map(r=>[r[0],r.at(-1)])]);
    if(sig===signature)return;
    signature=sig;stage=buildWorkshopStage(map,base,'workshop-preview-'+(++revision));
    grid=classifyStage(stage,AREAS.normal);
    if(board)board.setStage(stage);
    needsPaint=true;
  }
  function fallback(images,effectImages){
    const W=overlay.width,H=overlay.height,grad=ctx.createLinearGradient(0,0,0,H);
    grad.addColorStop(0,'#1e2e35');grad.addColorStop(1,'#10191e');ctx.fillStyle=grad;ctx.fillRect(0,0,W,H);
    if(!grid)return;
    for(let r=grid.length-1;r>=0;r--)for(const tile of grid[r]){
      if(!tile.drawn)continue;
      const {c,h}=tile,q=tileQuad(cam,r,c,h,.012),foot=tileQuad(cam,r,c,-.35,.012);
      polygon(ctx,[q[0],q[1],foot[1],foot[0]],tile.glyph==='h'?'#806b43':'#354149');
      polygon(ctx,[q[1],q[2],foot[2],foot[1]],'#344048');polygon(ctx,[q[0],q[3],foot[3],foot[0]],'#455251');
      polygon(ctx,q,'#596462');
      const img=images[tile.surf]||images[artFallback[tile.surf]]||images.concrete;
      if(img)drawSurface(ctx,img,q,(tile.rot||0)/90);
      if (!tile.content)polygon(ctx,q,'#29323770');
      const i=indexAt(r,c),effect=i<0?null:getState().map.cells[i]?.effect;
      if(effectImages[effect])drawSurface(ctx,effectImages[effect],q,0);
      const gate=tile.glyph==='S'?'#ff6458':tile.glyph==='E'?'#4dd8ff':null;
      if(gate){
        const top=tileQuad(cam,r,c,h+.55,.09),bottom=tileQuad(cam,r,c,h,.09);
        polygon(ctx,bottom,gate+'30',gate,2);polygon(ctx,top,gate+'18',gate,2);
        for(let j=0;j<4;j++){ctx.beginPath();ctx.moveTo(top[j].x,top[j].y);ctx.lineTo(bottom[j].x,bottom[j].y);ctx.stroke();}
      }
    }
  }
  function render(t=performance.now()){
    if(!on||dead)return;
    const {map,images,effectImages,marks,focus,tab,trail,selectedRoute}=getState();
    if(needsPaint)sync(map);
    ctx.clearRect(0,0,overlay.width,overlay.height);
    if(board && stage && !board.lost) {
      board.render(cam,t/1000);layer.hidden=false;
      const style=map.style||'metal';
      overlay.dataset.material=style==='metal'||(board.workshopStyle===style&&board.workshopTextures?.length)?style:'loading';
      overlay.dataset.scenery=board.workshopScenery?board.workshopStyle:'base';
    } else {layer.hidden=true;fallback(images,effectImages);}
    const screen=(i,z=.035)=>{const [r,c]=position(i);return cam.project(c,r,height(r,c)+z);};
    for (const [i,c] of map.cells.entries()){
      const [r,col]=position(i),h=height(r,col),q=tileQuad(cam,r,col,h+.013,.025);
      if(tab==='ground'){
        const tint={road:'#6ee7ac',high:'#ffc767',floor:'#80a9bd',wall:'#a29b98'}[c.ground];
        polygon(ctx,q,tint+'25',tint,1.5);
      }else if(marks)polygon(ctx,q,null,'#b8ffec42',1);
      if(i===focus)polygon(ctx,q,'#adffde40','#d1ffed',2.7);
    }
    if(marks||trail||tab==='route')map.routes.forEach((line,n)=>{
      if(!line.length)return;
      const pts=line.map(i=>screen(i));ctx.save();ctx.strokeStyle=routeColours[n];ctx.lineWidth=tab==='route'&&selectedRoute===n?4:2;
      ctx.setLineDash([7,7]);ctx.beginPath();pts.forEach((p,i)=>i?ctx.lineTo(p.x,p.y):ctx.moveTo(p.x,p.y));ctx.stroke();
      if(trail&&pts.length>1){
        const at=Math.max(0,(t-trail)/390)%(pts.length-1),j=Math.floor(at),f=at-j,p=pts[j],q=pts[j+1];
        ctx.fillStyle='#fff';ctx.shadowBlur=10;ctx.shadowColor=routeColours[n];ctx.beginPath();ctx.arc(p.x+(q.x-p.x)*f,p.y+(q.y-p.y)*f,6,0,Math.PI*2);ctx.fill();
      }
      ctx.restore();
    });
    needsPaint=false;
  }
  async function load(){
    try{base=await loadBase(version);if(dead)return;needsPaint=true;render();}
    catch {if(!dead)options.failed?.();return;}
    try{
      const [{loadThree,loadBoardPack},{BoardScene},{assets}]=await Promise.all([import('../render/board3d/load.js'),import('../render/board3d/scene.js'),import('../assets.js')]);
      const [T,pack]=await Promise.all([loadThree(),loadBoardPack(assets)]);
      if(dead||!T||!pack)return;
      board=new BoardScene(T,pack,{canvas:layer,antialias:true,shadows:true,environment:true});
      board.setArea(AREAS.normal);board.setFocus(FIELD);board.resize(overlay.width,overlay.height,1);
      if(stage)board.setStage(stage);
      needsPaint=true;render();overlay.dataset.renderer=board.lost?'projected':'webgl';
    }catch{board?.destroy();board=null;needsPaint=true;}
  }
  function tick(t){
    if(dead||!on)return;
    if(document.visibilityState!=='hidden'&&(needsPaint||((board||getState().trail)&&t-lastTime>40))){
      lastTime=t;render(t);
    }
    raf=requestAnimationFrame(tick);
  }
  return {
    resize(w,h,padding,tilt){
      if(overlay.width!==w||overlay.height!==h){overlay.width=w;overlay.height=h;board?.resize(w,h,1);}
      cam=fitCamera(FIELD,{width:w,height:h,padding},{margin:.22,headroom:.72,tilt});
      needsPaint=true;
    },
    active(value){on=value;cancelAnimationFrame(raf);layer.hidden=true;if(!on)return;
      if(!started){started=true;overlay.dataset.renderer='projected';load();}
      needsPaint=true;render();raf=requestAnimationFrame(tick);
    },
    draw(){needsPaint=true;},
    pick(x,y){const hit=pickTile(cam,x,y,height,[TILE_H.wall,TILE_H.forbid,0]);return hit?indexAt(hit.row,hit.col):-1;},
    destroy(){dead=true;cancelAnimationFrame(raf);board?.destroy();},
  };
}

