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
 condition(surface,index,table);
 return {n,first,layer,num,surface,index,table,impacts};
}
async function extended(url,wasm){
 if(typeof Worker!=='undefined'){
  let worker;
  try{
   worker=new Worker(new URL('streams.js?v=4',import.meta.url),{type:'module'});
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
 const frames=[],seq=new Int32Array(8);
 let showedPreview=false,arrival=-1e5;
 function ingest(batch){
  const {first,table,n}=batch;
  const buffers=upload(batch);
  if(first&&showedPreview)arrival=performance.now();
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
 function bracket(t,count,overlap,slot){
  const phase=(t%count+count)%count;
  const prev=Math.floor(phase);
  seq[slot]=prev;
  // At the end of the clip, 119 must interpolate towards 120, not 0.
  seq[slot+1]=prev+1;
  const b=Math.min(1,phase/(overlap-1));
  const tail=1-b*b*(3-2*b),f=phase-prev;
  if(tail>0){seq[slot+2]=count+prev;seq[slot+3]=count+prev+1}
  const taps=(f<.9995?1:0)|(f>.0005?2:0);
  mask|=((tail<.9995?taps:0)|(tail>.0005?taps<<2:0))<<slot;
  return [f,tail,phase*.5];
 }
 function update(camera,integrate=false){
  const t=camera[3]*24;
  const full=frames.length===128;
  const count=full?120:20;
  mask=0;
  const [f,tail,wave]=bracket(t,count,full?8:4,0);
  draws=tail>0?4:2;
  camera[20]=f;camera[21]=tail;camera[22]=wave;camera[23]=count*.5;
  if(integrate){
   // Keep the short loop visible during the streaming handoff, even
   // when it arrives mid-shot. Both clocks remain tied to scene time.
   if(!full)showedPreview=true;
   const ramp=full?Math.min(1,(performance.now()-arrival)/315):1;
   const fade=1-ramp*ramp*(3-2*ramp);
   camera[55]=fade;
   if(fade>0){
    const [from,overlap,small]=bracket(t,20,4,4);
    draws=overlap>0?8:6;
    camera[59]=from;camera[63]=overlap;camera[67]=small;
   }
  }
  // A conservative sphere around the entire jet, outer basin and spray.
  // Skip the multi-sampled water target when the viewer looks away.
  const x=-camera[0],y=1.50-camera[1],z=4.8-camera[2];
  const eye=k=>x*camera[k]+y*camera[k+1]+z*camera[k+2];
  const forward=eye(12),radius=2.33;
  const inPlane=k=>Math.abs(eye(k))<=forward*camera[k+3]+radius*Math.hypot(1,camera[k+3]);
  visible=forward>-radius&&inPlane(4)&&inPlane(8);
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

// Relax velocity outliers using the one-ring on each FLIP mesh. No
// correspondence is assumed across frames, and spray remains ballistic.
export function condition(surface,index,table){
 const vid=new Int16Array(surface.buffer,surface.byteOffset,surface.byteLength/2);
 const tri=new Uint16Array(index.buffer,index.byteOffset,index.byteLength/2);
 const stride=7,accum=new Float32Array(23552*stride);
 for(let h=0;h<table.length;h+=5){
  const start=table[h],size=table[h+1];
  const b=table[h+2],end=b+table[h+3];
  const a=start*6,c=start*12;
  if(size>23552||end>tri.length||a+size*6>vid.length)throw Error('Surface bounds');
  accum.fill(0,0,size*stride);
  for(let i=b;i<end;i+=3){
   for(let k=0;k<3;k++){
    const u=tri[i+k],v=tri[i+(k+1)%3];
    const m=u*stride,n=v*stride,l=a+u*6,r=a+v*6,j=c+u*12+8,f=c+v*12+8;
    const x=vid[r]-vid[l],y=vid[r+1]-vid[l+1],z=vid[r+2]-vid[l+2];
    const dx=surface[f]-surface[j],dy=surface[f+1]-surface[j+1],dz=surface[f+2]-surface[j+2];
    const d=1/(9216+x*x+y*y+z*z);
    accum[m]+=d;accum[n]+=d;
    accum[m+1]+=d*x;accum[n+1]-=d*x;
    accum[m+2]+=d*y;accum[n+2]-=d*y;
    accum[m+3]+=d*z;accum[n+3]-=d*z;
    accum[m+4]+=d*dx;accum[n+4]-=d*dx;
    accum[m+5]+=d*dy;accum[n+5]-=d*dy;
    accum[m+6]+=d*dz;accum[n+6]-=d*dz;
   }
  }
  for(let i=0;i<size;i++){
   const m=i*stride,l=a+i*6,j=c+i*12+8;
   const w=accum[m];
   if(!w)continue;
   // Limit the positional step to half the original 11.5 mm separation.
   const x=accum[m+1],y=accum[m+2],z=accum[m+3];
   const k=Math.min(.47/w,23.5/Math.sqrt(x*x+y*y+z*z+1.e-15));
   vid[l]+=Math.round(x*k);
   vid[l+1]+=Math.round(y*k);
   vid[l+2]+=Math.round(z*k);
   for(let q=0;q<3;q++){
    const change=Math.max(-4,Math.min(4,Math.round(.43*accum[m+4+q]/w)));
    surface[j+q]+=change;
   }
  }
 }
}
