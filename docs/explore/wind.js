import {group,dataBuffer,moduleCheck} from './renderer.js?v=3';
import {uncompress} from './assets.js';
import {autumn} from './simulation.js?v=2';
// Recorded world-space positions and local axes from the original 40 s wind simulation.
export async function fall(device,frame,sampler,samples,get){
 const [data,shader,albedo]=await Promise.all([get('assets/maple.gz').then(uncompress),get('leaves.wgsl?v=3'),get('assets/leaf.webp')]);
 const fallData=autumn(data);
 const {values,ni}=fallData;
 const vb=dataBuffer(device,fallData.vertices,GPUBufferUsage.VERTEX,'Leaf outline');
 const ib=dataBuffer(device,fallData.indices,GPUBufferUsage.INDEX,'Lobes');
 const motion=device.createBuffer({size:values.byteLength,usage:GPUBufferUsage.VERTEX|GPUBufferUsage.COPY_DST});
 const image=await createImageBitmap(new Blob([albedo],{type:'image/webp'}),{colorSpaceConversion:'none'});
 const tex=device.createTexture({label:'Acer',size:[image.width,image.height],format:'rgba8unorm',usage:GPUTextureUsage.TEXTURE_BINDING|GPUTextureUsage.COPY_DST|GPUTextureUsage.RENDER_ATTACHMENT});
 device.queue.copyExternalImageToTexture({source:image},{texture:tex},[image.width,image.height]);image.close();
 const module=device.createShaderModule({label:'Autumn',code:new TextDecoder().decode(shader)});
 await moduleCheck(module,'Autumn');
 const pipeline=await device.createRenderPipelineAsync({label:'Leaves',layout:'auto',
  vertex:{module,entryPoint:'leafVS',buffers:[
    {arrayStride:8,attributes:[{shaderLocation:0,format:'float32x2',offset:0}]},
    {arrayStride:48,stepMode:'instance',attributes:[1,2,3].map(k=>({shaderLocation:k,format:'float32x4',offset:16*(k-1)}))}]},
  fragment:{module,entryPoint:'leafFS',targets:[{format:'rgba8unorm'}]},
  depthStencil:{format:'depth24plus',depthWriteEnabled:true,depthCompare:'less'},
  multisample:{count:samples},primitive:{cullMode:'none'}});
 const bind=group(device,pipeline,[[0,frame],[1,sampler],[2,tex.createView()]]);
 let active=0;
 function update(camera){
  active=fallData.update(camera);
  if(active)device.queue.writeBuffer(motion,0,values,0,active*12);
 }
 function draw(pass){
  if(!active)return;
  pass.setPipeline(pipeline);pass.setBindGroup(0,bind);pass.setVertexBuffer(0,vb);pass.setVertexBuffer(1,motion);pass.setIndexBuffer(ib,'uint16');pass.drawIndexed(ni,active);
 }
 return {update,draw};
}
