// The mesh and sky carry the same pre-grade camera response.
// The display transform is applied once, after translucency and edge reconstruction.
struct View {
  eye:vec4f, right:vec4f, down:vec4f, heading:vec4f,
  display:vec4f, weather:vec4f, lens:vec4f, viewport:vec4f,
  response:array<vec4f,14>,
}
@group(0) @binding(0) var<uniform> cam: View;
@group(0) @binding(1) var smoothSampler:sampler;
@group(0) @binding(2) var radiance:texture_2d_array<f32>;
@group(0) @binding(3) var mountains:texture_2d<f32>;
@group(0) @binding(4) var east:texture_2d<f32>;
@group(0) @binding(5) var south:texture_2d<f32>;
@group(0) @binding(6) var west:texture_2d<f32>;
@group(0) @binding(7) var overhead:texture_2d<f32>;
@group(0) @binding(8) var valley:texture_2d<f32>;

@group(0) @binding(11) var stucco:texture_2d_array<f32>;
@group(0) @binding(12) var wrap:sampler;
fn project(world:vec3f)->vec4f{
 let d=world-cam.eye.xyz;
 let z=dot(d,cam.heading.xyz);
 return vec4f(dot(d,cam.right.xyz)/cam.right.w,-dot(d,cam.down.xyz)/cam.down.w,z*1.000112-.043,z);
}
struct Face {
 @builtin(position) position:vec4f,
 @location(0) color:vec3f,
 @location(1) uv:vec2f,
 @location(2) world:vec3f,
 @location(3) @interpolate(flat) layer:i32,
 @location(4) @interpolate(flat) finish:i32,
 @location(5) detail:vec2f,
}
@vertex fn courtVS(@location(0) p:vec4i,@location(1) tint:vec4f,@location(2) uv:vec2f)->Face{
 var w=vec3f(p.xyz)*.0008;
 let id=p.w;
 var sparkle=1.;
 if((id>0&&id<6)||id==12){
   let wind=cam.eye.w;
   let phase=w.x*1.34+w.z*.88+w.y*.26;
   let breeze=sin(wind*1.12+phase)+.38*sin(wind*2.1+w.z*1.9+w.y*.69)+.22*sin(wind*.43+phase*.58);
   var span=.013;
   if(id==3){span=.087*smoothstep(.25,6.,w.y);}
   if(id==4){span=.062*smoothstep(2.6,6.,w.y);}
   if(id==5||id==12){span=.04*(1.-smoothstep(2.7,7.23,w.y));}
   let gust=cam.display.y*span*(.44+.56*smoothstep(.2,1.18,w.y));
   w+=gust*vec3f(breeze,.19*sin(.9*phase+wind),.59*sin(wind*1.35+phase));
   sparkle+=.022*cam.display.y*sin(17.5*w.x+w.z*10.+wind*1.83);
 }
 var o:Face;
 o.position=project(w);
 o.color=tint.rgb*sparkle;
 o.world=w;o.uv=uv;
 o.layer=i32(round(tint.a*255.))-1;
 o.finish=id;
 let ink=vec3u(round(tint.xyz*255.));
 let a=vec2f(f32(ink.r+(ink.b&15u)*256u)/32.,f32(ink.g+(ink.b>>4u)*256u)/256.);
 let b=uv*vec2f(65535./511.,65535./4095.);
 let coord=select(b,a,o.layer>=0);
 o.detail=vec2f(coord.x,1.-coord.y);
 return o;
}
@fragment fn courtFS(in:Face)->@location(0) vec4f{
 let dx=dpdx(in.uv);
 let dy=dpdy(in.uv);
 let uvDx=dpdx(in.detail);
 let uvDy=dpdy(in.detail);
 let worldDx=dpdx(in.world);
 let worldDy=dpdy(in.world);
 let texel=max(length(worldDx),length(worldDy));
 let id=in.finish;
 var c=in.color;
 if(in.layer>=0){
  c=textureSampleGrad(radiance,smoothSampler,in.uv,in.layer,dx*.78,dy*.78).rgb;
 }
 let eye=normalize(cam.eye.xyz-in.world);
 let n=normalize(cross(worldDx,worldDy)+vec3f(1e-10));
 let sun=vec3f(-.615,.451,-.647);
 let grazing=1.-abs(dot(n,eye));
 if(id>=12){
  let ink=textureSampleGrad(stucco,wrap,in.detail,id-12,uvDx,uvDy).rgb;
  if(id==12){
   let exposure=clamp((c.r+c.g+c.b)*1.3,.18,1.2);
   let thread=smoothstep(.12,.55,ink.r);
   let yarn=ink*vec3f(.67,.50,.41)*exposure;
   c=mix(c*vec3f(.77,.94,1.36),yarn,.53+.34*thread)+vec3f(.057,.049,.061)*grazing;
  }else{
   let close=1.-smoothstep(.008,.035,texel);
   let lit=clamp(luma(c)/max(.26,luma(ink)),.21,1.38);
   let surface=ink*vec3f(1.13,.98,.85)*lit;
   c=mix(c,surface,select(.41,.53,id==15)*(.5+.5*close));
  }
 }
 if(texel<.025){
  let axis=abs(n);
  var a=vec3f(1.,0.,0.);
  var b=vec3f(0.,1.,0.);
  if(axis.y>=max(axis.x,axis.z)){b=vec3f(0.,0.,1.);}
  else if(axis.x>axis.z){a=vec3f(0.,0.,1.);}
  let leaf=id>=1&&id<=4;
  let metal=id==7||id==6;
  let layer=select(select(select(6,5,id==8||id==9),7,metal),8,leaf);
  let scale=select(1.74,5.85,leaf);
  let st=vec2f(dot(a,in.world),dot(b,in.world))*scale;
  let xu=vec2f(dot(a,worldDx),dot(b,worldDx))*scale;
  let yu=vec2f(dot(a,worldDy),dot(b,worldDy))*scale;
  let detail=textureSampleGrad(stucco,wrap,st,layer,xu,yu).rgb;
  let r=detail.b;
  let rough=r-select(select(select(.63,.215,layer==5),.318,metal),.555,leaf);
  let dn=detail.xy-.5;
  let relief=(dn.x*.55-dn.y*.43)*select(3.36,1.4,leaf)+rough*.26;
  let f=1.-smoothstep(.006,.025,texel);
  c=c*clamp(1.+relief*f,.79,1.22);
  if(metal||id==9||id==8||id==15){
    let h=normalize(sun+eye);
    let norm=normalize(n+(a*dn.x+b*dn.y)*2.);
    let spec=pow(abs(dot(h,norm)),mix(120.,20.,r));
    let energy=smoothstep(.1,.52,c.r);
    c+=vec3f(1.,.864,.648)*energy*(spec*.144+.043*pow(grazing,4.))*f;
  }
 }

 // Measured warm and cool response in shade and light for the individual finishes.
 // Keep this separate from the film transform so it also reads in a free walk.
 let lamp=smoothstep(.255,.623,luma(c));
 if(id==1){c+=mix(vec3f(-.011,-.007,-.004),vec3f(.010,.009,.021),lamp);}
 if(id==2){c+=mix(vec3f(.009,.004,.008),vec3f(.034,.029,.041),lamp);}
 if(id==3){c+=mix(vec3f(-.008,-.004,-.002),vec3f(.013,.039,.045),lamp);}
 if(id==4){c+=mix(vec3f(-.015,-.013,-.013),vec3f(.038,.025,.017),lamp);}
 if(id==9){c+=vec3f(.020,.033,.021)*smoothstep(.18,.34,luma(c));}
 if(id==10){c+=vec3f(.012,.007,.003)*(1.-lamp);}
 if(id==11){c+=mix(vec3f(-.007,-.006,-.004),vec3f(.011,.014,.011),lamp);}
 if(id==13){c+=mix(vec3f(0.,.001,.003),vec3f(.021,.009,.005),lamp);}
 if(id==3){
  let leafLight=smoothstep(.18,.65,c.r);
  c+=mix(vec3f(-.052,-.039,-.027),vec3f(.058,.011,.003),leafLight);
 }
 if(id==4){c*=1.+.13*(lamp-.48);}
 if(id==7){c+=.187*(c-vec3f(.244,.19,.151));}
 if(id==13){c+=.135*(c-vec3f(.40,.338,.27));}
 if(id==14){c+=vec3f(.008,.001,.002);}
 if(id==15){c+=vec3f(.067,.032,.021);}
 if(id==16){c+=vec3f(.008,.012,.009);}
 // Square-root distance trades some near precision for stability at the far arcade.
 return vec4f(c,max(0.,1.-inverseSqrt(in.position.w)/6.));
}
struct Quad{
 @builtin(position) position:vec4f,
 @location(0) uv:vec2f,
}
@vertex fn fullVS(@builtin(vertex_index) i:u32)->Quad{
 var q:Quad;
 let uv=vec2f(f32((i<<1)&2u),f32(i&2u));
 q.position=vec4f(uv*vec2f(2.,-2.)+vec2f(-1.,1.),1.,1.);
 q.uv=uv;
 return q;
}
fn dome(ray:vec3f)->vec3f{
 let m=abs(ray);
 let adjust=.48284439; // 92-degree lenses with overlap at each edge
 if(ray.x<0.&&ray.z<0.&&m.y<=max(m.x,m.z)&&abs(m.x-m.z)<.034*max(m.x,m.z)){
    let a=textureSampleLevel(west,smoothSampler,.5+vec2f(-ray.z,-ray.y)*(adjust/m.x),0.).rgb;
    let b=textureSampleLevel(mountains,smoothSampler,.5+vec2f(ray.x,-ray.y)*(adjust/m.z),0.).rgb;
    return mix(a,b,smoothstep(-.033,.033,(m.z-m.x)/max(m.z,m.x)));
 }
 if(m.z>=max(m.x,m.y)){
  let v=vec2f(ray.x,-ray.y)*(adjust/m.z);
  if(ray.z<0.){return textureSampleLevel(mountains,smoothSampler,.5+v,0.).rgb;}
  return textureSampleLevel(south,smoothSampler,.5+v*vec2f(-1.,1.),0.).rgb;
 }
 if(m.x>=m.y){
  let v=vec2f(ray.z,-ray.y)*(adjust/m.x);
  if(ray.x>0.){return textureSampleLevel(east,smoothSampler,.5+v,0.).rgb;}
  return textureSampleLevel(west,smoothSampler,.5+v*vec2f(-1.,1.),0.).rgb;
 }
 let v=vec2f(ray.x,-ray.z)*(adjust/m.y);
 if(ray.y>0.){return textureSampleLevel(overhead,smoothSampler,.5+v,0.).rgb;}
 return textureSampleLevel(valley,smoothSampler,.5+v*vec2f(1.,-1.),0.).rgb;
}
struct Hill{
 @builtin(position) p:vec4f,
 @location(0) direction:vec3f,
 @location(1) depth:f32,
}
@vertex fn horizonVS(@location(0) word:u32,@builtin(vertex_index) i:u32)->Hill{
 let face=i/16641u;
 let x=f32(i%129u)/64.-1.;let y=f32((i/129u)%129u)/64.-1.;
 let rays=array<vec3f,6>(vec3f(x,-y,-1.),vec3f(1.,-y,x),vec3f(-x,-y,1.),vec3f(-1.,-y,-x),vec3f(x,1.,-y),vec3f(x,-1.,y));
 let ray=rays[face];
 let d=f32(word)*.0000005;
 let diff=vec3f(0.,1.68,-5.58)-cam.eye.xyz;
 let change=diff*(d*inverseSqrt(1.+dot(diff,diff)*.016));
 let projected=ray+length(ray)*change*inverseSqrt(1.+1.65*dot(change,change));
 let z=dot(projected,cam.heading.xyz);
 let clip=vec4f(dot(projected,cam.right.xyz)/cam.right.w,-dot(projected,cam.down.xyz)/cam.down.w,z*.999999,z);
 return Hill(clip,ray,d);
}
@fragment fn skyFS(q:Hill)->@location(0) vec4f{
 var ray=normalize(q.direction);
 let cloud=smoothstep(.1,.33,ray.y);
 ray.x+=sin(cam.eye.w*.052)*.0038*cloud*cam.display.y;
 let haze=smoothstep(-.06,.34,-ray.x)*smoothstep(-.45,-.01,ray.z);
 var light=dome(normalize(ray));
 // Recover the contrast of the valley as the visitor moves under the arch.
 let floor=smoothstep(.00026,.00144,q.depth);
 let filmic=(light-vec3f(.62,.596,.54))*(1.+.296*floor*(.116+haze))+vec3f(.62,.596,.54);
 return vec4f(max(filmic*(1.-.032*floor),vec3f(0.)),0.);
}
@group(0) @binding(13) var lightGrid:texture_3d<f32>;
@group(0) @binding(9) var preGrade:texture_2d<f32>;
@group(0) @binding(10) var transform:texture_3d<f32>;
fn luma(c:vec3f)->f32{return dot(c,vec3f(.299,.587,.114));}
@group(0) @binding(14) var liquid:texture_2d<f32>;
// The two advected frames contribute to optical depth in the same time interval.
// Composite once, independent of the order in which their triangles were packed.
fn overWater(p:vec2f,base:vec3f)->vec3f{
 if(cam.response[1].w<.5){return base;}
 let volume=textureSampleLevel(liquid,smoothSampler,p,0.);
 let tau=volume.a;
 let opacity=1.-exp(-tau);
 return mix(base,volume.rgb/max(.00008,tau),opacity);
}
fn sampleScene(p:vec2f)->vec3f{return overWater(p,textureSampleLevel(preGrade,smoothSampler,p,0.).rgb);}
override multisampled:bool=false;
fn edge(uv:vec2f, center:vec3f)->vec3f{
 // Directional reconstruction at silhouette edges leaves the plaster relief intact.
 let pixel=1./cam.display.zw;
 let d=pixel*select(.75,.71,multisampled);
 let a=sampleScene(uv-d);
 let b=sampleScene(uv+vec2f(d.x,-d.y));
 let c=sampleScene(uv+vec2f(-d.x,d.y));
 let e=sampleScene(uv+d);
 let L=vec4f(luma(a),luma(b),luma(c),luma(e));
 let l=luma(center);
 if(multisampled){
  // Four coverage samples already resolve silhouettes. Retain small changes
  // in relief and the glaze without a second edge reconstruction.
  return mix(center,(a+b+c+e)*.25,.197);
 }
 let low=min(min(min(L.x,L.y),min(L.z,L.w)),l);
 let high=max(max(max(L.x,L.y),max(L.z,L.w)),l);
 if(high-low<max(.042,high*.10)){return center;}
 let dir=vec2f(L.z+L.w-L.x-L.y,L.x+L.z-L.y-L.w);
 let f=max(.014,dot(L,vec4f(.023)))+min(abs(dir.x),abs(dir.y));
 let tangent=clamp(dir/f,vec2f(-5.),vec2f(5.))*pixel;
 let near=.5*(sampleScene(uv+tangent*.1667)+sampleScene(uv-tangent*.1667));
 let wide=near*.5+.25*(sampleScene(uv+tangent*.47)+sampleScene(uv-tangent*.47));
 let ld=luma(wide);
 return mix(center,select(wide,near,ld<low||ld>high),.82);
}
fn shutter(uv:vec2f, center:vec3f, inverseDepth:f32)->vec3f{
 if(cam.viewport.w<=0.){return center;}
 let scale=vec2f(cam.right.w,cam.down.w)*2.;
 let pos=(uv-.5)*scale;
 let yaw=cam.lens.x;let pitch=cam.lens.y;
 let forward=yaw*cam.viewport.y*pos.x-pitch*pos.y-cam.viewport.x*inverseDepth;
 let turn=vec2f(-yaw*(cam.viewport.y+cam.viewport.z*pos.y),pitch+yaw*cam.viewport.z*pos.x);
 let shift=(turn-pos*forward-cam.lens.zw*inverseDepth)/scale;
 let span=length(shift*cam.display.zw);
 if(span<.7){return center;}
 let v=shift*min(1.,18./span)*(1.-.16*smoothstep(5.,13.,span));
 if(span<5.5){
  let short=.25*(sampleScene(uv-.375*v)+sampleScene(uv+.375*v)+
                 sampleScene(uv-.125*v)+sampleScene(uv+.125*v));
  return mix(center,short,.827*smoothstep(.7,2.75,span));
 }
 let samples=(sampleScene(uv-.438*v)+sampleScene(uv+.438*v)+
              sampleScene(uv-.313*v)+sampleScene(uv+.313*v)+
              sampleScene(uv-.188*v)+sampleScene(uv+.188*v)+
              sampleScene(uv-.0625*v)+sampleScene(uv+.0625*v))*.125;
 return mix(center,samples,mix(.827,.984,smoothstep(5.5,13.,span)));
}
// The grade has subtle grain with greater variation in the red and
// green records. Hold it steady on a paused frame or with reduced motion.
fn grain(p:vec2f,level:f32)->vec3f{
 if(cam.response[0].w<.5||cam.display.x<.5){return vec3f(0.);}
 let step=u32(floor(cam.eye.w*24.+.0001)*cam.display.y);
 var n=u32(p.x)*1597334677u+u32(p.y)*3812015801u+step*2798796415u;
 n=(n^(n>>16u))*2246822519u;
 n=(n^(n>>13u))*3266489917u;
 n=n^(n>>16u);
 let v=(vec4f(vec4u(n,n>>8u,n>>16u,n>>24u)&vec4u(255u))-127.5)*.013532;
 let c=v.x*vec3f(.824,.853,.676)+v.yzw*vec3f(.567,.522,.737);
 let power=smoothstep(.022,.227,level)*(1.-.398*smoothstep(.555,.96,level));
 let size=clamp(sqrt(cam.display.w/576.),.74,1.32);
 return c*vec3f(1.65,1.99,1.105)*(power*size*0.94/255.);
}
@fragment fn printFS(q:Quad)->@location(0) vec4f{
 let original=textureSampleLevel(preGrade,smoothSampler,q.uv,0.);
 let z=36.*(1.-original.a)*(1.-original.a);
 let far=original.a<.013;
 var center=edge(q.uv,overWater(q.uv,original.rgb));
 var scene=shutter(q.uv,center,select(1./max(1.,z),0.,far));
 // As the camera pans, a coverage sample can straddle two receivers.
 // Taper local relighting where the shutter crosses a silhouette.
 let agreement=1.-.87*smoothstep(.018,.202,abs(luma(center)-luma(scene)));
 let light=normalize(vec3f(-.953,.698,-1.));
 let sunDist=dot(light,cam.heading.xyz);
 var veil=0.;
 if(sunDist>.18){
  let sunUV=.5+.5*vec2f(dot(light,cam.right.xyz)/cam.right.w,dot(light,cam.down.xyz)/cam.down.w)/sunDist;
  let angle=(q.uv-sunUV)*vec2f(cam.right.w,cam.down.w)*2.;
  let bound=max(abs(sunUV.x-.5),abs(sunUV.y-.5));
  let sunlit=smoothstep(.77,.986,luma(sampleScene(sunUV)));
  let mask=1.-smoothstep(.45,.66,bound);
  let glare=mask*sunlit*(.74*exp(-dot(angle,angle)*28.)+.28*exp(-dot(angle,angle)*4.5));
  veil=glare;
  scene=scene+(1.-scene)*glare*vec3f(.74,.626,.487);
 }
 let look=textureSampleLevel(transform,smoothSampler,clamp(scene,vec3f(0.),vec3f(1.))*(15./16.)+.5/16.,0.).rgb;

 // Lens shading, broad light falloff and highlight roll-off. The coefficients
 // are blended by eye position and viewing direction, independently of time.
 let gate=clamp((q.uv*2.-1.)*vec2f(cam.right.w,cam.down.w)*vec2f(19.5/18.,19.5*7./54.),vec2f(-1.22),vec2f(1.22));
 let x=gate.x;let y=gate.y;
 let l=(luma(look)-.37)*2.2;
 let warm=(look.r-look.g)*6.-.40;
 let blue=(look.b-look.g)*7.+.38;
 let t=cam.response;
 let adjustment=t[0]+l*t[1]+(l*l-.16)*t[2]+warm*t[3]+blue*t[4]+x*t[5]+y*t[6]+(x*x-.333)*t[7]+(y*y-.333)*t[8]+(x*y)*t[9]+(x*l)*t[10]+(y*l)*t[11]+(x*x*l)*t[12]+(y*y*l)*t[13];
 let shade=clamp(adjustment.rgb,vec3f(-.07843),vec3f(.0902));
 let bloom=veil*vec3f(.055,.068,.072);
 // A mild toe keeps the shaded gallery separate from the lighter stucco.
 let stock=look+shade+bloom;
 let value=luma(stock);
 let contrast=.027*(value-.308)*smoothstep(.016,.106,value)*(1.-smoothstep(.50,.81,value));
 // The inner cells store reflected light at fixed positions in the court.
 // The outer shell stores directional light beyond the terrace. Alpha is
 // a measured contrast change, so bright stone and foliage respond separately.
 let xy=(q.uv*2.-1.)*vec2f(cam.right.w,cam.down.w);
 let ray=cam.heading.xyz+cam.right.xyz*xy.x+cam.down.xyz*xy.y;
 let r=abs(ray);
 let exterior=ray/max(max(r.x,r.y),r.z);
 let local=(cam.eye.xyz+ray*z-vec3f(0.,5.,9.5))/vec3f(16.,8.,19.);
 let place=select(clamp(local,vec3f(-.864),vec3f(.864)),exterior,far);
 let cell=(place*vec3f(53.,27.,63.)+vec3f(53.5,27.5,63.5))/vec3f(107.,55.,127.);
 let grid=(textureSampleLevel(lightGrid,smoothSampler,cell,0.)-128./255.)*.25;
 let gain=clamp(((value+contrast)*255.-94.)/66.,-1.,1.5);
 let room=clamp(1.065*(grid.rgb+grid.w*gain),vec3f(-17./255.),vec3f(17./255.));
 let color=mix(scene,stock+vec3f(contrast)+room*agreement+grain(q.uv*cam.display.zw,value),cam.display.x);
 return vec4f(color,1.);
}
