// The compatibility path uses the same WebAssembly camera, mesh, lens probes,
// leaf transforms and water as WebGPU. Coordinates enter the final pass top-down.
export const header = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DArray;
precision highp sampler3D;
layout(std140) uniform Camera {
 vec4 eye,rt,dn,heading,display,weather,lens,shutter;
 vec4 response[14];
};
const vec3 sun=vec3(-.615,.451,-.647);
const vec3 ivory=vec3(1.,.946,.784);
const vec3 sky=vec3(.665,.826,.885);
vec4 project(vec3 p) {
 vec3 d=p-eye.xyz; float z=dot(d,heading.xyz);
 return vec4(dot(d,rt.xyz)/rt.w,-dot(d,dn.xyz)/dn.w,z*1.002-.086,z);
}
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
`;

export const court = [`
layout(location=0)in ivec4 p;
layout(location=1)in vec4 tint;
layout(location=2)in vec2 coord;
out vec3 col,world;
out vec2 uv,detail;
flat out int layer,id;
void main(){
 vec3 w=vec3(p.xyz)*.0008;
 id=p.w;
 float k=1.;
 if((id>0&&id<6)||id==12){
  float t=eye.w,phase=w.x*1.34+w.z*.88+w.y*.26;
  float breeze=sin(t*1.12+phase)+.38*sin(t*2.1+w.z*1.9+w.y*.69)+.22*sin(t*.43+phase*.58);
  float span=.013;
  if(id==3)span=.087*smoothstep(.25,6.,w.y);
  if(id==4)span=.062*smoothstep(2.6,6.,w.y);
  if(id==5||id==12)span=.04*(1.-smoothstep(2.7,7.23,w.y));
  w+=display.y*span*(.44+.56*smoothstep(.2,1.18,w.y))*vec3(breeze,.19*sin(.9*phase+t),.59*sin(t*1.35+phase));
  k+=.022*display.y*sin(17.5*w.x+w.z*10.+t*1.83);
 }
 gl_Position=project(w);
 col=tint.rgb*k;world=w;uv=coord;layer=int(round(tint.a*255.))-1;
 ivec3 ink=ivec3(round(tint.xyz*255.));
 vec2 a=vec2(ink.r+(ink.b&15)*256,ink.g+(ink.b>>4)*256)/vec2(32.,256.);
 detail=layer>=0?a:uv*vec2(65535./511.,65535./4095.);
 detail.y=1.-detail.y;
}
`,`
in vec3 col,world;
in vec2 uv,detail;
flat in int layer,id;
uniform sampler2DArray lighting,tiles;
out vec4 pixel;
void main(){
 vec2 dx=dFdx(uv),dy=dFdy(uv),ux=dFdx(detail),uy=dFdy(detail);
 vec3 wx=dFdx(world),wy=-dFdy(world);
 float size=max(length(wx),length(wy));
 vec3 c=col;
 if(layer>=0)c=textureGrad(lighting,vec3(uv,layer),dx*.78,dy*.78).rgb;
 vec3 view=normalize(eye.xyz-world),n=normalize(cross(wx,wy)+vec3(1e-10));
 float rim=1.-abs(dot(n,view));
 if(id>=12){
  vec3 ink=textureGrad(tiles,vec3(detail,id-12),ux,uy).rgb;
  if(id==12){
   float e=clamp((c.r+c.g+c.b)*1.3,.18,1.2);
   c=mix(c*vec3(.77,.94,1.36),ink*vec3(.67,.50,.41)*e,.53+.34*smoothstep(.12,.55,ink.r))+vec3(.057,.049,.061)*rim;
  }else{
   float a=clamp(luma(c)/max(.26,luma(ink)),.21,1.38);
   c=mix(c,ink*vec3(1.13,.98,.85)*a,(id==15?.53:.41)*(1.-.5*smoothstep(.008,.035,size)));
  }
 }
 if(size<.025){
  vec3 axis=abs(n),a=vec3(1.,0.,0.),b=vec3(0.,1.,0.);
  if(axis.y>=max(axis.x,axis.z))b=vec3(0.,0.,1.);
  else if(axis.x>axis.z)a=vec3(0.,0.,1.);
  bool leaf=id>=1&&id<=4,metal=id==7||id==6;
  int mat=leaf?8:metal?7:(id==8||id==9)?5:6;
  float s=leaf?5.85:1.74;
  vec3 sampleRGB=textureGrad(tiles,vec3(vec2(dot(a,world),dot(b,world))*s,mat),
   vec2(dot(a,wx),dot(b,wx))*s,vec2(dot(a,wy),dot(b,wy))*s).rgb;
  float r=sampleRGB.b, rough=r-(leaf?.555:metal?.318:mat==5?.215:.63);
  vec2 relief=sampleRGB.xy-.5;
  float f=1.-smoothstep(.006,.025,size);
  c*=clamp(1.+((relief.x*.55-relief.y*.43)*(leaf?1.4:3.36)+rough*.26)*f,.79,1.22);
  if(metal||id==8||id==9||id==15){
   vec3 h=normalize(sun+view);
   float spec=pow(abs(dot(h,normalize(n+(a*relief.x+b*relief.y)*2.))),mix(120.,20.,r));
   c+=vec3(1.,.864,.648)*smoothstep(.1,.52,c.r)*(spec*.144+.043*pow(max(rim,0.),4.))*f;
  }
 }

 // Measured warm and cool response in shade and light for the individual finishes.
 // Keep this separate from the film transform so it also reads in a free walk.
 float lamp=smoothstep(.255,.623,luma(c));
 if(id==1){c+=mix(vec3(-.011,-.007,-.004),vec3(.010,.009,.021),lamp);}
 if(id==2){c+=mix(vec3(.009,.004,.008),vec3(.034,.029,.041),lamp);}
 if(id==3){c+=mix(vec3(-.008,-.004,-.002),vec3(.013,.039,.045),lamp);}
 if(id==4){c+=mix(vec3(-.015,-.013,-.013),vec3(.038,.025,.017),lamp);}
 if(id==9){c+=vec3(.020,.033,.021)*smoothstep(.18,.34,luma(c));}
 if(id==10){c+=vec3(.012,.007,.003)*(1.-lamp);}
 if(id==11){c+=mix(vec3(-.007,-.006,-.004),vec3(.011,.014,.011),lamp);}
 if(id==13){c+=mix(vec3(0.,.001,.003),vec3(.021,.009,.005),lamp);}
 if(id==3){
  float leafLight=smoothstep(.18,.65,c.r);
  c+=mix(vec3(-.052,-.039,-.027),vec3(.058,.011,.003),leafLight);
 }
 if(id==4){c*=1.+.13*(lamp-.48);}
 if(id==7){c+=.187*(c-vec3(.244,.19,.151));}
 if(id==13){c+=.135*(c-vec3(.40,.338,.27));}
 if(id==14){c+=vec3(.008,.001,.002);}
 if(id==15){c+=vec3(.067,.032,.021);}
 if(id==16){c+=vec3(.008,.012,.009);}
 pixel=vec4(c,max(0.,1.-inversesqrt(gl_FragCoord.w)/6.));
}
`];

export const hills=[`
layout(location=0)in uint word;
out vec3 ray;
out float depth;
void main(){
 int i=gl_VertexID,k=i/16641;
 float x=float(i%129)/64.-1.,y=float((i/129)%129)/64.-1.;
 vec3 faces[6]=vec3[6](vec3(x,-y,-1.),vec3(1.,-y,x),vec3(-x,-y,1.),vec3(-1.,-y,-x),vec3(x,1.,-y),vec3(x,-1.,y));
 ray=faces[k];depth=float(word)*.0000005;
 vec3 diff=vec3(0.,1.68,-5.58)-eye.xyz;
 vec3 shift=diff*(depth*inversesqrt(1.+dot(diff,diff)*.016));
 vec3 p=ray+length(ray)*shift*inversesqrt(1.+1.65*dot(shift,shift));
 float z=dot(p,heading.xyz);
 gl_Position=vec4(dot(p,rt.xyz)/rt.w,-dot(p,dn.xyz)/dn.w,z*.999998,z);
}
`,`
in vec3 ray;
in float depth;
uniform sampler2D north,east,south,west,overhead,below;
out vec4 pixel;
vec3 dome(vec3 p){
 vec3 m=abs(p);
 float u=.48284439;
 if(p.x<0.&&p.z<0.&&m.y<=max(m.x,m.z)&&abs(m.x-m.z)<.034*max(m.x,m.z)){
  vec3 a=texture(west,.5+vec2(-p.z,-p.y)*(u/m.x)).rgb,b=texture(north,.5+vec2(p.x,-p.y)*(u/m.z)).rgb;
  return mix(a,b,smoothstep(-.033,.033,(m.z-m.x)/max(m.z,m.x)));
 }
 if(m.z>=max(m.x,m.y)){
  vec2 a=.5+vec2(p.x,-p.y)*(u/m.z);
  return p.z<0.?texture(north,a).rgb:texture(south,vec2(1.-a.x,a.y)).rgb;
 }
 if(m.x>=m.y){
  vec2 a=.5+vec2(p.z,-p.y)*(u/m.x);
  return p.x>0.?texture(east,a).rgb:texture(west,vec2(1.-a.x,a.y)).rgb;
 }
 vec2 a=.5+vec2(p.x,-p.z)*(u/m.y);
 return p.y>0.?texture(overhead,a).rgb:texture(below,vec2(a.x,1.-a.y)).rgb;
}
void main(){
 vec3 p=normalize(ray);p.x+=sin(eye.w*.052)*.0038*smoothstep(.1,.33,p.y)*display.y;
 float haze=smoothstep(-.06,.34,-p.x)*smoothstep(-.45,-.01,p.z);
 vec3 light=dome(normalize(p)),base=vec3(.62,.596,.54);
 float f=smoothstep(.00026,.00144,depth);
 pixel=vec4(max(((light-base)*(1.+.296*f*(.116+haze))+base)*(1.-.032*f),vec3(0.)),0.);
}
`];

export const leaves=[`
layout(location=0)in vec2 st;
layout(location=1)in vec4 root;
layout(location=2)in vec4 across;
layout(location=3)in vec4 along;
out vec2 uv;
out vec3 glow;
void main(){
 vec3 n=normalize(cross(across.xyz,along.xyz));
 float phase=along.w*2.831,x=st.x-.5,y=st.y;
 float rib=.065*(.93+.73*sin(phase))*sin(4.31*y+phase);
 float lip=(.39+.119*cos(phase*2.))*pow(abs(x),1.535);
 float tip=-.187*pow(max(0.,(y-.645)/.355),2.);
 vec3 w=root.xyz+(across.xyz*x+along.xyz*(y-.452)+n*(rib+lip+.22*x*(y-.31)+tip)*smoothstep(.123,.33,y))*root.w;
 gl_Position=project(w);
 uv=vec2(.5*(st.x+mod(across.w,2.)),1.-.5*(st.y+floor(across.w*.5)));
 glow=vec3(1.14,.87,.68)*(.49+.54*abs(dot(n,sun))+.22*max(0.,dot(n,normalize(eye.xyz-w))));
}
`,`
uniform sampler2D acer;
in vec2 uv;
in vec3 glow;
out vec4 pixel;
void main(){pixel=vec4(max(texture(acer,uv).rgb*glow,vec3(.045,.019,.008)),max(0.,1.-inversesqrt(gl_FragCoord.w)/6.));}
`];

const dock=`
const vec3 basin=vec3(0.,0.,4.8);
vec2 square(int i){
 vec2 pts[6]=vec2[6](vec2(-1.,-1.),vec2(-1.,1.),vec2(1.,1.),vec2(-1.,-1.),vec2(1.,1.),vec2(1.,-1.));
 return pts[i%6];
}
vec3 through(vec3 n,vec3 view){
 vec3 r=reflect(-view,n);float beam=max(0.,dot(r,sun));
 return mix(vec3(.265,.205,.15),sky,smoothstep(-.35,.46,r.y))+ivory*(.58*pow(beam,6.)+2.8*pow(beam,64.));
}
`;
const particle=dock+`
layout(location=0)in ivec4 pos;
layout(location=1)in vec4 speed;
uniform int passIndex;
vec2 weights(){
 float j=float(passIndex%2);
 float w=(j>.5?weather.x:1.-weather.x)*(passIndex>=2?weather.y:1.-weather.y);
 return vec2((weather.x-j)/24.,w);
}
vec2 attrs(){return vec2(pos.w&255,(pos.w>>8)&255)/255.;}
`;
export const pool=[dock+`
out vec3 world;
out vec2 uv,rad;
flat out int layer;
void main(){
 float level[3]=float[3](.588,1.976,2.838),outer[3]=float[3](1.835,.751,.402),width[3]=float[3](125.5,61.5,45.5);
 vec2 origin[3]=vec2[3](vec2(128.),vec2(64.,320.),vec2(176.,304.));
 layer=gl_InstanceID;rad=square(gl_VertexID);
 world=vec3(rad.x*outer[layer],level[layer],rad.y*outer[layer])+basin;
 gl_Position=project(world);uv=(origin[layer]+rad*width[layer])/vec2(256.,384.);
}
`,dock+`
in vec3 world;
in vec2 uv,rad;
flat in int layer;
uniform sampler2DArray impact;
out vec4 pixel;
void main(){
 float r=length(rad),inner[3]=float[3](.2365,.2517,.1617);
 if(r>1.||r<inner[layer])discard;
 float i=floor(weather.z);
 vec4 wave=mix(texture(impact,vec3(uv,i)),texture(impact,vec3(uv,mod(i+1.,weather.w))),fract(weather.z));
 float t=eye.w;
 vec2 p=world.xz*23.8,w=vec2(sin(p.x*1.71+2.*p.y+t*7.53982),cos(p.y*1.18-p.x+t*6.283185));
 vec2 b=(wave.gb-.5)/.53+w*(.024+.087*wave.a);
 vec3 n=normalize(vec3(b.x,1.,b.y)),view=normalize(eye.xyz-world);
 float air=.018+.982*pow(1.-clamp(abs(dot(n,view)),0.,1.),5.);
 vec3 rf=through(n,view),cool=mix(vec3(.067,.133,.134),vec3(.112,.24,.28),.52+.3*w.x*w.y);
 float caustic=.53+.47*sin(3.*p.x+2.*p.y+.33*sin(.61*p.x)+t*2.2);
 float shade=smoothstep(.21,.56,r)*(1.-smoothstep(.85,1.,r));
 vec3 surface=mix(.09*rf+cool*(.64+.44*shade+.108*caustic),rf,air*.53);
 float lobe=pow(max(0.,dot(reflect(-view,n),sun)),162.);
 pixel=vec4(mix(surface+vec3(.118,.069,.014),sky*.65+ivory*.35,clamp(wave.a*(.78+.29*w.x),0.,1.))+ivory*lobe*2.,.77+air*.21);
}
`];
export const sheet=[particle+`
out vec3 world,norm,flow;
out vec2 opacity;
void main(){
 vec2 fp=weights();flow=(speed.xyz-.5)*16.;
 vec2 p=attrs()*2.-1.;
 vec3 n=vec3(p,1.-abs(p.x)-abs(p.y));
 float t=max(0.,-n.z);n.xy+=vec2(n.x>=0.?-t:t,n.y>=0.?-t:t);
 norm=normalize(n);world=vec3(pos.xyz)/4096.+basin+flow*fp.x;
 gl_Position=project(world);opacity=vec2(speed.w,fp.y);
}
`,dock+`
uniform sampler2DArray reflectedLight;
vec4 surroundings(vec2 st,float k,float lod){
 return mix(textureLod(reflectedLight,vec3(st,0.),lod),textureLod(reflectedLight,vec3(st,1.),lod),k);
}
in vec3 world,norm,flow;
in vec2 opacity;
out vec4 pixel;
void main(){
 vec3 view=normalize(eye.xyz-world),p=world*92.;
 float t=eye.w*1.256637;
 float s=sin(p.x*1.176+.78*p.z+.219*p.y+t*25.+1.07*sin(p.z*.45+t*3.));
 float h=sin(p.x*.76-.61*p.z+.385*p.y+t*32.+1.71*sin(p.x*.22+p.y*.113+t*10.));
 float r=sin(.58*p.x+.835*p.z+.442*p.y+1.18*s+t*34.);
 vec3 capillary=vec3(s+.485*r,r-.69*h,h-.492*s);
 // Stretch the capillaries along the measured velocity. Attenuate detail
 // below the pixel scale before it reaches the specular response.
 vec3 wet=normalize(norm+vec3(.00001));
 vec3 across=normalize(cross(wet,flow)+vec3(.001,.00016,-.001));
 vec3 down=cross(across,wet);
 float qx=p.x*3.78+.73*p.z+p.y*.635+25.*t+1.17*s;
 float qy=p.z*3.47-.91*p.x-p.y*.947-33.*t+.947*r;
 float fade=1.-smoothstep(1.15,4.4,max(fwidth(qx),fwidth(qy)));
 float sw=sin(qx+1.13*sin(qy));
 float cw=cos(qy-1.5*sin(qx));
 vec3 chop=fade*((sw+.339*cw)*across+.642*cw*down);
 float air=clamp(pow(max(opacity.x,0.),1.24)*1.071,0.,1.);
 float energy=clamp(.23+.81*air+.084*length(flow),0.,1.);
 vec3 n=normalize(wet+(.023+.041*energy)*capillary+(.029+.091*energy)*chop);
 n=n*sign(dot(n,view)+.000001);
 float facing=clamp(abs(dot(n,view)),0.,1.);
 float fresnel=.02037+.97963*pow(1.-facing,5.);
 vec3 reflection=reflect(-view,n);
 float spread=clamp(.15*(length(dFdx(reflection))+length(dFdy(reflection))),0.,1.);
 float mipLevel=clamp(.55+3.21*spread+.71*air,.55,4.);
 vec2 bearing=vec2(.5+atan(reflection.z,reflection.x+.0000001)*.159154943,acos(clamp(reflection.y,-1.,1.))*.318309886);
 float altitude=smoothstep(.975,2.46,world.y);
 vec4 capture=surroundings(bearing,altitude,mipLevel);
 vec3 radiance=exp2(capture.rgb*3.45)-1.;
 float rd=clamp(dot(sun,reflection),.0,1.);
 float exponent=mix(706.,46.,spread);
 float spec=pow(rd,exponent)*exponent*.247+pow(rd,43.)*3.78;
 vec3 warm=vec3(1.,.753,.531);
 vec3 spark=warm*(spec*(.315+1.03*capture.a)+.147*pow(rd,9.));
 float phi=.5*acos(clamp(dot(-sun,view),-.999,.999));
 float incidence=atan(1.333*sin(phi),1.333*cos(phi)-1.);
 vec3 toSource=normalize(sun-dot(view,sun)*view+vec3(.000001));
 vec3 exitNormal=cos(incidence)*view-sin(incidence)*toSource;
 float focus=mix(490.,54.,spread);
 float transmission=pow(clamp(dot(exitNormal,n),0.,1.),focus)*.069*focus*max(0.,cos(incidence))*(1.-.80*air);
 vec3 scatter=(vec3(.54)+warm*max(0.,dot(n,sun))*1.18)*vec3(.816,.924,.962)*air;
 vec3 glow=radiance*(fresnel+.059*spread+.024)+spark*.914+transmission*warm*.546+scatter*.395;
 vec3 intensity=glow*7.75;
 vec3 caustic=pow(max(vec3(.0),intensity/(intensity+vec3(.86))),vec3(.405))*(vec3(1.079,1.05,.978)+vec3(.098,.05,.018)*smoothstep(.14,.84,-view.x))+vec3(.32,.334,.306)*pow(1.-facing,2.);
 float glint=max(spec,transmission);
 float alpha=clamp(.153+.747*pow(fresnel,.73)+air*.443+glint*.15,.03,.96)*opacity.y;
 pixel=vec4(caustic,alpha);
}
`];
export const spray=[particle+`
out vec2 uv,gain;
void main(){
 vec2 fp=weights();uv=square(gl_VertexID);
 vec3 v=(speed.xyz-.5)*16.,mid=vec3(pos.xyz)/4096.+basin+fp.x*v;
 vec2 a=attrs();
 float radius=a.x*(a.y>.85?.177:.019);
 float width=max(radius,dn.w*length(mid-eye.xyz)*1.42/display.w);
 vec2 vel=vec2(dot(rt.xyz,v),dot(dn.xyz,v)),along=normalize(vel+vec2(.0001,.0002)),across=vec2(along.y,-along.x);
 vec2 offset=(across*uv.x+along*uv.y)*width+along*uv.y*.0023*length(vel);
 gl_Position=project(mid+rt.xyz*offset.x+dn.xyz*offset.y);
 gain=vec2(speed.w*fp.y*(radius/max(width,.000001)),a.y);
}
`,`
in vec2 uv,gain;
out vec4 pixel;
void main(){
 float r=dot(uv,uv);if(r>1.)discard;
 if(gain.y>.85){pixel=vec4(ivory*.7+sky*.31,gain.x*.181*(1.-r)*(1.-r));return;}
 float rim=smoothstep(.38,.94,r),spec=pow(max(0.,1.-length(uv-vec2(-.3,-.38))),5.);
 float foam=smoothstep(.09,.35,gain.y);
 pixel=vec4(mix(vec3(.788,.803,.768)+(.5*rim+spec)*ivory,.5*ivory+.53*sky,foam),(.47+.29*foam+.31*rim+.45*spec)*gain.x);
}
`];

export const finish=[`
out vec2 uv;
void main(){
 uv=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));
 gl_Position=vec4(uv*vec2(2.,-2.)+vec2(-1.,1.),1.,1.);
}
`,`
in vec2 uv;
uniform sampler2D plate;
uniform sampler3D lut;
uniform sampler3D lightGrid;
out vec4 pixel;
vec4 source(vec2 p){return textureLod(plate,vec2(p.x,1.-p.y),0.);}
vec3 aa(vec2 p,vec3 c){
 vec2 d=.75/display.zw;
 vec4 L=vec4(luma(source(p-d).rgb),luma(source(p+vec2(d.x,-d.y)).rgb),luma(source(p+vec2(-d.x,d.y)).rgb),luma(source(p+d).rgb));
 float low=min(min(min(L.x,L.y),min(L.z,L.w)),luma(c));
 float high=max(max(max(L.x,L.y),max(L.z,L.w)),luma(c));
 if(high-low<max(.042,high*.1))return c;
 vec2 dir=vec2(L.z+L.w-L.x-L.y,L.x+L.z-L.y-L.w);
 float f=max(.014,dot(L,vec4(.023)))+min(abs(dir.x),abs(dir.y));
 vec2 tangent=clamp(dir/f,vec2(-5.),vec2(5.))/display.zw;
 vec3 a=.5*(source(p+tangent*.1667).rgb+source(p-tangent*.1667).rgb);
 vec3 b=a*.5+.25*(source(p+tangent*.47).rgb+source(p-tangent*.47).rgb);
 return mix(c,(luma(b)<low||luma(b)>high)?a:b,.82);
}
vec3 cameraBlur(vec3 c,float z){
 if(shutter.w<=0.)return c;
 vec2 scale=vec2(rt.w,dn.w)*2.,p=(uv-.5)*scale;
 float fw=lens.x*shutter.y*p.x-lens.y*p.y-shutter.x*z;
 vec2 turn=vec2(-lens.x*(shutter.y+shutter.z*p.y),lens.y+lens.x*shutter.z*p.x);
 vec2 v=(turn-p*fw-lens.zw*z)/scale;
 float dist=length(v*display.zw);
 if(dist<.7)return c;
 v*=min(1.,18./dist)*(1.-.16*smoothstep(5.,13.,dist));
 vec3 m=vec3(0.);
 for(int i=0;i<8;i++)m+=source(uv+v*(float(i)-3.5)*.125).rgb;
 return mix(c,m*.125,mix(.827,.984,smoothstep(5.5,13.,dist))*smoothstep(.7,2.75,dist));
}
vec3 grain(vec2 p,float level){
 if(response[0].w<.5||display.x<.5)return vec3(0.);
 uint tick=uint(floor(eye.w*24.+.0001)*display.y);
 uint n=uint(p.x)*1597334677u+uint(p.y)*3812015801u+tick*2798796415u;
 n=(n^(n>>16u))*2246822519u;
 n=(n^(n>>13u))*3266489917u;
 n=n^(n>>16u);
 vec4 v=(vec4(uvec4(n,n>>8u,n>>16u,n>>24u)&uvec4(255u))-127.5)*.013532;
 vec3 c=v.x*vec3(.824,.853,.676)+v.yzw*vec3(.567,.522,.737);
 float power=smoothstep(.022,.227,level)*(1.-.398*smoothstep(.555,.96,level));
 return c*vec3(1.65,1.99,1.105)*(power*clamp(sqrt(display.w/576.),.74,1.32)*0.94/255.);
}
void main(){
 vec4 a=source(uv);
 float z=36.*(1.-a.a)*(1.-a.a);
 bool distant=a.a<.013;
 vec3 center=aa(uv,a.rgb);
 vec3 scene=cameraBlur(center,distant?0.:1./max(1.,z));
 float agreement=1.-.87*smoothstep(.018,.202,abs(luma(center)-luma(scene)));
 vec3 light=normalize(vec3(-.953,.698,-1.));
 float sd=dot(light,heading.xyz),veil=0.;
 if(sd>.18){
  vec2 at=.5+.5*vec2(dot(light,rt.xyz)/rt.w,dot(light,dn.xyz)/dn.w)/sd;
  vec2 angle=(uv-at)*vec2(rt.w,dn.w)*2.;
  float mask=1.-smoothstep(.45,.66,max(abs(at.x-.5),abs(at.y-.5)));
  float sunlit=smoothstep(.77,.986,luma(source(at).rgb));
  veil=mask*sunlit*(.74*exp(-dot(angle,angle)*28.)+.28*exp(-dot(angle,angle)*4.5));
  scene+=(1.-scene)*veil*vec3(.74,.626,.487);
 }
 vec3 look=textureLod(lut,clamp(scene,vec3(0.),vec3(1.))*(15./16.)+.5/16.,0.).rgb;
 vec2 gate=clamp((uv*2.-1.)*vec2(rt.w,dn.w)*vec2(19.5/18.,19.5*7./54.),vec2(-1.22),vec2(1.22));
 float x=gate.x,y=gate.y,l=(luma(look)-.37)*2.2;
 float warm=(look.r-look.g)*6.-.40,blue=(look.b-look.g)*7.+.38;
 vec4 corr=response[0]+l*response[1]+(l*l-.16)*response[2]+warm*response[3]+blue*response[4]+x*response[5]+y*response[6]+(x*x-.333)*response[7]+(y*y-.333)*response[8]+(x*y)*response[9]+(x*l)*response[10]+(y*l)*response[11]+(x*x*l)*response[12]+(y*y*l)*response[13];
 vec3 shade=clamp(corr.rgb,vec3(-.07843),vec3(.0902));
 vec3 stock=look+shade+veil*vec3(.055,.068,.072);
 float val=luma(stock);
 float contrast=.027*(val-.308)*smoothstep(.016,.106,val)*(1.-smoothstep(.50,.81,val));
 vec2 xy=(uv*2.-1.)*vec2(rt.w,dn.w);
 vec3 ray=heading.xyz+rt.xyz*xy.x+dn.xyz*xy.y;
 vec3 r=abs(ray);
 vec3 exterior=ray/max(max(r.x,r.y),r.z);
 vec3 local=(eye.xyz+ray*z-vec3(0.,5.,9.5))/vec3(16.,8.,19.);
 vec3 place=distant?exterior:clamp(local,vec3(-.864),vec3(.864));
 vec3 cell=(place*vec3(53.,27.,63.)+vec3(53.5,27.5,63.5))/vec3(107.,55.,127.);
 vec4 grid=(textureLod(lightGrid,cell,0.)-128./255.)*.25;
 float gain=clamp(((val+contrast)*255.-94.)/66.,-1.,1.5);
 vec3 room=clamp(1.065*(grid.rgb+grid.w*gain),vec3(-17./255.),vec3(17./255.));
 pixel=vec4(mix(scene,stock+contrast+room*agreement+grain(uv*display.zw,val),display.x),1.);
}
`];
