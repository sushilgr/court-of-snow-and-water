// Free surface and spray use the archived positions, velocities and air fraction.
// Each of the two bracketing meshes moves to the shutter time before compositing.
struct View {
 eye:vec4f, right:vec4f, down:vec4f, heading:vec4f, display:vec4f,
 weather:vec4f, lens:vec4f, viewport:vec4f,
}
@group(0) @binding(0) var<uniform> cam:View;
@group(0) @binding(1) var poolFilter:sampler;
@group(0) @binding(2) var impacts:texture_2d_array<f32>;
const sun=vec3f(-.615,.451,-.647);
const body=vec3f(0.,0.,4.8);
const white=vec3f(1.,.946,.784);
const sky=vec3f(.665,.826,.885);
fn project(world:vec3f)->vec4f{
 let d=world-cam.eye.xyz;let z=dot(d,cam.heading.xyz);
 return vec4f(dot(d,cam.right.xyz)/cam.right.w,-dot(d,cam.down.xyz)/cam.down.w,z*1.001-.043,z);
}
fn blend(i:u32)->vec2f{
 let f=cam.weather.x;
 let fade=cam.weather.y;
 let j=f32(i%2u);
 let w=select(1.-f,f,j>.5);
 return vec2f((f-j)/24.,w*select(1.-fade,fade,i>=2u));
}
fn oct(unit:vec2f)->vec3f{
 let p=unit*2.-1.;
 var n=vec3f(p,1.-abs(p.x)-abs(p.y));
 let t=max(-n.z,0.);
 n.x+=select(t,-t,n.x>=0.);
 n.y+=select(t,-t,n.y>=0.);
 return normalize(n);
}
struct River{
 @builtin(position) clip:vec4f, @location(0) world:vec3f,
 @location(1) normal:vec3f, @location(2) flow:vec3f, @location(3) opacity:vec2f,
}
@vertex fn waterVS(@location(0) pos:vec4i,@location(1) speed:vec4f,@builtin(instance_index) mesh:u32)->River{
 let fp=blend(mesh);
 let velocity=(speed.xyz-.5)*16.;
 let n=oct(vec2f(f32(pos.w & 255),f32((pos.w>>8)&255))/255.);
 let world=vec3f(pos.xyz)/4096.+body+velocity*fp.x;
 return River(project(world),world,n,velocity,vec2f(speed.w,fp.y));
}
fn through(n:vec3f,view:vec3f)->vec3f{
 let reflection=reflect(-view,n);
 let air=smoothstep(-.35,.46,reflection.y);
 let skyColor=mix(vec3f(.265,.205,.15),sky,air);
 let beam=max(dot(reflection,sun),0.);
 let haze=pow(beam,6.)*.58;
 let caustic=pow(beam,64.)*2.8;
 return skyColor+white*(haze+caustic);
}
@fragment fn waterFS(a:River)->@location(0) vec4f{
 let view=normalize(cam.eye.xyz-a.world);
 let p=a.world*92.;
 let t=cam.eye.w*1.256637;
 let s=sin(p.x*1.176+.78*p.z+.219*p.y+t*25.+1.07*sin(p.z*.45+t*3.));
 let h=sin(p.x*.76-.61*p.z+.385*p.y+t*32.+1.71*sin(p.x*.22+p.y*.113+t*10.));
 let r=sin(.58*p.x+.835*p.z+.442*p.y+1.18*s+t*34.);
 let capillary=vec3f(s+.485*r,r-.69*h,h-.492*s);
 var n=normalize(a.normal+.082*capillary+vec3f(.0001));
 n=select(n,-n,dot(n,view)<0.);
 let facing=clamp(abs(dot(n,view)),.0,1.);
 let fresnel=.02037+.97963*pow(1.-facing,5.);
 let air=clamp(pow(max(a.opacity.x,0.),1.24)*1.071,0.,1.);
 let v=length(a.flow);
 let refraction=refract(-view,n,.7517);
 let glint=pow(max(0.,dot(-normalize(.4*sun+view),refraction)),47.);
 let reflected=through(n,view);
 let spec=pow(max(0.,dot(reflect(-view,n),sun)),50.);
 let bright=white*(spec*2.9+.29*glint+.07*max(.0,n.y));
 let col=mix(vec3f(.25,.465,.515),reflected,.55+fresnel*.41)+bright+sky*.118;
 let tint=smoothstep(-.45,.8,dot(view,vec3f(-.98,.02,-.16)));
 let silver=mix(vec3f(.93,.961,.927),vec3f(1.,.94,.776),tint);
 let caustic=mix(col*vec3f(1.13,1.01,.937)+.09,silver,.51+.39*air);

 let alpha=clamp(.237+.691*fresnel+air*.61+min(.135,v*.025)+.132*glint+spec*.48,.03,.96)*a.opacity.y;
 return vec4f(caustic,alpha);
}
fn square(k:u32)->vec2f{
 let a=array<vec2f,6>(vec2f(-1.,-1.),vec2f(-1.,1.),vec2f(1.,1.),vec2f(-1.,-1.),vec2f(1.,1.),vec2f(1.,-1.));
 return a[k%6u];
}
struct Drop{
 @builtin(position) clip:vec4f, @location(0) uv:vec2f, @location(1) gain:vec3f,
}
@vertex fn sprayVS(@location(0) pos:vec4i,@location(1) speed:vec4f,@builtin(vertex_index) i:u32)->Drop{
 let fp=blend(i/6u);let q=square(i);
 let attributes=vec2f(f32(pos.w&255),f32((pos.w>>8)&255))/255.;
 let v=(speed.xyz-.5)*16.;
 let mid=vec3f(pos.xyz)/4096.+body+fp.x*v;
 let ray=mid-cam.eye.xyz;
 let distance=length(ray);
 let mist=attributes.y>.85;
 let radius=attributes.x*select(.019,.177,mist);
 let realSize=max(radius,cam.down.w*distance*1.42/cam.display.w);
 let velocity=vec2f(dot(cam.right.xyz,v),dot(cam.down.xyz,v));
 let along=normalize(velocity+vec2f(.0001,.0002));
 let across=vec2f(along.y,-along.x);
 let offset=(across*q.x+along*q.y)*realSize+along*q.y*.0023*length(velocity);
 let p=mid+cam.right.xyz*offset.x+cam.down.xyz*offset.y;
 let weight=speed.w*fp.y*(radius/max(realSize,.000001));
 let seed=fract(dot(vec3f(pos.xyz),vec3f(.01,.0237,.0313)));
 return Drop(project(p),q,vec3f(weight,attributes.y,seed));
}
@fragment fn sprayFS(s:Drop)->@location(0) vec4f{
 let r=dot(s.uv,s.uv);
 if(r>1.){discard;}
 if(s.gain.y>.85){
  return vec4f(white*.7+sky*.31,s.gain.x*.181*(1.-r)*(1.-r));
 }
 let center=length(s.uv-vec2f(-.3,-.38));
 let rim=smoothstep(.38,.94,r);
 let spec=pow(max(0.,1.-center),5.);
 let foam=smoothstep(.09,.35,s.gain.y);
 let col=mix(vec3f(.788,.803,.768)+(.5*rim+spec)*white,.5*white+.53*sky,foam);
 return vec4f(col,(.81+.3*foam+.24*rim+.42*spec)*s.gain.x);
}
struct Basin{
 @builtin(position) clip:vec4f,@location(0) world:vec3f, @location(1) uv:vec2f,
 @location(2) relative:vec2f, @location(3) @interpolate(flat) layer:u32,
}
@vertex fn poolVS(@builtin(vertex_index)i:u32,@builtin(instance_index)k:u32)->Basin{
 let level=array<f32,3>(.588,1.976,2.838);
 let outer=array<f32,3>(1.835,.751,.402);
 let centers=array<vec2f,3>(vec2f(128.,128.),vec2f(64.,320.),vec2f(176.,304.));
 let halfSize=array<f32,3>(125.5,61.5,45.5);
 let q=square(i);
 let w=vec3f(q.x*outer[k],level[k],q.y*outer[k])+body;
 return Basin(project(w),w,(centers[k]+q*halfSize[k])/vec2f(256.,384.),q,k);
}
@fragment fn poolFS(b:Basin)->@location(0) vec4f{
 let rad=length(b.relative);
 let inner=array<f32,3>(.2365,.2517,.1617);
 if(rad>1.||rad<inner[b.layer]){discard;}
 let i=i32(floor(cam.weather.z));
 let wave=mix(textureSampleLevel(impacts,poolFilter,b.uv,i,0.),
   textureSampleLevel(impacts,poolFilter,b.uv,(i+1)%i32(cam.weather.w),0.),fract(cam.weather.z));
 let t=cam.eye.w;
 let p=b.world.xz*23.8;
 let w=vec2f(sin(p.x*1.71+2.*p.y+t*7.53982),cos(p.y*1.18-p.x+t*6.283185));
 let flat=(wave.gb-.5)/.53+w*(.024+.087*wave.a);
 let n=normalize(vec3f(flat.x,1.,flat.y));
 let view=normalize(cam.eye.xyz-b.world);
 let air=.018+.982*pow(1.-clamp(abs(dot(n,view)),0.,1.),5.);
 let reflected=through(n,view);
 let cool=mix(vec3f(.067,.133,.134),vec3f(.112,.24,.28),.52+.3*w.x*w.y);
 let caustic=.53+.47*sin(3.*p.x+2.*p.y+.33*sin(.61*p.x)+t*2.2);
 let shade=smoothstep(.21,.56,rad)*(1.-smoothstep(.85,1.,rad));
 let surface=mix(.09*reflected+cool*(.64+.44*shade+.108*caustic),reflected,air*.53);
 let lobe=pow(max(0.,dot(reflect(-view,n),sun)),162.);
 let color=mix(surface,sky*.65+white*.35,clamp(wave.a*(.78+.29*w.x),0.,1.));
 return vec4f(color+white*lobe*2.,.77+air*.21);
}
