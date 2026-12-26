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
 return vec4f(dot(d,cam.right.xyz)/cam.right.w,-dot(d,cam.down.xyz)/cam.down.w,z*1.000112-.043,z);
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
 @location(1) normal:vec3f, @location(2) flow:vec3f, @location(3) opacity:vec3f,
}
@vertex fn waterVS(@location(0) pos:vec4i,@location(1) speed:vec4f,@builtin(instance_index) mesh:u32)->River{
 // At film speed, integrate the same velocity field at three shutter
 // times. The compact and free cameras use a single centred sample.
 let fp=blend((mesh/3u)%4u);
 let tap=mesh%3u;
 let stagger=select(select(0.,-1.,tap==1u),1.,tap==2u);
 let dt=stagger*cam.viewport.w*(.33333333/24.);
 let weight=select(select(.42,.29,tap>0u),1.,cam.viewport.w<=0.||mesh>=12u);
 let velocity=(speed.xyz-.5)*16.;
 let n=oct(vec2f(f32(pos.w & 255),f32((pos.w>>8)&255))/255.);
 let world=vec3f(pos.xyz)/4096.+body+velocity*(fp.x+dt);
 return River(project(world),world,n,velocity,vec3f(speed.w,fp.y,weight));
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
// The two original court probes are 0.975 and 2.46 metres above the paving.
@group(0) @binding(3) var reflectedLight:texture_2d_array<f32>;
@group(0) @binding(4) var angular:sampler;
fn surroundings(uv:vec2f,y:f32,lod:f32)->vec4f{
 return mix(textureSampleLevel(reflectedLight,angular,uv,0,lod),textureSampleLevel(reflectedLight,angular,uv,1,lod),y);
}
@fragment fn waterFS(a:River)->@location(0) vec4f{
 let view=normalize(cam.eye.xyz-a.world);
 let p=a.world*92.;
 let t=cam.eye.w*1.256637;
 let s=sin(p.x*1.176+.78*p.z+.219*p.y+t*25.+1.07*sin(p.z*.45+t*3.));
 let h=sin(p.x*.76-.61*p.z+.385*p.y+t*32.+1.71*sin(p.x*.22+p.y*.113+t*10.));
 let r=sin(.58*p.x+.835*p.z+.442*p.y+1.18*s+t*34.);
 let capillary=vec3f(s+.485*r,r-.69*h,h-.492*s);

 // Stretch the capillaries along the measured velocity. Attenuate detail
 // below the pixel scale before it reaches the specular response.
 let wet=normalize(a.normal+vec3f(.00001));
 let across=normalize(cross(wet,a.flow)+vec3f(.001,.00016,-.001));
 let down=cross(across,wet);
 let qx=p.x*3.78+.73*p.z+p.y*.635+25.*t+1.17*s;
 let qy=p.z*3.47-.91*p.x-p.y*.947-33.*t+.947*r;
 let fade=1.-smoothstep(1.15,4.4,max(fwidth(qx),fwidth(qy)));
 let sw=sin(qx+1.13*sin(qy));
 let cw=cos(qy-1.5*sin(qx));
 let chop=fade*((sw+.339*cw)*across+.642*cw*down);
 let air=clamp(pow(max(a.opacity.x,0.),1.24)*1.071,0.,1.);
 let energy=clamp(.23+.81*air+.084*length(a.flow),0.,1.);
 var n=normalize(wet+(.023+.041*energy)*capillary+(.029+.091*energy)*chop);
 n=n*sign(dot(n,view)+.000001);
 let facing=clamp(abs(dot(n,view)),0.,1.);
 let fresnel=.02037+.97963*pow(1.-facing,5.);
 let reflection=reflect(-view,n);
 let spread=clamp(.15*(length(dpdx(reflection))+length(dpdy(reflection))),0.,1.);
 let mipLevel=clamp(1.18+3.35*spread+.85*air,1.18,4.45);
 let bearing=vec2f(.5+atan2(reflection.z,reflection.x+.0000001)*.159154943,acos(clamp(reflection.y,-1.,1.))*.318309886);
 let altitude=smoothstep(.975,2.46,a.world.y);
 let capture=surroundings(bearing,altitude,mipLevel);
 let radiance=exp2(capture.rgb*3.45)-1.;
 let rd=clamp(dot(sun,reflection),.0,1.);
 let exponent=mix(706.,46.,spread);
 let spec=pow(rd,exponent)*exponent*.247+pow(rd,43.)*3.78;
 let warm=vec3f(1.,.753,.531);
 let spark=warm*(spec*(.315+1.03*capture.a)+.147*pow(rd,9.));
 let phi=.5*acos(clamp(dot(-sun,view),-.999,.999));
 let incidence=atan2(1.333*sin(phi),1.333*cos(phi)-1.);
 let toSource=normalize(sun-dot(view,sun)*view+vec3f(.000001));
 let exitNormal=cos(incidence)*view-sin(incidence)*toSource;
 let focus=mix(490.,54.,spread);
 let transmission=pow(clamp(dot(exitNormal,n),0.,1.),focus)*.069*focus*max(0.,cos(incidence))*(1.-.80*air);
 let scatter=(vec3f(.54)+warm*max(0.,dot(n,sun))*1.18)*vec3f(.816,.924,.962)*air;
 let glow=radiance*(fresnel+.059*spread+.024)+spark*.914+transmission*warm*.546+scatter*.425;
 let intensity=glow*7.75;
 let caustic=pow(max(vec3f(.0),intensity/(intensity+vec3f(.86))),vec3f(.405))*(vec3f(1.079,1.05,.978)+vec3f(.098,.05,.018)*smoothstep(.14,.84,-view.x))+vec3f(.218,.226,.208)*pow(1.-facing,2.);
 let glint=max(spec,transmission);
 let alpha=clamp(.187+.674*pow(fresnel,.73)+air*.426+glint*.125,.03,.92)*a.opacity.y;
 // Match the integrated transparency when the samples coincide.
 // A narrowing jet covers less than one pixel in the entry gallery.
 let range=length(cam.eye.xyz-vec3f(0.,1.55,4.8));
 let coverage=1.-0.365*smoothstep(6.35,15.,range);
 let opacity=1.-pow(1.-alpha*coverage,a.opacity.z);
 return vec4f(caustic,opacity);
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
 let radius=attributes.x*select(.01235,.157,mist);
 let realSize=max(radius,cam.down.w*distance*1.42/cam.display.w);
 let velocity=vec2f(dot(cam.right.xyz,v),dot(cam.down.xyz,v));
 let along=normalize(velocity+vec2f(.0001,.0002));
 let across=vec2f(along.y,-along.x);
 let offset=(across*q.x+along*q.y)*realSize+along*q.y*.0058*length(velocity);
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
 return vec4f(col,(.47+.29*foam+.31*rim+.45*spec)*s.gain.x);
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
 let color=mix(surface+vec3f(.118,.069,.014),sky*.65+white*.35,clamp(wave.a*(.78+.29*w.x),0.,1.));
 return vec4f(color+white*lobe*2.,.77+air*.21);
}
