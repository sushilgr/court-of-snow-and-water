import {openGrove} from './orchard.js?v=4';
import {fall} from './wind.js?v=4';
import {spring} from './water.js?v=4';
// WebGPU renderer. The player runs entirely from this directory.
import {fetchBytes,uncompress} from './assets.js';
import {images,bitmap} from './simulation.js?v=4';
const U=globalThis.GPUTextureUsage, B=globalThis.GPUBufferUsage;
export async function moduleCheck(mod,label){
 const report=await mod.getCompilationInfo();
 const errors=report.messages.filter(m=>m.type==='error');
 if(errors.length)throw Error(label+' '+errors.map(m=>m.lineNum+' '+m.message).join(' | '));
}
function binding(binding,resource){return {binding,resource}}
export function group(device,pipeline,entries){
 return device.createBindGroup({layout:pipeline.getBindGroupLayout(0),entries:entries.map(([key,value])=>binding(key,value))});
}
function useRoom(wasm,n){
 const pages=Math.ceil((n-wasm.memory.buffer.byteLength)/65536);
 if(pages>0)wasm.memory.grow(pages);
}
const imports={math:Math};
export function simulation(module,route,patches,meter,outer=null){
 const bin=new WebAssembly.Instance(module,imports).exports;
 const start=bin.start(),offset=(start+route.length+15)&~15;
 const lens=offset+patches.byteLength;
 if(meter.byteLength%192!==0||meter.byteLength>196608)throw Error('Lens calibration data');
 const plot=lens+meter.byteLength;
 const size=outer?outer.byteLength:0;
 useRoom(bin,plot+size);
 if(outer)new Uint8Array(bin.memory.buffer,plot,size).set(outer);
 new Uint8Array(bin.memory.buffer,lens,meter.byteLength).set(meter);
 new Uint8Array(bin.memory.buffer,start,route.length).set(route);
 new Uint8Array(bin.memory.buffer,offset,patches.byteLength).set(patches);
 const index=bin.load(start,route.length);
 if(!index)throw Error('Missing walk data');
 const count=patches.byteLength/32;
 const uniforms=new Float32Array(bin.memory.buffer,index,88);
 const visible=new Uint32Array(bin.memory.buffer,bin.batches(),2*Math.max(count,size/32));
 return {bin,uniforms,visible,cullGrove:(x,y)=>bin.cull(plot,size/32,x,y),cull:(x,y)=>{bin.lens(lens,meter.byteLength/192);return bin.cull(offset,count,x,y)}};
}
export async function unpack(bytes,module,makeBuffer,scale=1250){
 const data=await uncompress(bytes);
 const h=new Uint32Array(data.buffer,0,10);
 if(h[0]!==0x45524941||h[1]!==3)throw Error('Invalid environment data');
 const [, ,vertices,indices,chunks,pages,dim]=h;
 if(vertices>5500000||indices>20000000||chunks>6000||h[7]!==scale||pages>24||dim>4096)throw Error('Unsupported scene size');
 const bin=new WebAssembly.Instance(module,imports).exports;
 const start=bin.start(), v=(start+data.length+15)&~15, i=v+16*vertices;
 useRoom(bin,i+4*indices);
 new Uint8Array(bin.memory.buffer,start,data.length).set(data);
 const code=bin.decode(start,data.length,v,i);
 if(code!==0)throw Error('Mesh decode '+code);
 const patches=data.slice(40,40+chunks*32);
 return {patches,pages,dim,vertices,indices,vb:makeBuffer(new Uint8Array(bin.memory.buffer,v,16*vertices),'vertex'),ib:makeBuffer(new Uint8Array(bin.memory.buffer,i,4*indices),'index')};
}
export function dataBuffer(device,bytes,usage,label){
 const buffer=device.createBuffer({label,size:(bytes.byteLength+3)&~3,usage,mappedAtCreation:true});
 new Uint8Array(buffer.getMappedRange()).set(bytes);buffer.unmap();return buffer;
}
function mipMaker(device){
 const mod=device.createShaderModule({label:'Radiance mipmaps',code:
 'struct V {@builtin(position)p:vec4f,@location(0)uv:vec2f,} '+
 '@vertex fn vs(@builtin(vertex_index)i:u32)->V{let uv=vec2f(f32((i<<1)&2u),f32(i&2u)); return V(vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),0.,1.),uv);} '+
 '@group(0) @binding(0) var t:texture_2d<f32>; @group(0) @binding(1) var s:sampler; '+
 '@fragment fn fs(a:V)->@location(0)vec4f{return textureSampleLevel(t,s,a.uv,0.);}'});
 const pip=device.createRenderPipeline({label:'Mip pyramid',layout:'auto',vertex:{module:mod,entryPoint:'vs'},fragment:{module:mod,entryPoint:'fs',targets:[{format:'rgba8unorm'}]}});
 const sampler=device.createSampler({magFilter:'linear',minFilter:'linear'});
 return function build(tex,layers,levels){
  const enc=device.createCommandEncoder();
  for(let k=0;k<layers;k++){
   let prev;
   for(let i=0;i<levels;i++){
    const view=tex.createView({dimension:'2d',baseMipLevel:i,mipLevelCount:1,baseArrayLayer:k,arrayLayerCount:1});
    if(i){
     const pass=enc.beginRenderPass({colorAttachments:[{view,loadOp:'clear',storeOp:'store'}]});
     pass.setPipeline(pip);pass.setBindGroup(0,group(device,pip,[[0,prev],[1,sampler]]));pass.draw(3);pass.end();
    }
    prev=view;
   }
  }
  device.queue.submit([enc.finish()]);
 };
}
export async function create(canvas,{onProgress=()=>{},onFault=()=>{},compact=false,samples=1,measure=false}={}){
 if(!navigator.gpu)throw Error('WebGPU unavailable');
 let adapter,device;
 try{adapter=await navigator.gpu.requestAdapter({powerPreference:'high-performance'})}
 catch{throw Error('WebGPU adapter unavailable')}
 if(!adapter)throw Error('No WebGPU adapter');
 const stamp=measure&&adapter.features.has('timestamp-query');
 try{device=await adapter.requestDevice({requiredFeatures:stamp?['timestamp-query']:[]})}
 catch{throw Error('WebGPU requestDevice failed')}
 device.addEventListener('uncapturederror',e=>{console.error(e.error.message);onFault(e.error.message)});
 device.lost.then(info=>{if(info.reason!=='destroyed')onFault('GPU connection lost')});
 device.pushErrorScope('validation');
 const ctx=canvas.getContext('webgpu');
 if(!ctx){device.destroy();throw Error('WebGPU unavailable')}
 const swap=navigator.gpu.getPreferredCanvasFormat();
 ctx.configure({device,format:swap,alphaMode:'opaque',colorSpace:'srgb'});
 const width=compact?1536:3072,levels=compact?5:6;
 const format='rgba8unorm',depthFormat='depth24plus';
 const texUsage=U.TEXTURE_BINDING|U.COPY_DST|U.RENDER_ATTACHMENT;
 let total=0;
 const get=p=>fetchBytes(p,n=>{total+=n;onProgress(total)});
 const sampler=device.createSampler({label:'Trilinear',magFilter:'linear',minFilter:'linear',mipmapFilter:'linear'});
 const uniforms=device.createBuffer({size:352,usage:B.UNIFORM|B.COPY_DST});
 const frame={buffer:uniforms};
 const lut=device.createTexture({label:'Resolve display transform',dimension:'3d',size:[16,16,16],format,usage:U.TEXTURE_BINDING|U.COPY_DST});
 const gridSize=[107,55,127];
 const lightGrid=device.createTexture({label:'Court reflected light',dimension:'3d',size:gridSize,format,usage:U.TEXTURE_BINDING|U.COPY_DST});
 const pages=7;
 const field=device.createTexture({label:'Light charts',size:[width,width,pages],format,usage:texUsage,mipLevelCount:levels});
 const lighting=compact?get('assets/arcade.bin').then(data=>images(data,7)):null;
 const panorama=compact?get('assets/sierras.bin').then(data=>images(data,6)):null;
 async function photo(name,tex=null,k=0){
  const bytes=compact?(tex?(await lighting)[k]:(await panorama)[k]):await get('assets/'+name+'.webp'+(tex?'':'?v=2'));
  const img=await bitmap(bytes);
  if(!tex)k=0;
  if(!tex)tex=device.createTexture({label:name,size:[img.width,img.height],format,usage:texUsage});
  device.queue.copyExternalImageToTexture({source:img},{texture:tex,origin:[0,0,k]},[img.width,img.height]);
  img.close();
  return tex;
 }
 const mip=mipMaker(device);
 const tiles=device.createTexture({label:'Copernicus • glaze, jacquard, plaster and patina',size:[512,512,9],format,usage:texUsage,mipLevelCount:8});
 const wrap=device.createSampler({addressModeU:'repeat',addressModeV:'repeat',magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',maxAnisotropy:2});
 const detailReady=(async()=>{
   const lib=await get('assets/kiln.bin');
   const table=new Uint32Array(lib.buffer,0,9);let offset=36;
   for(let k=0;k<9;k++){
    const end=offset+table[k];
    const image=await createImageBitmap(new Blob([lib.subarray(offset,end)],{type:'image/webp'}),{colorSpaceConversion:'none'});
    device.queue.copyExternalImageToTexture({source:image},{texture:tiles,origin:[0,0,k]},[512,512]);image.close();offset=end;
   }
   mip(tiles,9,8);
 })();
 const shaderPromise=(async()=>{
  const code=new TextDecoder().decode(await get('day.wgsl?v=4'));
  const module=device.createShaderModule({label:'Aire',code});await moduleCheck(module,'Daylight');
  function pipeline(label,vs,fs,buffers=[],depth=true){
   return device.createRenderPipelineAsync({label,layout:'auto',vertex:{module,entryPoint:vs,buffers},
    fragment:{module,entryPoint:fs,constants:depth?{}:{multisampled:samples>1},targets:[{format:depth?format:swap}]},
    depthStencil:depth?{format:depthFormat,depthWriteEnabled:vs==='courtVS',depthCompare:vs==='courtVS'?'less':'less-equal'}:undefined,
    multisample:{count:depth?samples:1},primitive:{topology:'triangle-list',cullMode:'none'}});
  }
  return Promise.all([pipeline('Court','courtVS','courtFS',[{arrayStride:16,attributes:[{shaderLocation:0,offset:0,format:'sint16x4'},{shaderLocation:1,offset:8,format:'unorm8x4'},{shaderLocation:2,offset:12,format:'unorm16x2'}]}]),pipeline('Valley','horizonVS','skyFS',[{arrayStride:4,attributes:[{format:'uint32',offset:0,shaderLocation:0}]}]),pipeline('Grade','fullVS','printFS',[],false)]);
 })();
 const wasm=WebAssembly.compile(await get('court.wasm'));
 const meshPromise=(async()=>unpack(await get(compact?'assets/court-lite.gz':'assets/court.gz'),await wasm,(bytes,kind)=>dataBuffer(device,bytes,kind==='index'?B.INDEX:B.VERTEX,kind)))();
 const airPromise=fall(device,frame,sampler,samples,get);
 const waterPromise=wasm.then(module=>spring(device,frame,sampler,module,get,samples,compact));
 const groveReady=compact||samples===1?null:openGrove(device,frame,sampler,get,wasm,samples);
 const reliefPromise=get(groveReady?'assets/ridge.bin':'assets/relief.bin');
 const skyPromise=Promise.all(Array.from({length:6},(_,i)=>photo('range-'+i,null,i)));
 const charts=(async()=>{for(let n=0;n<pages;n+=2){
  await Promise.all(Array.from({length:Math.min(2,pages-n)},(_,i)=>photo('light-'+(n+i),field,n+i)));
 }mip(field,pages,levels);})();
 const [[pip,sky,output],route,module,lookup,mesh,range,water,air,meter,grove,probes]=await Promise.all([shaderPromise,get('assets/path.bin'),wasm,get('assets/sun.lut'),meshPromise,skyPromise,waterPromise,airPromise,get('assets/lens.bin'),groveReady,get('assets/lightfield.gz').then(uncompress),charts,detailReady]);
 if(mesh.pages!==pages)throw Error('Material library mismatch');
 if(probes.length!==107*55*127*4)throw Error('Light volume dimensions');
 device.queue.writeTexture({texture:lightGrid},probes,{bytesPerRow:107*4,rowsPerImage:55},gridSize);
 device.queue.writeTexture({texture:lut},lookup,{bytesPerRow:64,rowsPerImage:16},[16,16,16]);
 const {bin,uniforms:camera,visible,cull,cullGrove}=simulation(module,route,mesh.patches,meter,grove?.mesh.patches);
 const faces=group(device,pip,[[0,frame],[1,sampler],[2,field.createView()],[11,tiles.createView()],[12,wrap]]);
 const grid=(await reliefPromise);
 const depthWords=new Uint16Array(grid.buffer);
 const depthMap=dataBuffer(device,new Uint8Array(Uint32Array.from(depthWords).buffer),B.VERTEX,'Elevation');
 const gridIndex=new Uint32Array(6*6*128*128);
 for(let k=0,n=0;k<6;k++)for(let y=0;y<128;y++)for(let x=0;x<128;x++){
   const a=k*129*129+y*129+x;
   gridIndex[n++]=a;gridIndex[n++]=a+1;gridIndex[n++]=a+129;
   gridIndex[n++]=a+129;gridIndex[n++]=a+1;gridIndex[n++]=a+130;
 }
 const gridBuffer=dataBuffer(device,new Uint8Array(gridIndex.buffer),B.INDEX,'Valley grid');
 const skybox=group(device,sky,[[0,frame],[1,sampler],...range.map((t,i)=>[3+i,t.createView()])]);
 let plate,depth,aa,screen,ds,sceneTarget,resolveTarget;
 let w=0,h=0;
 function resize(x,y){
  x=Math.max(x|0,2);y=Math.max(y|0,2);
  if(x===w&&y===h)return;
  w=x;h=y;canvas.width=w;canvas.height=h;
  plate?.destroy();depth?.destroy();aa?.destroy();
  plate=device.createTexture({label:'Pre-grade RGB',size:[w,h],format,usage:U.RENDER_ATTACHMENT|U.TEXTURE_BINDING|U.COPY_SRC});
  depth=device.createTexture({label:'Depth',size:[w,h],format:depthFormat,usage:U.RENDER_ATTACHMENT,sampleCount:samples});
  ds=depth.createView();
  if(samples>1)aa=device.createTexture({size:[w,h],format,usage:U.RENDER_ATTACHMENT,sampleCount:samples});
  const source=plate.createView();
  sceneTarget=samples>1?aa.createView():source;
  resolveTarget=samples>1?source:undefined;
  screen=group(device,output,[[0,frame],[1,sampler],[9,source],[10,lut.createView()],[13,lightGrid.createView()],[14,water.resize(w,h,source)]]);
 }
 const query=stamp?device.createQuerySet({type:'timestamp',count:6}):null;
 const timing=stamp?device.createBuffer({size:48,usage:B.QUERY_RESOLVE|B.COPY_SRC}):null;
 const reader=stamp?device.createBuffer({size:48,usage:B.COPY_DST|B.MAP_READ}):null;
 let busy=false,drawNo=0;
 const info={gpu:adapter.info?.architecture||'',vertices:mesh.vertices+(grove?.mesh.vertices||0),triangles:(mesh.indices+(grove?.mesh.indices||0))/3,transfer:total,width:0,height:0,visible:0,batches:0,times:[]};
 function draw(time,grade=1,motion=1,zoom=1,shutter=0,grain=true,flowTime=shutter){
  const gate=Math.max(16/9,w/h);
  const tx=(18/19.5)*(w/h)/gate*zoom,ty=tx*h/w;
  bin.view(time,tx,ty,grade,motion,w,h);
  bin.shutter(shutter);
  const n=cull(tx,ty);
  // The first spare response channel holds the grain switch.
  camera[35]=grain?1:0;
  air.update(camera);camera[43]=flowTime;water.update(camera);camera[39]=water.count;device.queue.writeBuffer(uniforms,0,camera);
  const enc=device.createCommandEncoder();
  const trial=query&&!(drawNo++%6)&&!busy;
  const timedWater=trial&&water.count>0;
  const ts=k=>trial?{querySet:query,beginningOfPassWriteIndex:k,endOfPassWriteIndex:k+1}:undefined;
  const pass=enc.beginRenderPass({label:'Visit',timestampWrites:ts(0),colorAttachments:[{view:sceneTarget,resolveTarget,loadOp:'clear',clearValue:{r:.23,g:.19,b:.15,a:1},storeOp:samples>1?'discard':'store'}],depthStencilAttachment:{view:ds,depthClearValue:1,depthLoadOp:'clear',depthStoreOp:water.count?'store':'discard'}});
  pass.setPipeline(pip);pass.setBindGroup(0,faces);pass.setVertexBuffer(0,mesh.vb);pass.setIndexBuffer(mesh.ib,'uint32');
  let count=0;
  for(let i=0;i<n;i++){
   const j=visible[2*i+1];pass.drawIndexed(j,1,visible[2*i]);count+=j;
  }
  air.draw(pass);pass.setPipeline(sky);pass.setBindGroup(0,skybox);pass.setVertexBuffer(0,depthMap);pass.setIndexBuffer(gridBuffer,'uint32');pass.drawIndexed(gridIndex.length);
  const trees=grove?cullGrove(tx,ty):0;
  if(trees)count+=grove.draw(pass,trees,visible);
  water.pools(pass);
  pass.end();
  water.draw(enc,ds,camera[51],ts(4));
  info.batches=n+trees;info.visible=count/3;info.width=w;info.height=h;
  const finish=enc.beginRenderPass({label:'Screen',timestampWrites:ts(2),colorAttachments:[{view:ctx.getCurrentTexture().createView(),loadOp:'clear',storeOp:'store'}]});
  finish.setPipeline(output);finish.setBindGroup(0,screen);finish.draw(3);finish.end();
  if(trial){enc.resolveQuerySet(query,0,6,timing,0);enc.copyBufferToBuffer(timing,0,reader,0,48);}
  device.queue.submit([enc.finish()]);
  if(trial){
   busy=true;reader.mapAsync(GPUMapMode.READ).then(()=>{
    const a=new BigInt64Array(reader.getMappedRange());
    info.times.push([Number(a[1]-a[0]+(timedWater?a[5]-a[4]:0n))/1e6,Number(a[3]-a[2])/1e6]);reader.unmap();
    if(info.times.length>480)info.times.shift();
   }).finally(()=>{busy=false});
  }
 }
 const err=await device.popErrorScope();if(err)throw Error(err.message);
 water.detail();
 return {bin,resize,draw,camera,info,device,water,backend:'WebGPU',settled:()=>device.queue.onSubmittedWorkDone()};
}
