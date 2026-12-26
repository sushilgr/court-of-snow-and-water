import {uncompress,fetchBytes} from './assets.js';
import {dataBuffer,group,moduleCheck} from './renderer.js?v=4';
import {waterData} from './simulation.js?v=4';
// Two court captures and the measured wave fields are shared by the falling water
// and the three displaced pools. FLIP surface order changes with every source frame.
export async function spring(device,frame,sampler,wasm,get,samples,compact){
 const U=GPUTextureUsage;
 const probe=device.createTexture({label:'Lower and upper arcade light',size:[512,256,2],mipLevelCount:6,format:'rgba8unorm',usage:U.TEXTURE_BINDING|U.COPY_DST});
 const angular=device.createSampler({magFilter:'linear',minFilter:'linear',mipmapFilter:'linear',addressModeU:'repeat'});
 const light=get('assets/alcove.gz').then(uncompress).then(b=>{
  let start=0;
  for(let level=0;level<6;level++){
   const w=512>>level,h=256>>level,end=start+w*h*8;
   device.queue.writeTexture({texture:probe,mipLevel:level},b.subarray(start,end),{bytesPerRow:4*w,rowsPerImage:h},[w,h,2]);
   start=end;
  }
  if(start!==b.byteLength)throw Error('Reflection data');
 });
 const textures=device.createTexture({label:'Basin impacts',size:[128,192,60],format:'rgba8unorm',usage:U.TEXTURE_BINDING|U.COPY_DST});
 function ingest({surface,index,layer,impacts,num}){
  const vb=dataBuffer(device,surface,GPUBufferUsage.VERTEX,'FLIP');
  const ib=dataBuffer(device,index,GPUBufferUsage.INDEX,'FLIP indices');
  device.queue.writeTexture({texture:textures,origin:[0,0,layer]},impacts,{bytesPerRow:512,rowsPerImage:192},[128,192,num]);
  return {vb,ib};
 }
 const [water,shader]=await Promise.all([waterData(get,wasm,compact,ingest),get('flow.wgsl?v=4'),light]);
 const module=device.createShaderModule({label:'FLIP',code:new TextDecoder().decode(shader)});
 await moduleCheck(module,'Water');
 const plus={operation:'add',srcFactor:'one',dstFactor:'one'};
 const blend={color:plus,alpha:plus};
 const optical='rgba16float';
 async function pipeline(name,step){
  const sheet=name!=='pool';
  const buffers=step?[{stepMode:step,arrayStride:12,attributes:[{format:'sint16x4',offset:0,shaderLocation:0},{format:'unorm8x4',offset:8,shaderLocation:1}]}]:[];
  return device.createRenderPipelineAsync({layout:'auto',label:'Spring • '+name,
   vertex:{module,entryPoint:name+'VS',buffers},
   fragment:{module,entryPoint:name+'FS',targets:[sheet?{format:optical,blend}:{format:'rgba8unorm'}]},
   depthStencil:{format:'depth24plus',depthWriteEnabled:!sheet,depthCompare:'less-equal'},
   multisample:{count:samples},primitive:{cullMode:'none',topology:'triangle-list'}});
 }
 const [basin,film,spray]=await Promise.all([pipeline('pool'),pipeline('water','vertex'),pipeline('spray','instance')]);
 const reflect=[[3,probe.createView()],[4,angular]];
 const fields=textures.createView();
 const basinLayout=surface=>group(device,basin,[[0,frame],[1,sampler],[2,fields],...reflect,[6,surface]]);
 let basinGroup=basinLayout(fields);
 // Restore every Houdini impact sample after the moving mesh arrives.
 // The smaller wavefield stays available for touch, data saver and offline fallback.
 let detail,readyAt;
 const update=water.update;
 water.update=camera=>{
  update(camera,true);
  // The half-shutter is longest in pixels when the camera leans over a rim.
  const range=Math.hypot(camera[0],camera[1]-1.72,camera[2]-4.8);
  const projected=camera[19]/(2*camera[11]*Math.max(1,range));
  camera[51]=camera[43]<=0?1:!compact&&projected>133?5:3;
  camera[47]=readyAt===undefined?0:Math.min(1,(performance.now()-readyAt)/350);
 };
 water.detail=()=>{
  if(!detail)detail=water.more.then(async full=>{
   if(!full||compact)return false;
   const data=await uncompress(await fetchBytes('wavefield.gz'));
   if(data.length!==256*384*120*2)throw Error('Impact detail');
   const atlas=device.createTexture({label:'Full-rate impact and entrainment',size:[256,384,120],
     format:'rg8unorm',usage:U.TEXTURE_BINDING|U.COPY_DST});
   device.queue.writeTexture({texture:atlas},data,{bytesPerRow:512,rowsPerImage:384},[256,384,120]);
   basinGroup=basinLayout(atlas.createView());
   readyAt=performance.now();
   return true;
  }).catch(()=>false);
  return detail;
 };
 const sprayGroup=group(device,spray,[[0,frame]]);
 const quads=[];
 // The UV gate for each layer is separate. Triangles outside the annulus never need a fragment.
 const rings=[];
 for(const [k,n] of [96,56,40].entries()){
  const start=quads.length;
  for(let y=0;y<n;y++)for(let x=0;x<n;x++){
   const r=Math.hypot((2*x+1)/n-1,(2*y+1)/n-1),edge=1.5/n;
   if(r>1+edge||r<[.2365,.2517,.1617][k]-edge)continue;
   const j=y*(n+1)+x;
   quads.push(j,j+1,j+n+1,j+n+1,j+1,j+n+2);
  }
  rings.push([quads.length-start,1,start,0,k]);
 }
 const grid=dataBuffer(device,new Uint8Array(new Uint16Array(quads).buffer),GPUBufferUsage.INDEX,'Impact meshes');
 let filmGroup,target,aa,view,output;
 water.resize=(w,h,background)=>{
  target?.destroy();aa?.destroy();
  target=device.createTexture({label:'Integrated light and optical depth',size:[w,h],format:optical,usage:U.TEXTURE_BINDING|U.RENDER_ATTACHMENT});
  view=target.createView();output=undefined;
  if(samples>1){
   aa=device.createTexture({label:'Water coverage',size:[w,h],format:optical,usage:U.RENDER_ATTACHMENT,sampleCount:samples});
   output=view;view=aa.createView();
  }
  filmGroup=group(device,film,[[0,frame],[1,sampler],...reflect,[5,background]]);
  return output??view;
 };
 water.pools=pass=>{
  if(!water.count)return;
  pass.setPipeline(basin);pass.setBindGroup(0,basinGroup);pass.setIndexBuffer(grid,'uint16');
  for(const args of rings)pass.drawIndexed(...args);
 };
 water.draw=(enc,depth,taps,timestampWrites)=>{
  const draws=water.count;
  if(!draws)return;
  const pass=enc.beginRenderPass({label:'Water • shutter integral',timestampWrites,
    colorAttachments:[{view,resolveTarget:output,clearValue:{r:0,g:0,b:0,a:0},loadOp:'clear',storeOp:samples>1?'discard':'store'}],
    depthStencilAttachment:{view:depth,depthReadOnly:true}});
  pass.setPipeline(film);pass.setBindGroup(0,filmGroup);
  for(let i=0;i<draws;i++){
   const f=water.at(i);if(!f)continue;
   pass.setVertexBuffer(0,f.vb);pass.setIndexBuffer(f.ib,'uint16');
   pass.drawIndexed(f.count,taps,f.index,f.base,i*5);
  }
  pass.setPipeline(spray);pass.setBindGroup(0,sprayGroup);
  for(let i=0;i<draws;i++){
   const f=water.at(i);if(!f)continue;
   pass.setVertexBuffer(0,f.vb);pass.draw(6,f.total,i*6,f.beads);
  }
  pass.end();
 };
 return water;
}
