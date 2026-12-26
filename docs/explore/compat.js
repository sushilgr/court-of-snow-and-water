// Compatibility renderer for devices without an available WebGPU adapter.
// Uses the compact mesh, texture set and the same time-sampled simulations.
import {fetchBytes,uncompress} from './assets.js';
import {simulation,unpack} from './renderer.js?v=3';
import {images,bitmap,autumn,waterData} from './simulation.js?v=2';
import * as src from './compat.glsl.js?v=3';

export async function createGL(canvas,{onProgress=()=>{},onFault=()=>{}}={}){
 const g=canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,powerPreference:'high-performance',failIfMajorPerformanceCaveat:true});
 if(!g)throw Error('No WebGPU or WebGL 2 adapter');
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();onFault('Graphics context lost')});
 let total=0;
 const get=path=>fetchBytes(path,n=>{total+=n;onProgress(total)});
 const tex=g.TEXTURE_2D,tiles=g.TEXTURE_2D_ARRAY,volume=g.TEXTURE_3D;
 const array=g.ARRAY_BUFFER,index=g.ELEMENT_ARRAY_BUFFER;
 function shader(kind,str){
  const s=g.createShader(kind);
  g.shaderSource(s,src.header+str);g.compileShader(s);
  return s;
 }
 function link(pair){
  const p=g.createProgram();
  const v=shader(g.VERTEX_SHADER,pair[0]),f=shader(g.FRAGMENT_SHADER,pair[1]);
  g.attachShader(p,v);g.attachShader(p,f);g.linkProgram(p);return {p,v,f};
 }
 const names=['court','hills','leaves','pool','sheet','spray','finish'];
 const programs=names.map(k=>link(src[k]));
 const locations=programs.map(({p,v,f},i)=>{
  if(!g.getProgramParameter(p,g.LINK_STATUS))throw Error(names[i]+': '+g.getShaderInfoLog(v)+g.getShaderInfoLog(f)+g.getProgramInfoLog(p));
  g.deleteShader(v);g.deleteShader(f);
  const block=g.getUniformBlockIndex(p,'Camera');
  if(block!==g.INVALID_INDEX)g.uniformBlockBinding(p,block,0);
  return p;
 });
 const [room,sky,leaf,pond,sheet,spray,finish]=locations;
 const program=(p,uniforms)=>{
  g.useProgram(p);
  for(const [name,slot] of Object.entries(uniforms))g.uniform1i(g.getUniformLocation(p,name),slot);
 };
 program(room,{lighting:0,tiles:1});
 program(sky,{north:2,east:3,south:4,west:5,overhead:6,below:7});
 program(leaf,{acer:8});program(sheet,{reflectedLight:12});program(pond,{impact:9});program(finish,{plate:10,lut:11,lightGrid:13});
 const waterIndex=g.getUniformLocation(sheet,'passIndex');
 const dropIndex=g.getUniformLocation(spray,'passIndex');
 function buffer(bytes,kind=array,storage=g.STATIC_DRAW){
  const b=g.createBuffer();
  g.bindBuffer(kind,b);g.bufferData(kind,bytes,storage);return b;
 }
 function vertex(slot,size,type,stride,offset,integer=false,per=0){
  g.enableVertexAttribArray(slot);
  if(integer)g.vertexAttribIPointer(slot,size,type,stride,offset);
  else g.vertexAttribPointer(slot,size,type,type!==g.FLOAT,stride,offset);
  g.vertexAttribDivisor(slot,per);
 }
 function vao(){
  const obj=g.createVertexArray();g.bindVertexArray(obj);return obj;
 }
 function texture(unit,target,repeat=false,mip=false){
  const t=g.createTexture();
  g.activeTexture(g.TEXTURE0+unit);g.bindTexture(target,t);
  g.texParameteri(target,g.TEXTURE_MAG_FILTER,g.LINEAR);
  g.texParameteri(target,g.TEXTURE_MIN_FILTER,mip?g.LINEAR_MIPMAP_LINEAR:g.LINEAR);
  g.texParameteri(target,g.TEXTURE_WRAP_S,repeat?g.REPEAT:g.CLAMP_TO_EDGE);
  g.texParameteri(target,g.TEXTURE_WRAP_T,repeat?g.REPEAT:g.CLAMP_TO_EDGE);
  if(target===volume)g.texParameteri(target,g.TEXTURE_WRAP_R,g.CLAMP_TO_EDGE);
  return t;
 }
 const uniform=buffer(352,g.UNIFORM_BUFFER,g.DYNAMIC_DRAW);
 g.bindBufferBase(g.UNIFORM_BUFFER,0,uniform);
 g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL,g.NONE);
 const impact=texture(9,tiles);
 g.texStorage3D(tiles,1,g.RGBA8,128,192,60);
 function flow({surface,index:ind,impacts,layer,num}){
  g.bindVertexArray(null);
  g.activeTexture(g.TEXTURE9);g.bindTexture(tiles,impact);
  g.texSubImage3D(tiles,0,0,0,layer,128,192,num,g.RGBA,g.UNSIGNED_BYTE,impacts);
  return {vb:buffer(surface),ib:buffer(ind,index)};
 }
 async function charts(file,slot,count,size,levels){
  const packed=await images(await get('assets/'+file+'.bin'),count);
  const t=texture(slot,tiles,slot===1,true);
  g.texStorage3D(tiles,levels,g.RGBA8,size,size,count);
  for(let i=0;i<count;i++){
   const image=await bitmap(packed[i]);
   g.activeTexture(g.TEXTURE0+slot);g.bindTexture(tiles,t);
   g.texSubImage3D(tiles,0,0,0,i,size,size,1,g.RGBA,g.UNSIGNED_BYTE,image);image.close();
  }
  g.generateMipmap(tiles);
 }
 async function picture(data,slot){
  const image=await bitmap(data);texture(slot,tex);
  g.texImage2D(tex,0,g.RGBA8,g.RGBA,g.UNSIGNED_BYTE,image);image.close();
 }
 const capture=get('assets/alcove.gz').then(uncompress).then(b=>{
  texture(12,tiles,false,true);
  g.texParameteri(tiles,g.TEXTURE_WRAP_S,g.REPEAT);
  g.texStorage3D(tiles,6,g.RGBA8,512,256,2);
  let start=0;
  for(let level=0;level<6;level++){
   const w=512>>level,h=256>>level,end=start+w*h*8;
   g.texSubImage3D(tiles,level,0,0,0,w,h,2,g.RGBA,g.UNSIGNED_BYTE,b.subarray(start,end));start=end;
  }
 });
 const textures=Promise.all([capture,
  charts('arcade',0,7,1536,5),charts('kiln',1,9,512,8),
  get('assets/sierras.bin').then(b=>images(b,6)).then(rows=>Promise.all(rows.map((b,i)=>picture(b,2+i)))),
  get('assets/leaf.webp').then(b=>picture(b,8))
 ]);
 const wasm=get('court.wasm').then(b=>WebAssembly.compile(b));
 const waterReady=wasm.then(module=>waterData(get,module,true,flow));
 const world=get('assets/court-lite.gz').then(async data=>unpack(data,await wasm,(b,k)=>buffer(b,k==='index'?index:array)));
 const [module,route,mesh,range,grade,wind,water,meter,probes]=await Promise.all([
  wasm,get('assets/path.bin'),world,get('assets/relief.bin'),get('assets/sun.lut'),
  get('assets/maple.gz').then(uncompress).then(autumn),waterReady,get('assets/lens.bin'),get('assets/lightfield.gz').then(uncompress),textures
 ]);
 const {bin,uniforms:camera,visible,cull}=simulation(module,route,mesh.patches,meter);
 if(probes.length!==107*55*127*4)throw Error('Light volume dimensions');
 texture(13,volume);
 g.texImage3D(volume,0,g.RGBA8,107,55,127,0,g.RGBA,g.UNSIGNED_BYTE,probes);
 texture(11,volume);
 g.texImage3D(volume,0,g.RGBA8,16,16,16,0,g.RGBA,g.UNSIGNED_BYTE,grade);
 const mainVAO=vao();
 g.bindBuffer(array,mesh.vb);g.bindBuffer(index,mesh.ib);
 vertex(0,4,g.SHORT,16,0,true);vertex(1,4,g.UNSIGNED_BYTE,16,8);vertex(2,2,g.UNSIGNED_SHORT,16,12);
 const hillVAO=vao();
 buffer(range);vertex(0,1,g.UNSIGNED_SHORT,2,0,true);
 const grid=new Uint32Array(6*6*128*128);
 for(let k=0,n=0;k<6;k++)for(let y=0;y<128;y++)for(let x=0;x<128;x++){
  const a=k*129*129+y*129+x;
  grid[n++]=a;grid[n++]=a+1;grid[n++]=a+129;grid[n++]=a+129;grid[n++]=a+1;grid[n++]=a+130;
 }
 buffer(grid,index);
 const trees=vao();
 buffer(wind.vertices);vertex(0,2,g.FLOAT,8,0);buffer(wind.indices,index);
 const motion=buffer(wind.values.byteLength,array,g.DYNAMIC_DRAW);
 for(let i=1;i<=3;i++)vertex(i,4,g.FLOAT,48,16*(i-1),false,1);
 const streams=vao();g.bindVertexArray(null);
 if(g.getError()!==g.NO_ERROR)throw Error('Graphics allocation');
 let w=0,h=0,color,zbuf;
 const frame=g.createFramebuffer();
 function resize(x,y){
  x=Math.max(x|0,2);y=Math.max(y|0,2);
  if(w===x&&h===y)return;
  w=canvas.width=x;h=canvas.height=y;
  if(color)g.deleteTexture(color);
  if(zbuf)g.deleteRenderbuffer(zbuf);
  color=texture(10,tex);
  g.texStorage2D(tex,1,g.RGBA8,w,h);
  zbuf=g.createRenderbuffer();g.bindRenderbuffer(g.RENDERBUFFER,zbuf);
  g.renderbufferStorage(g.RENDERBUFFER,g.DEPTH_COMPONENT24,w,h);
  g.bindFramebuffer(g.FRAMEBUFFER,frame);
  g.framebufferTexture2D(g.FRAMEBUFFER,g.COLOR_ATTACHMENT0,tex,color,0);
  g.framebufferRenderbuffer(g.FRAMEBUFFER,g.DEPTH_ATTACHMENT,g.RENDERBUFFER,zbuf);
  if(g.checkFramebufferStatus(g.FRAMEBUFFER)!==g.FRAMEBUFFER_COMPLETE)throw Error('Graphics target');
  g.bindFramebuffer(g.FRAMEBUFFER,null);g.viewport(0,0,w,h);
 }
 function drawWater(){
  if(!water.count)return;
  g.bindVertexArray(null);
  g.enable(g.BLEND);g.blendFuncSeparate(g.SRC_ALPHA,g.ONE_MINUS_SRC_ALPHA,g.ZERO,g.ONE);
  g.depthMask(true);g.useProgram(pond);g.drawArraysInstanced(g.TRIANGLES,0,6,3);
  g.depthMask(false);g.useProgram(sheet);
  g.bindVertexArray(streams);
  for(let k=0;k<water.count;k++){
   const f=water.at(k);if(!f)continue;
   g.uniform1i(waterIndex,k);
   g.bindBuffer(array,f.vb);g.bindBuffer(index,f.ib);
   vertex(0,4,g.SHORT,12,f.base*12,true);vertex(1,4,g.UNSIGNED_BYTE,12,f.base*12+8);
   g.drawElements(g.TRIANGLES,f.count,g.UNSIGNED_SHORT,f.index*2);
  }
  g.useProgram(spray);
  for(let k=0;k<water.count;k++){
   const f=water.at(k);if(!f)continue;
   g.uniform1i(dropIndex,k);
   g.bindBuffer(array,f.vb);
   vertex(0,4,g.SHORT,12,f.beads*12,true,1);vertex(1,4,g.UNSIGNED_BYTE,12,f.beads*12+8,false,1);
   g.drawArraysInstanced(g.TRIANGLES,0,6,f.total);
  }
  g.disable(g.BLEND);
 }
 const info={gpu:'WebGL 2',vertices:mesh.vertices,triangles:mesh.indices/3,transfer:total,width:0,height:0,visible:0,batches:0,times:[]};
 function draw(time,grade=1,movement=1,zoom=1,exposure=0,grain=true){
  const tx=18/19.5*(w/h)/Math.max(16/9,w/h)*zoom,ty=tx*h/w;
  bin.view(time,tx,ty,grade,movement,w,h);
  bin.shutter(exposure);
  const n=cull(tx,ty),leaves=wind.update(camera);
  // The first spare response channel holds the grain switch.
  camera[35]=grain?1:0;
  water.update(camera);g.bindBuffer(g.UNIFORM_BUFFER,uniform);
  g.bufferSubData(g.UNIFORM_BUFFER,0,camera);
  g.bindFramebuffer(g.FRAMEBUFFER,frame);g.enable(g.DEPTH_TEST);
  g.depthMask(true);g.depthFunc(g.LESS);
  g.clearColor(.23,.19,.15,0);g.clear(g.COLOR_BUFFER_BIT|g.DEPTH_BUFFER_BIT);
  g.useProgram(room);g.bindVertexArray(mainVAO);
  let count=0;
  for(let i=0;i<n;i++){
   const m=visible[2*i+1];g.drawElements(g.TRIANGLES,m,g.UNSIGNED_INT,visible[2*i]*4);count+=m;
  }
  if(leaves){
   g.useProgram(leaf);g.bindVertexArray(trees);
   g.bindBuffer(array,motion);g.bufferSubData(array,0,wind.values,0,leaves*12);
   g.drawElementsInstanced(g.TRIANGLES,wind.ni,g.UNSIGNED_SHORT,0,leaves);
  }
  g.depthMask(false);g.depthFunc(g.LEQUAL);
  g.useProgram(sky);g.bindVertexArray(hillVAO);g.drawElements(g.TRIANGLES,grid.length,g.UNSIGNED_INT,0);
  drawWater();
  g.bindVertexArray(null);g.bindFramebuffer(g.FRAMEBUFFER,null);
  g.disable(g.DEPTH_TEST);g.useProgram(finish);g.drawArrays(g.TRIANGLES,0,3);
  info.width=w;info.height=h;info.visible=count/3;info.batches=n;
 }
 water.prefetch();
 return {backend:'WebGL 2',bin,resize,draw,camera,info,water,settled:async()=>{
  g.flush();
  if(g.getError()!==g.NO_ERROR)throw Error('Graphics initialization');
 }};
}
