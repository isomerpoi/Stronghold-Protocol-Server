import { mountEditor } from './editor.js';

export async function openWorkshop(room,host,net) {
  if(document.querySelector('.ws-dialog')) return;
  if (!document.querySelector('link[data-workshop]')) {
    const css=document.createElement('link'); css.rel='stylesheet'; css.href='/js/workshop/editor.css'; css.dataset.workshop=''; document.head.append(css);
  }
  const dialog=document.createElement('dialog');
  dialog.className='ws-dialog'; document.body.append(dialog); dialog.showModal();
  const close=()=>{if(dialog.open)dialog.close();};
  let cleanup;
  dialog.addEventListener('close',()=>{ cleanup?.(); dialog.remove(); },{once:true});
  try {
    let current=null;
    const field=room.content?.plugins?.find(p=>/^field-[0-9a-f]{18}$/.test(p.id));
    if (!host && !field) { close(); throw Error('房主尚未应用自制地图'); }
    if (field) {
      const response=await fetch(`/cs/${room.content.cs.slice(0,16)}/data/stages.json`);
      if (!response.ok) throw Error('无法读取房间地图');
      current=(await response.json())['stage_x_'+field.id.replaceAll('-','_')+'_board']?.workshop;
      if (!current) throw Error('找不到房间地图');
    }
    if (!dialog.open) return;
    cleanup=await mountEditor(dialog,{current,version:room.version||'act2autochess',roomCode:room.code,readOnly:!host,close,apply:async map=>{
      await net.request('room.workshop',{map}); close();
    }});
  } catch(err) { close(); throw err; }
}

