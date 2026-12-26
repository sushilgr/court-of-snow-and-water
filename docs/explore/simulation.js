// Geometry, animation and level data are shared between the graphics backends.
import {fetchBytes,uncompress} from './assets.js';

export async function images(packed,count){
 const index=new Uint32Array(packed.buffer,packed.byteOffset,count);
 const table=[];
 let pos=4*count;
 for(const bytes of index){
  const end=pos+bytes;
  if(!bytes||end>packed.byteLength)throw Error('Texture library');
  table.push(packed.subarray(pos,end));pos=end;
 }
 if(pos!==packed.byteLength)throw Error('Texture count');
 return table;
}
export function bitmap(bytes){
 return createImageBitmap(new Blob([bytes],{type:'image/webp'}),{colorSpaceConversion:'none'});
}

export function decodeFlow(data,wasm){
 const h=new Uint32Array(data.buffer,0,8);
 const [tag,v,n,vc,fc,num,first,layer]=h;
 if(tag!==0x41515541||v!==2||n+first>128||vc>3000000||fc>5000000||layer+num>60)throw Error('Invalid FLIP data');
 const bin=new WebAssembly.Instance(wasm,{math:Math}).exports;
 const a=bin.start(),b=(a+data.length+15)&~15,c=b+vc*12;
 const bytes=c+6*fc;
 if(bytes>bin.memory.buffer.byteLength)bin.memory.grow(Math.ceil((bytes-bin.memory.buffer.byteLength)/65536));
 new Uint8Array(bin.memory.buffer,a,data.length).set(data);
 if(bin.fluid(a,data.length,b,c)!==0)throw Error('Incomplete FLIP frame');
 const table=new Uint32Array(data.buffer,32,5*n);
 const surface=new Uint8Array(bin.memory.buffer,b,12*vc),index=new Uint8Array(bin.memory.buffer,c,6*fc);
 const impacts=data.subarray(data.length-98304*num);
 return {n,first,layer,num,surface,index,table,impacts};
}
async function extended(url,wasm){
 if(typeof Worker!=='undefined'){
  let worker;
  try{
   worker=new Worker(new URL('streams.js?v=2',import.meta.url),{type:'module'});
   return await new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>data.error?reject(Error(data.error)):resolve(data);
    worker.onerror=reject;
    worker.postMessage({url,wasm});
   });
  }catch(e){
   if(e.message?.includes('Network'))throw e;
  }finally{worker?.terminate()}
 }
 return decodeFlow(await uncompress(await fetchBytes(url)),wasm);
}
export async function waterData(get,wasm,compact,upload){
 // The Velvet FLIP cache uses the same packed layout at both resolutions.
 const name=compact?'assets/stream':'assets/spring';
 const frames=[],seq=new Int32Array(4);
 function ingest(batch){
  const {first,table,n}=batch;
  const buffers=upload(batch);
  for(let i=0;i<n;i++){
   const k=5*i;
   frames[first+i]={...buffers,index:table[k+2],count:table[k+3],base:table[k],beads:table[k]+table[k+1],total:table[k+4]};
  }
 }
 ingest(decodeFlow(await uncompress(await get(name+'.gz?v=2')),wasm));
 let draws=0,visible=true,more,mask=0;
 function prefetch(){
  if(!more)more=navigator.connection?.saveData?Promise.resolve(false):
    extended(name+'-long.gz?v=2',wasm).then(data=>{ingest(data);return true}).catch(()=>false);
  return more;
 }
 function update(camera){
  const t=camera[3]*24;
  const full=frames.length===128;
  const count=full?120:24;
  const phase=t%count,prev=Math.floor(phase);
  seq[0]=prev;seq[1]=(prev+1)%count;
  const start=full&&phase<8;
  if(start){seq[2]=120+prev;seq[3]=Math.min(127,121+prev)}
  draws=start?4:2;
  const b=Math.min(1,phase/8);
  camera[20]=phase-prev;camera[21]=start?1-b*b*(3-2*b):0;
  const f=camera[20],tail=camera[21];
  const taps=(f<.9995?1:0)|(f>.0005?2:0);
  mask=(tail<.9995?taps:0)|(tail>.0005?taps<<2:0);
  camera[22]=phase*.5;camera[23]=count*.5;
  visible=(-camera[0]*camera[12]+(1.95-camera[1])*camera[13]+(4.8-camera[2])*camera[14])>-2.6;
 }
 return {update,prefetch,span:()=>frames.length,get more(){return prefetch()},
   get count(){return visible?draws:0}, at:i=>(mask&(1<<i))?frames[seq[i]]:null};
}

export function autumn(data){
 const [nv,ni,n,frames]=new Uint32Array(data.buffer,0,4);
 const at=16+8*nv;
 const view=new Int16Array(data.buffer,(at+2*ni+3)&~3);
 const values=new Float32Array(n*12);
 function update(camera){
  const time=(camera[3]*24)%frames;
  const f=Math.floor(time),d=time-f,j=(f+1)%frames;
  let active=0;
  if(camera[17]<.001)return active;
  for(let k=0;k<n;k++){
   const base=11*k*frames;
   const weight=base+9*frames;
   const w=((1-d)*view[weight+f]+d*view[weight+j])/255;
   if(w<.05)continue;
   const data=view[weight+frames];
   const size=(data%4096)/16000;
   const i=active*12;
   for(let lane=0;lane<9;lane++){
    const u=base+lane*frames;
    values[i+lane+Math.floor(lane/3)]=((1-d)*view[u+f]+d*view[u+j])/(lane<3?2048:8192);
   }
   values[i+3]=size*Math.sqrt(w);values[i+7]=Math.floor(data/4096);values[i+11]=k;
   active++;
  }
  return active;
 }
 return {values,ni,vertices:data.subarray(16,at),indices:data.subarray(at,at+ni*2),update};
}
