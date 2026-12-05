import { cdnResource } from '/js/resources/cdn.js';
import { CACHE_NAME, absoluteUrl, indexUrl, checkAbort } from '/js/resources/common.js';
import { resourceStep } from '/js/resources/async.js';

// User-started prefetch only. CDN transport verifies size and SHA256 before saving.
export async function cacheOnlineResources(manifest, { signal, onProgress=()=>{} }={}) {
  const controller=new AbortController();signal=signal?AbortSignal.any([signal,controller.signal]):controller.signal;
  const cache=await caches.open(CACHE_NAME),hashes={};const failures=new Map();let count=0,failed=0,pending=0,flushing=Promise.resolve();
  let lastReport=0;const report=()=>{if(performance.now()-lastReport>=150||count+failed===manifest.files.length){lastReport=performance.now();onProgress({count,failed});}};
  const flush=()=>{const body=JSON.stringify({version:1,manifest:manifest.version,files:{...hashes}});return flushing=flushing.then(()=>resourceStep(()=>cache.put(indexUrl(),new Response(body,{headers:{'Content-Type':'application/json'}})),{signal,timeoutMs:15000,label:'保存预载进度'}));};
  const process=async file=>{
    checkAbort(signal);const key=absoluteUrl(file.url);
    const hit=await resourceStep(()=>cache.match(key),{signal,timeoutMs:15000,label:'检查已缓存资源'});
    if(hit?.headers.get('X-SP-Resource-Hash')!==file.hash||Number(hit?.headers.get('Content-Length'))!==file.size){
      try {
        const response=await resourceStep(s=>cdnResource(file.url,{signal:s}),{signal,timeoutMs:150000,label:'下载在线资源'});
        checkAbort(signal);
        if(response.headers.get('X-SP-Resource-Hash')!==file.hash||Number(response.headers.get('Content-Length'))!==file.size)throw Error('资源清单不匹配');
        await resourceStep(()=>cache.put(key,response),{signal,timeoutMs:15000,label:'保存在线资源'});
      } catch(err) {checkAbort(signal);if(err?.name==='QuotaExceededError')throw err;failures.set(file.url,{url:file.url,message:err?.message||String(err)});failed=failures.size;report();return;}
    }
    failures.delete(file.url);failed=failures.size;hashes[key]=file.hash;count++;report();if(++pending>=64){pending=0;await flush();}
  };
  const lanes=async(files,n)=>{let next=0;await Promise.all(Array.from({length:n},async()=>{for(let i=next++;i<files.length;i=next++)await process(files[i]);}));};
  const jobs=[lanes(manifest.files.filter(f=>f.size<4*1024*1024),8),lanes(manifest.files.filter(f=>f.size>=4*1024*1024),1)].map(p=>p.catch(e=>{controller.abort(e);throw e;}));
  const results=await Promise.allSettled(jobs);const error=results.find(r=>r.status==='rejected');if(error)throw error.reason;
  if(failures.size){const urls=new Set(failures.keys());await lanes(manifest.files.filter(f=>urls.has(f.url)),1);}
  await flush();report();
  checkAbort(signal);return {count,failed,errors:[...failures.values()],complete:count===manifest.files.length&&failed===0};
}
