const mapUrl=p=>new URL(p,import.meta.url);

export async function fetchBytes(path,onBytes){
 const r=await fetch(mapUrl(path));
 if(!r.ok)throw Error(path+' • '+r.status);
 if(!r.body||!onBytes)return new Uint8Array(await r.arrayBuffer());
 const chunks=[],reader=r.body.getReader();let n=0;
 while(true){const row=await reader.read();if(row.done)break;
  n+=row.value.byteLength;chunks.push(row.value);onBytes(row.value.byteLength);}
 const data=new Uint8Array(n);let i=0;
 for(let chunk of chunks){data.set(chunk,i);i+=chunk.byteLength;}
 return data;
}
export async function uncompress(bytes){
 if(bytes[0]!==31||bytes[1]!==139)return bytes;
 const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
 return new Uint8Array(await new Response(stream).arrayBuffer());
}
