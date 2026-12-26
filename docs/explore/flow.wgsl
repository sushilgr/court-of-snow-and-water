// Free surface and spray use the archived positions, velocities and air fraction.
// Each of the two bracketing meshes moves to the shutter time before compositing.
struct View {
 eye:vec4f, right:vec4f, down:vec4f, heading:vec4f, display:vec4f,
 weather:vec4f, lens:vec4f, viewport:vec4f,
 response:array<vec4f,14>,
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
 return vec4f(dot(d,cam.right.xyz)/cam.right.w,-dot(d,cam.down.xyz)/cam.down.w,z*1.000112-.043,z);
}
fn blend(i:u32)->vec2f{
 let preview=i>=4u;
 let f=select(cam.weather.x,cam.response[6].w,preview);
 let fade=select(cam.weather.y,cam.response[7].w,preview);
 let streaming=cam.response[5].w;
 let j=f32(i%2u);
 let w=select(1.-f,f,j>.5)*select(1.-streaming,streaming,preview);
 return vec2f((f-j)/24.,w*select(1.-fade,fade,(i%4u)>=2u));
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
 @location(1) normal:vec3f, @location(2) flow:vec3f, @location(3) opacity:vec3f,
}
@vertex fn waterVS(@location(0) pos:vec4i,@location(1) speed:vec4f,@builtin(instance_index) mesh:u32)->River{
 // Symmetric quadrature over the shutter keeps the integrated surface
 // brightness steady when switching between one, three and five samples.
 let fp=blend(mesh/5u);
 let taps=cam.response[4].w;
 let offset=f32(mesh%5u)-.5*(taps-1.);
 let dt=offset*cam.response[2].w/(taps*24.);
 let weight=select(select(.252-.026*offset*offset,.398-.097*offset*offset,taps<4.),1.,taps<2.);
 let velocity=(speed.xyz-.5)*16.;
 let n=oct(vec2f(f32(pos.w & 255),f32((pos.w>>8)&255))/255.);
 let t=fp.x+dt;
 // Ballistic acceleration belongs to detached water, not to supported pool surfaces.
 let fall=smoothstep(.6,2.6,abs(velocity.y));
 let world=vec3f(pos.xyz)/4096.+body+velocity*t-vec3f(0.,4.905*t*t*fall,0.);
 return River(project(world),world,n,velocity,vec3f(speed.w,fp.y,weight));
}
@group(0) @binding(5) var behind:texture_2d<f32>;
fn probeUV(d:vec3f)->vec2f{
 return vec2f(.5+atan2(d.z,d.x+.0000001)*.159154943,acos(clamp(d.y,-1.,1.))*.318309886);
}
// The two original court probes are 0.975 and 2.46 metres above the paving.
@group(0) @binding(3) var reflectedLight:texture_2d_array<f32>;
@group(0) @binding(4) var angular:sampler;
fn surroundings(uv:vec2f,y:f32,lod:f32)->vec4f{
 return mix(textureSampleLevel(reflectedLight,angular,uv,0,lod),textureSampleLevel(reflectedLight,angular,uv,1,lod),y);
}
@fragment fn waterFS(a:River)->@location(0) vec4f{
 let view=normalize(cam.eye.xyz-a.world);
 // Longitudinal detail follows the jet. All capillary frequencies meet
 // at the five-second seam. Suppress wavelengths shorter than a pixel.
 let wet=normalize(a.normal+vec3f(.00001));
 let p=a.world*61.;
 let t=cam.eye.w*1.25663706144;
 let u=dot(p,vec3f(.772,.19,-.91))+t*4.;
 let v=dot(p,vec3f(.63,.43,.852))+t*6.;
 let detail=1.-smoothstep(.83,3.15,max(fwidth(u),fwidth(v)));
 let fold=sin(u+.66*sin(v*.48));
 let twist=cos(v+1.32*fold);
 let noise=vec3f(fold,.48*twist-.24*fold,twist);
 let air=smoothstep(.01,.93,a.opacity.x);
 let motion=smoothstep(.3,4.,length(a.flow));
 var n=normalize(wet+noise*(.023+.039*motion+.025*air)*detail);
 n=n*select(-1.,1.,dot(n,view)>=0.);
 let facing=clamp(abs(dot(n,view)),0.,1.);
 let fresnel=.02037+.97963*pow(1.-facing,5.);
 let reflection=reflect(-view,n);
 let spread=clamp(.255*(length(dpdx(reflection))+length(dpdy(reflection))),0.,1.);
 let mipLevel=clamp(1.18+3.35*spread+.85*air,1.18,4.45);
 let bearing=probeUV(reflection);
 let altitude=smoothstep(.975,2.46,a.world.y);
 let capture=surroundings(bearing,altitude,mipLevel);
 let radiance=exp2(capture.rgb*3.45)-1.;
 let rd=clamp(dot(sun,reflection),.0,1.);
 let exponent=mix(318.,37.,spread);
 let spec=pow(rd,exponent)*exponent*.112+pow(rd,41.)*2.1;
 let warm=vec3f(1.,.753,.531);
 let spark=warm*(spec*(.315+1.03*capture.a)+.147*pow(rd,9.));
 let phi=.5*acos(clamp(dot(-sun,view),-.999,.999));
 let incidence=atan2(1.333*sin(phi),1.333*cos(phi)-1.);
 let toSource=normalize(sun-dot(view,sun)*view+vec3f(.000001));
 let exitNormal=cos(incidence)*view-sin(incidence)*toSource;
 let focus=mix(282.,40.,spread);
 let transmission=pow(clamp(dot(exitNormal,n),0.,1.),focus)*.069*focus*max(0.,cos(incidence))*(1.-.80*air);
 let scatter=(vec3f(.54)+warm*max(0.,dot(n,sun))*1.18)*vec3f(.816,.924,.962)*air;
 // Index 1.333. Project a short refracted segment into the opaque
 // court, rejecting any foreground step which crosses the water.
 let ray=refract(-view,n,.75018755);
 let bend=ray+view;
 let slope=vec2f(dot(bend,cam.right.xyz),dot(bend,cam.down.xyz));
 let scale=.5/vec2f(cam.right.w,cam.down.w);
 let dz=.029+.034*(1.-facing)+.013*motion;
 let delta=clamp(slope*dz*scale*a.clip.w*cam.display.zw,vec2f(-10.),vec2f(10.));
 let uv=a.clip.xy/cam.display.zw;
 let shifted=textureSampleLevel(behind,poolFilter,uv+delta/cam.display.zw,0.);
 let z=36.*(1.-shifted.a)*(1.-shifted.a);
 let safe=smoothstep(-.14,.02,z-1./a.clip.w);
 let source=mix(textureSampleLevel(behind,poolFilter,uv,0.).rgb,shifted.rgb,safe);
 let transmitted=source*vec3f(.911,.965,.982)+vec3f(.013,.022,.026);
 let light=radiance*(fresnel+.048*spread+.025)+spark*.72+transmission*warm*.51+scatter*.344;
 // The film's narrow bright ribbons are less than one pixel across
 // against the mountains. Integrate their highlight over the pixel.
 let distance=length(cam.eye.xyz-a.world);
 let fine=smoothstep(2.6,8.3,distance);
 let high=smoothstep(1.66,3.12,a.world.y);
 let l=light*(6.97+1.05*fine+.76*high);
 let sheen=pow(max(vec3f(.0),l/(l+vec3f(.86))),vec3f(.426))*vec3f(1.055,1.035,.998);
 let glint=max(spec,transmission);
 let silver=clamp(.561+.322*sqrt(fresnel)+.31*air+.34*glint+.096*fine+.081*high,.46,.984);
 let color=mix(transmitted,sheen,silver)+vec3f(.191,.187,.169)*pow(1.-facing,2.71)+white*high*(.037+.037*fine);
 // Accumulate optical depth independently of triangle order and time
 // sample count. Splitting one sample into two must not change its density.
 let range=length(cam.eye.xyz-vec3f(0.,1.55,4.8));
 let coverage=1.-.294*smoothstep(6.35,15.,range);
 let alpha=clamp(.247+.506*pow(fresnel,.78)+.351*air+.141*glint+.014*fine+.026*high,.03,.865);
 let tau=-log(1.-alpha*coverage)*a.opacity.y*a.opacity.z;
 return vec4f(color*tau,tau);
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
 let mid=vec3f(pos.xyz)/4096.+body+fp.x*v-vec3f(0.,4.905*fp.x*fp.x*(1.-smoothstep(.09,.35,attributes.y)),0.);
 let ray=mid-cam.eye.xyz;
 let distance=length(ray);
 let mist=attributes.y>.85;
 let radius=attributes.x*select(.01325,.159,mist);
 let realSize=max(radius,cam.down.w*distance*1.42/cam.display.w);
 let velocity=vec2f(dot(cam.right.xyz,v),dot(cam.down.xyz,v));
 let along=normalize(velocity+vec2f(.0001,.0002));
 let across=vec2f(along.y,-along.x);
 let offset=(across*q.x+along*q.y)*realSize+along*q.y*(.0016+.012*cam.response[2].w)*length(velocity);
 let p=mid+cam.right.xyz*offset.x+cam.down.xyz*offset.y;
 let weight=speed.w*fp.y*(radius/max(realSize,.000001));
 let seed=fract(dot(vec3f(pos.xyz),vec3f(.01,.0237,.0313)));
 return Drop(project(p),q,vec3f(weight,attributes.y,seed));
}
@fragment fn sprayFS(s:Drop)->@location(0) vec4f{
 let r=dot(s.uv,s.uv);
 if(r>1.){discard;}
 if(s.gain.y>.85){
  let tau=s.gain.x*.136*(1.-r)*(1.-r);
  return vec4f((white*.65+sky*.32)*tau,tau);
 }
 let center=length(s.uv-vec2f(-.3,-.38));
 let rim=smoothstep(.38,.94,r);
 let spec=pow(max(0.,1.-center),3.2);
 let foam=smoothstep(.09,.35,s.gain.y);
 let col=mix(vec3f(.788,.803,.768)+(.5*rim+spec)*white,.5*white+.53*sky,foam);
 let tau=(.505+.36*foam+.314*rim+.62*spec)*s.gain.x*(1.-smoothstep(.61,1.,r));
 return vec4f(col*tau,tau);
}
struct Basin{
 @builtin(position) clip:vec4f,@location(0) world:vec3f, @location(1) uv:vec2f,
 @location(2) relative:vec2f, @location(3) @interpolate(flat) layer:u32,
}
@group(0) @binding(6) var highWater:texture_2d_array<f32>;
fn measured(uv:vec2f)->vec2f{
 let frame=cam.weather.z*2.;
 let i=i32(floor(frame));
 return mix(textureSampleLevel(highWater,poolFilter,uv,i,0.).rg,
  textureSampleLevel(highWater,poolFilter,uv,(i+1)%120,0.).rg,fract(frame));
}
fn ripples(uv:vec2f)->vec4f{
 let k=i32(floor(cam.weather.z));
 var wave=mix(textureSampleLevel(impacts,poolFilter,uv,k,0.),
  textureSampleLevel(impacts,poolFilter,uv,(k+1)%i32(cam.weather.w),0.),fract(cam.weather.z));
 if(cam.response[5].w>0.){
  let phase=cam.response[8].w;
  let j=i32(floor(phase));
  let before=mix(textureSampleLevel(impacts,poolFilter,uv,j,0.),
   textureSampleLevel(impacts,poolFilter,uv,(j+1)%10,0.),fract(phase));
  wave=mix(wave,before,cam.response[5].w);
 }
 return wave;
}
@vertex fn poolVS(@builtin(vertex_index)i:u32,@builtin(instance_index)k:u32)->Basin{
 let level=array<f32,3>(.588,1.976,2.838);
 let outer=array<f32,3>(1.835,.751,.402);
 let centers=array<vec2f,3>(vec2f(128.,128.),vec2f(64.,320.),vec2f(176.,304.));
 let halfSize=array<f32,3>(125.5,61.5,45.5);
 let dim=array<u32,3>(96u,56u,40u)[k];
 let q=2.*vec2f(f32(i%(dim+1u)),f32(i/(dim+1u)))/f32(dim)-1.;
 let uv=(centers[k]+q*halfSize[k])/vec2f(256.,384.);
 var h=ripples(uv).r;
 if(cam.response[3].w>0.){h=mix(h,measured(uv).r,cam.response[3].w);}
 let height=.08*(h-.5)*(1.-smoothstep(.91,1.,length(q)));
 let w=vec3f(q.x*outer[k],level[k]+height,q.y*outer[k])+body;
 return Basin(project(w),w,uv,q,k);
}
@fragment fn poolFS(b:Basin)->@location(0) vec4f{
 let rad=length(b.relative);
 let inner=array<f32,3>(.2365,.2517,.1617);
 var wave=ripples(b.uv);
 let weight=cam.response[3].w;
 if(weight>0.){
  // Physical derivative of an 80 mm height range. Each tier has its own voxel pitch.
  let step=vec2f(1./256.,1./384.)*1.28;
  let slope=array<f32,3>(251./3.67,123./1.502,91./.804)[b.layer];
  let q=measured(b.uv);
  let dx=measured(b.uv+vec2f(step.x,0.)).x-measured(b.uv-vec2f(step.x,0.)).x;
  let dz=measured(b.uv+vec2f(0.,step.y)).x-measured(b.uv-vec2f(0.,step.y)).x;
  let gb=vec2f(.5)-(.08*.53*slope/2.56)*vec2f(dx,dz);
  wave=mix(wave,vec4f(q.x,gb,q.y),weight);
 }
 let t=cam.eye.w*1.25663706144;
 let p=(b.world.xz-body.xz)*26.8;
 let dir=b.relative/max(rad,.0001);
 let r=length(p);
 let s=dot(p,vec2f(.845,-1.108))+t*3.;
 let g=dot(p,vec2f(-.42,1.08))-t*2.;
 let subpixel=1.-smoothstep(1.,3.2,max(fwidth(s),fwidth(g)));
 let ripple=sin(1.376*r-t*6.+1.52*sin(.31*s)+.82*sin(.34*g));
 let drift=vec2f(sin(s+.94*sin(.83*g)),cos(g+1.34*sin(.726*s)));
 let foam=wave.a;
 let envelope=.019+.064*foam;
 let flat=(wave.gb-.5)/.53+(.69*drift+.83*ripple*dir)*envelope*subpixel;
 let n=normalize(vec3f(flat.x,1.,flat.y));
 let view=normalize(cam.eye.xyz-b.world);
 let air=.0204+.9796*pow(1.-clamp(abs(dot(n,view)),0.,1.),5.);
 let rd=reflect(-view,n);
 let spread=clamp(.36*(length(dpdx(rd))+length(dpdy(rd))),0.,1.);
 if(rad>1.||rad<inner[b.layer]){discard;}
 let capture=surroundings(probeUV(rd),smoothstep(.975,2.46,b.world.y),1.45+2.7*spread+foam);
 let field=exp2(3.45*capture.rgb)-1.;
 let reflected=pow((field+.0005)/(field+vec3f(.73)),vec3f(.455))*vec3f(1.03,1.02,.993);
 let shade=smoothstep(inner[b.layer]-.006,inner[b.layer]+.197,rad)*(1.-smoothstep(.864,1.,rad));
 let eddy=sin(.045*s+.09*g+.57*drift.y)+.36*drift.x;
 let bed=mix(vec3f(.122,.172,.163),vec3f(.209,.317,.304),.37+.17*eddy+.14*wave.r)*(.69+.36*shade);
 let surface=mix(bed,reflected,.139+air*.84);
 let lobe=pow(max(0.,dot(rd,sun)),mix(289.,46.,spread))*(.17+capture.a*1.2);
 let color=mix(surface+vec3f(1.,.806,.577)*lobe,sky*.43+white*.47,clamp(foam*(.658+.274*drift.x),0.,1.));
 return vec4f(color,max(0.,1.-inverseSqrt(b.clip.w)/6.));
}
