// Court of Snow and Water. WebAssembly kernel for the camera, collision,
// frustum culling and decoding the court's indexed geometry.
// No allocator, system library, clock, threads or network APIs required.
// Build with clang --target=wasm32-unknown-unknown -ffreestanding -fno-builtin
// -nostdlib -O3 -Wl,--no-entry -Wl,--export-memory -Wl,--strip-all -o court.wasm court.c
typedef unsigned char u8;
typedef unsigned short u16;
typedef unsigned int u32;
#define API(s) __attribute__((export_name(s)))
#define MATH(s) __attribute__((import_module("math"),import_name(s)))
MATH("sin") float sine(float);
MATH("cos") float cosine(float);
MATH("exp") float exponent(float);
static float clamp(float x,float a,float b){return x<a?a:x>b?b:x;}
static float absf(float x){return __builtin_fabsf(x);}
static float root(float x){return __builtin_sqrtf(x);}
extern u8 __heap_base;
API("start") u32 start(void){return (u32)&__heap_base;}
API("decode") u32 decode(u8* data,u32 bytes,u8* verts,u32* indices){
 u32 *header=(u32*)data;
 if(bytes<40||header[0]!=0x45524941||header[1]!=3)return 1;
 u32 n=header[2],nt=header[3],b=header[4];
 if(n>5500000||nt>20000000||b>6000||header[9]!=15*n||40+32*b+n*15>bytes)return 2;
 u8* p=data+40+b*32;
 const u8 channels[10]={0,2,4,6,8,9,10,11,12,14};
 for(u32 a=0;a<10;a++){
  u32 lane=channels[a];
  if(lane==6||(lane>=8&&lane<=11)){
   for(u32 i=0;i<n;i++)verts[16*i+lane]=*p++;
   if(lane==6)for(u32 i=0;i<n;i++)verts[16*i+7]=0;
  }else{
   u32 prior=0;
   for(u32 i=0;i<n;i++){
    u32 val=p[i]|(p[n+i]<<8);prior+=(val>>1)^(-(val&1));
    *(u16*)(verts+16*i+lane)=(u16)prior;
   }
   p+=2*n;
  }
 }
 if(p>data+bytes)return 3;
 u32 count=0;
 for(u32 i=0;i<nt;i++){
  u32 k=0,shift=0,value;
  do{
   if(p>=data+bytes||shift>=28)return 4;
   value=*p++;k|=(value&127)<<shift;shift+=7;
  }while(value>=128);
  if(k>count)return 5;
  indices[i]=k?count-k:count++;
 }
 return (count!=n||p!=data+bytes)?6:0;
}
typedef struct {float x,y,z;} Vec;
typedef struct {Vec pos;float yaw,pitch;} Key;
typedef struct {float x,z,w,d;} Box;
typedef struct {Vec low,high;u32 first,count;} Patch;
typedef struct {u32 first,count;} Batch;
static Key* path;static Box* limit;static u32 keys,boxes;
static Key eye;static float frame,vx,vz,head,decel,activity;
static Vec front,right,down;
static float uniforms[88];
static Batch visible[6000];
static float dot(Vec a,Vec b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static Vec add(Vec a,Vec b){return (Vec){a.x+b.x,a.y+b.y,a.z+b.z};}
static Vec scale(Vec a,float f){return (Vec){a.x*f,a.y*f,a.z*f};}
API("load") u32 load(u32* lens,u32 bytes){
 keys=lens[0];boxes=lens[1];
 if(keys<2||keys>8192||boxes>2048||bytes!=8+20*keys+16*boxes)return 0;
 path=(Key*)(lens+2);limit=(Box*)(path+keys);
 return (u32)uniforms;
}
static float curve(float a,float b,float c,float d,float f){
 return b+.5f*f*(c-a+f*((2*a-5*b+4*c-d)+f*(3*(b-c)+d-a)));
}
static Key sampleKey(float n){
 float frame=clamp(n,0.f,keys-1.f);
 int i=(int)frame;
 const Key* a=&path[i>0?i-1:0];const Key* b=&path[i];
 const Key* c=&path[i+1<keys?i+1:i];const Key* d=&path[i+2<keys?i+2:keys-1];
 #define MIX(field) curve(a->field,b->field,c->field,d->field,frame-i)
 Key k={{MIX(pos.x),MIX(pos.y),MIX(pos.z)},MIX(yaw),MIX(pitch)};
 #undef MIX
 return k;
}
API("pose") void pose(float n){
 frame=clamp(n,0.f,keys-1.f);eye=sampleKey(frame);
 vx=vz=head=decel=activity=0;
}
static void constrain(float* x,float* z){
 // Circle vs rounded edges. The basin is circular, the other bounds follow the walkable map.
 const float radius=.245f;
 for(int k=0;k<3;k++){
  float m=*x,n=*z-4.8f,d=m*m+n*n;
  if(d<2.387f*2.387f&&d>0.000001f){
   float L=2.387f/root(d);*x=m*L;*z=4.8f+n*L;
  }
  int hit=0;
  for(u32 i=0;i<boxes;i++){
   Box b=limit[i];float u=*x-b.x,v=*z-b.z;
   if(absf(u)>b.w+radius||absf(v)>b.d+radius)continue;
   float dx=u-clamp(u,-b.w,b.w),dz=v-clamp(v,-b.d,b.d);
   float d2=dx*dx+dz*dz;
   if(d2>=radius*radius)continue;
   if(d2<.00000001f){
    if(b.w-absf(u)<b.d-absf(v))*x=b.x+(u>=0.f?1.f:-1.f)*(b.w+radius);
    else *z=b.z+(v>=0.f?1.f:-1.f)*(b.d+radius);
   }else{
    float f=radius/root(d2)-1;*x+=dx*f;*z+=dz*f;
   }
   hit=1;
  }
  if(!hit)break;
 }
 // Secondary limits keep the visitor on the terrace even after long background frames.
 *x=clamp(*x,-11.86f,11.86f);*z=clamp(*z,-4.23f,24.53f);
}
API("move") void move(float dt,float forward,float side,float yaw,float pitch,float sprint){
 dt=clamp(dt,0,.08f);eye.yaw+=yaw;eye.pitch=clamp(eye.pitch+pitch,-1.39f,1.4f);
 float f=sine(eye.yaw),g=cosine(eye.yaw);
 float mag=clamp(root(forward*forward+side*side),1,3);
 float speed=(2.20f+sprint*1.82f)/mag;
 float k=1-exponent(-dt*13.f);
 vx+=((forward*f+side*g)*speed-vx)*k;
 vz+=((-forward*g+side*f)*speed-vz)*k;
 int steps=1+(int)(dt*52);
 float x0=eye.pos.x,z0=eye.pos.z;
 if(absf(vx)+absf(vz)>.0001f){
  for(int i=0;i<steps;i++){
   eye.pos.x+=vx*(dt/steps);eye.pos.z+=vz*(dt/steps);
   constrain(&eye.pos.x,&eye.pos.z);
  }
 }
 float dx=eye.pos.x-x0,dz=eye.pos.z-z0;
 float distance=root(dx*dx+dz*dz);
 head+=distance*4.75f;
 activity+=(clamp(distance*25,0,1)-activity)*k;
 eye.pos.y+=(1.57f-eye.pos.y)*(1-exponent(-dt*3.75f));
}
API("view") u32 view(float time,float hor,float ver,float grade,float motion,float w,float h){
 float a=sine(eye.yaw),b=cosine(eye.yaw),p=sine(eye.pitch),q=cosine(eye.pitch);
 front=(Vec){a*q,p,-b*q};right=(Vec){b,0,a};down=(Vec){a*p,-q,-b*p};
 Vec o=eye.pos;o.y+=sine(head*1.8f)*.011f*activity*motion;
 float* u=uniforms;
 u[0]=o.x;u[1]=o.y;u[2]=o.z;u[3]=time;
 u[4]=right.x;u[5]=right.y;u[6]=right.z;u[7]=hor;
 u[8]=down.x;u[9]=down.y;u[10]=down.z;u[11]=ver;
 u[12]=front.x;u[13]=front.y;u[14]=front.z;u[15]=frame;
 u[16]=grade;u[17]=motion;u[18]=w;u[19]=h;
 return (u32)u;
}
API("batches") u32 batches(){return (u32)visible;}
API("cull") u32 cull(Patch* patch,u32 size,float tx,float ty){
 if(size>6000)return 0;
 Vec q[5]={front,add(scale(front,tx),right),add(scale(front,tx),scale(right,-1)),add(scale(front,ty),down),add(scale(front,ty),scale(down,-1))};
 float d[5];for(int i=0;i<5;i++)d[i]=dot(eye.pos,q[i])-.18f*(1+absf(q[i].x)+absf(q[i].y)+absf(q[i].z));
 u32 n=0;
 for(u32 j=0;j<size;j++){
  Patch b=patch[j];int skip=0;
  for(int i=0;i<5;i++){
   Vec axis=q[i];float t=axis.x*(axis.x>=0?b.high.x:b.low.x)+axis.y*(axis.y>=0?b.high.y:b.low.y)+axis.z*(axis.z>=0?b.high.z:b.low.z);
   if(t<d[i]){skip=1;break;}
  }
  if(skip)continue;
  if(n>0&&visible[n-1].first+visible[n-1].count==b.first)visible[n-1].count+=b.count;
  else visible[n++]=(Batch){b.first,b.count};
 }
 return n;
}


// Reconstruct the changing topology and the compact attribute streams for FLIP.
API("fluid") u32 fluid(u8* block,u32 bytes,u8* vertices,u16* indices){
 if(bytes<32)return 1;
 u32* h=(u32*)block;
 if(h[0]!=0x41515541||h[1]!=2||h[2]>128||h[3]>3000000||h[4]>5000000||h[5]>60)return 2;
 u32 nv=h[3],nt=h[4],header=32+h[2]*20;
 if(header+12*nv+6*nt+98304*h[5]!=bytes)return 3;
 u8* v=block+header;
 for(int j=0;j<3;j++){
  u8* lo=v+2*j*nv;u8* hi=lo+nv;
  u32 prior=0;
  for(u32 i=0;i<nv;i++){
   u32 z=lo[i]+(hi[i]<<8);prior+=(z>>1)^(-(z&1));*(u16*)(vertices+12*i+2*j)=prior;
  }
 }
 for(int j=6;j<12;j++){
  u8* row=v+j*nv;
  for(u32 i=0;i<nv;i++)vertices[12*i+j]=row[i];
 }
 u8* t=v+nv*12;
 u16 a=0,b,c;
 for(u32 i=0;i<nt;i++){
  a+=t[i]|(t[nt+i]<<8);
  b=a+(t[nt*2+i]|(t[nt*3+i]<<8));
  c=b+(t[nt*4+i]|(t[nt*5+i]<<8));
  indices[3*i]=a;indices[3*i+1]=b;indices[3*i+2]=c;
 }
 return 0;
}
static Key mark;
static float markTime;
API("remember") void remember(void){mark=eye;markTime=frame;}
API("restore") void restore(void){eye=mark;frame=markTime;vx=vz=activity=0;}

// A sparse set of smooth lens parameters measured at different positions
// and view angles. Far from these measurements the global look takes over.
API("lens") void lens(const float* points,u32 count){
 float *v=uniforms+32;
 for(int i=0;i<56;i++)v[i]=0.f;
 float sum=.11f;
 for(u32 j=0;j<count;j++){
  const float* p=points+j*48;
  Vec r={p[0]-eye.pos.x,p[1]-eye.pos.y,p[2]-eye.pos.z};
  Vec d={p[3]-front.x,p[4]-front.y,p[5]-front.z};
  float h=dot(r,r)/(2.75f*2.75f)+dot(d,d)/(.46f*.46f);
  if(h>15.0f)continue;
  float w=exponent(-h);
  sum+=w;
  for(int i=0;i<14;i++){
   v[4*i]+=w*p[6+3*i];v[4*i+1]+=w*p[7+3*i];v[4*i+2]+=w*p[8+3*i];
  }
 }
 float gain=1.f/(sum*255.f);
 for(int i=0;i<56;i++)v[i]*=gain;
}

// Shutter travel is measured in original 24 fps source frames. Sampling the
// path avoids any dependence on the previous display frame or scrub direction.
API("shutter") void shutter(float open){
 uniforms[31]=open;
 if(open<=0.f)return;
 Key a=sampleKey(frame-.5f*open),b=sampleKey(frame+.5f*open);
 Vec t=add(b.pos,scale(a.pos,-1));
 uniforms[24]=b.yaw-a.yaw;uniforms[25]=b.pitch-a.pitch;
 uniforms[26]=dot(right,t);uniforms[27]=dot(down,t);
 uniforms[28]=dot(front,t);uniforms[29]=-down.y;uniforms[30]=front.y;
}
