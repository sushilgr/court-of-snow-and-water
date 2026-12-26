// The same three species, UVs and primary wind weights as the source stage.
// The first atlas channel carries local leaf variation, the second is coverage.
struct View {
 eye:vec4f, right:vec4f, down:vec4f, heading:vec4f, display:vec4f,
}
@group(0) @binding(0) var<uniform> cam:View;
@group(0) @binding(1) var soft:sampler;
@group(0) @binding(2) var sheet:texture_2d<f32>;

struct Grove {
 @builtin(position) position:vec4f, @location(0) st:vec2f, @location(1) pigment:vec3f,
 @location(2) @interpolate(flat) foliage:u32, @location(3) metres:f32,
}
@vertex fn trees(@location(0) p:vec4i, @location(1) light:vec4f,@location(2) uv:vec2f)->Grove{
 var pos=vec3f(p.xyz)/116.;
 let card=p.w<3;
 let r=length(pos.xz);
 if(card){
  let gust=.785398*(cam.eye.w-.0893*(pos.x+.23*pos.z));
  let small=sin(13.*gust+9.4*pos.y);
  let sway=sin(2.*gust+pos.x*.43)+.57*sin(3.*gust-pos.z*.58)+.24*small;
  pos+=cam.display.y*light.w*(1.-smoothstep(55.,193.,r))*vec3f(.061*sway,.013*small,.028*sin(3.*gust+.76*pos.x));
 }
 let d=pos-cam.eye.xyz;
 let z=dot(d,cam.heading.xyz);
 let clip=vec4f(dot(d,cam.right.xyz)/cam.right.w,-dot(d,cam.down.xyz)/cam.down.w,z*1.000112-.043,z);
 return Grove(clip,uv,light.rgb,select(0u,1u,card),r);
}
@fragment fn crown(g:Grove)->@location(0) vec4f{
 let ds=dpdx(g.st);
 let dt=dpdy(g.st);
 if(g.foliage==0u){return vec4f(g.pigment,1.);}
 let t=textureSampleGrad(sheet,soft,g.st,ds*.94,dt*.94).rg;
 let st=fract(g.st*4.);
 let high=1.-st.y;
 let u=st.x*2.-1.;
 let row=floor(g.st.x*4.);
 let spine=.085*sin(10.3*high+row*3.57);
 let taper=(.824+.162*sin((32.+2.*row)*high+3.14159*step(0.,u)+.65))*sqrt(max(0.,4.*high*st.y))*(1.-.141*high);
 let envelope=smoothstep(-.056,.036,taper+.061-abs(u-spine))*smoothstep(.004,.051,min(st.y,high));
 let cut=.331-.013*smoothstep(42.,196.,g.metres)-.091*smoothstep(199.,659.,g.metres);
 let mask=min(t.g-.003,mix(1.,envelope,smoothstep(13.,80.,g.metres)));
 let alpha=smoothstep(cut-.123,cut+.115,mask);
 if(alpha<.024){discard;}
 let depth=1.-smoothstep(57.,180.,g.metres);
 let detail=(t.r-.5)*mix(.45,1.045,depth);
 let color=g.pigment*(1.+detail);
 return vec4f(color,alpha);
}
