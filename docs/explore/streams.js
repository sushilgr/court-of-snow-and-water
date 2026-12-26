import {fetchBytes,uncompress} from './assets.js';
import {decodeFlow} from './simulation.js?v=4';
self.onmessage=async({data:{url,wasm}})=>{
 try{
  const binary=await uncompress(await fetchBytes(url));
  const batch=decodeFlow(binary,wasm);
  // A WebAssembly heap cannot be transferred. Consolidate each stream once.
  for(const name of ['table','impacts','surface','index'])batch[name]=batch[name].slice();
  self.postMessage(batch,[batch.surface.buffer,batch.index.buffer,batch.table.buffer,batch.impacts.buffer]);
 }catch{self.postMessage({error:'Network or animation data unavailable'})}
};
