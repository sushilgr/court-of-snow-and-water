import {uncompress} from './assets.js';
// Each source frame has its own topology. Draw from persistent GPU buffers,
// with sub-frame advection and the original overlapping tail of the simulation.
import {dataBuffer,group,moduleCheck} from './renderer.js?v=3';
import {waterData} from './simulation.js?v=2';
export async function spring(device,frame,sampler,wasm,get,samples,compact){
 const probe=device.createTexture({label:'Lower and upper arcade light',size:[512,256,2],mipLevelCount:6,format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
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
 const textures=device.createTexture({label:'Basin impacts',size:[128,192,60],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST});
 function ingest({surface,index,layer,impacts,num}){
  const vb=dataBuffer(device,surface,GPUBufferUsage.VERTEX,'FLIP');
  const ib=dataBuffer(device,index,GPUBufferUsage.INDEX,'FLIP indices');
  device.queue.writeTexture({texture:textures,origin:[0,0,layer]},impacts,{bytesPerRow:128*4,rowsPerImage:192},[128,192,num]);
  return {vb,ib};
 }
 const [water,shader]=await Promise.all([waterData(get,wasm,compact,ingest),get('flow.wgsl?v=3'),light]);
 const module=device.createShaderModule({label:'FLIP',code:new TextDecoder().decode(shader)});
 await moduleCheck(module,'Water');
 const blend={color:{srcFactor:'src-alpha',dstFactor:'one-minus-src-alpha'},alpha:{srcFactor:'zero',dstFactor:'one'}};
 async function pipeline(name,step){
  const buffers=step?[{stepMode:step,arrayStride:12,attributes:[{format:'sint16x4',offset:0,shaderLocation:0},{format:'unorm8x4',offset:8,shaderLocation:1}]}]:[];
  const p=await device.createRenderPipelineAsync({layout:'auto',label:'Spring • '+name,
    vertex:{module,entryPoint:name+'VS',buffers},fragment:{module,entryPoint:name+'FS',targets:[{format:'rgba8unorm',blend}]},
    depthStencil:{format:'depth24plus',depthWriteEnabled:name==='pool',depthCompare:'less-equal'},
    multisample:{count:samples},primitive:{cullMode:'none',topology:'triangle-list'}});
  const g=group(device,p,name==='pool'?[[0,frame],[1,sampler],[2,textures.createView()]]:name==='water'?[[0,frame],[3,probe.createView()],[4,angular]]:[[0,frame]]);
  return (pass)=>{pass.setPipeline(p);pass.setBindGroup(0,g)};
 }
 const [basin,film,spray]=await Promise.all([pipeline('pool'),pipeline('water','vertex'),pipeline('spray','instance')]);
 function draw(pass,exposure){
  const draws=water.count;
  if(!draws)return;
  basin(pass);pass.draw(6,3);
  film(pass);
  for(let i=0;i<draws;i++){
   const f=water.at(i);if(!f)continue;
   // Three shutter samples for each of the four possible source meshes.
   // Instances 12 and above use full opacity in the compact edition.
   pass.setVertexBuffer(0,f.vb);pass.setIndexBuffer(f.ib,'uint16');
   pass.drawIndexed(f.count,exposure>0&&!compact?3:1,f.index,f.base,(compact?12:0)+i*3);
  }
  spray(pass);
  for(let i=0;i<draws;i++){
   const f=water.at(i);if(!f)continue;pass.setVertexBuffer(0,f.vb);pass.draw(6,f.total,i*6,f.beads);
  }
 }
 water.draw=draw;
 return water;
}
