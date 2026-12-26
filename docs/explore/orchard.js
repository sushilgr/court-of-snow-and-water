// Gallery views change the apparent position of nearby branches against
// the distant peaks. Keep the front orchard in 3D on the desktop path.
import {dataBuffer,moduleCheck,group,unpack} from './renderer.js?v=2';
import {uncompress} from './assets.js';
export async function openGrove(device,frame,sampler,get,wasm,samples){
 const gpu=GPUBufferUsage;
 const meshReady=get('assets/orchard.gz').then(async bytes=>unpack(bytes,await wasm,(b,k)=>
    dataBuffer(device,b,k==='index'?gpu.INDEX:gpu.VERTEX,'Orchard '+k),116));
 const crowns=device.createTexture({label:'Twig lighting and coverage',size:[1024,1024],format:'rg8unorm',mipLevelCount:11,
  usage:GPUTextureUsage.COPY_DST|GPUTextureUsage.TEXTURE_BINDING});
 const image=get('assets/leaves.gz').then(uncompress).then(bytes=>{
  let offset=0;
  for(let i=0;i<11;i++){
   const w=1024>>i,n=2*w*w;
   device.queue.writeTexture({texture:crowns,mipLevel:i},bytes.subarray(offset,offset+n),{bytesPerRow:w*2},[w,w]);
   offset+=n;
  }
  if(offset!==bytes.length)throw Error('Leaf mip count');
 });
 const module=device.createShaderModule({label:'Olive, cypress and myrtle',code:new TextDecoder().decode(await get('orchard.wgsl'))});
 await moduleCheck(module,'Orchard');
 const pipeline=device.createRenderPipelineAsync({label:'Terrace groves',layout:'auto',
  vertex:{module,entryPoint:'trees',buffers:[{arrayStride:16,attributes:[
   {shaderLocation:0,offset:0,format:'sint16x4'},
   {shaderLocation:1,offset:8,format:'unorm8x4'},
   {shaderLocation:2,offset:12,format:'unorm16x2'}]}]},
  // The alpha channel in the scene contains reciprocal depth for the shutter.
  // At this distance, preserve the far-field value written by the sky.
  fragment:{module,entryPoint:'crown',targets:[{format:'rgba8unorm',writeMask:7}]},
  depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},
  multisample:{count:samples,alphaToCoverageEnabled:samples>1},primitive:{topology:'triangle-list',cullMode:'none'}
 });
 const [p,mesh]=await Promise.all([pipeline,meshReady,image]);
 const g=group(device,p,[[0,frame],[1,sampler],[2,crowns.createView()]]);
 return {mesh,draw(pass,n,visible){
  if(!n)return 0;
  pass.setPipeline(p);pass.setBindGroup(0,g);
  pass.setVertexBuffer(0,mesh.vb);pass.setIndexBuffer(mesh.ib,'uint32');
  let count=0;
  for(let i=0;i<n;i++){
   const size=visible[2*i+1];
   pass.drawIndexed(size,1,visible[2*i]);count+=size;
  }
  return count;
 }};
}
