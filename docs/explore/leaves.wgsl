struct View{
 eye:vec4f, right:vec4f, down:vec4f, heading:vec4f, display:vec4f,
 weather:vec4f, lens:vec4f, viewport:vec4f,
}
@group(0) @binding(0) var<uniform> cam:View;
@group(0) @binding(1) var leafFilter:sampler;
@group(0) @binding(2) var pigments:texture_2d<f32>;
struct Leaf{
 @builtin(position) pos:vec4f, @location(0) uv:vec2f,
 @location(1) glow:vec3f,
}
@vertex fn leafVS(@location(0) st:vec2f,@location(1) root:vec4f,@location(2) across:vec4f,@location(3) along:vec4f)->Leaf{
 let n=normalize(cross(across.xyz,along.xyz));
 let phase=along.w*2.831;
 let x=st.x-.5;
 let y=st.y;
 let rib=.065*(.93+.73*sin(phase))*sin(4.31*y+phase);
 let lip=(.39+.119*cos(phase*2.))*pow(abs(x),1.535);
 let tip=-.187*pow(max(0.,(y-.645)/.355),2.);
 let curl=(rib+lip+.22*x*(y-.31)*sin(phase*1.7)+tip)*smoothstep(.123,.33,y);
 let world=root.xyz+(across.xyz*x+along.xyz*(y-.452)+n*curl)*root.w;
 let delta=world-cam.eye.xyz;
 let z=dot(delta,cam.heading.xyz);
 let clip=vec4f(dot(delta,cam.right.xyz)/cam.right.w,-dot(delta,cam.down.xyz)/cam.down.w,z*1.000112-.043,z);
 let u=st.x+f32(i32(across.w)%2);let v=st.y+floor(across.w*.5);
 let ndl=abs(dot(n,vec3f(-.615,.451,-.647)));
 let sheen=.49+.54*ndl+.22*max(0.,dot(n,normalize(-delta)));
 return Leaf(clip,vec2f(.5*u,1.-.5*v),vec3f(1.14,.87,.68)*sheen);
}
@fragment fn leafFS(a:Leaf)->@location(0)vec4f{
 let color=textureSampleLevel(pigments,leafFilter,a.uv,0.).rgb;
 return vec4f(max(color*a.glow,vec3f(.045,.019,.008)),max(0.,1.-inverseSqrt(a.pos.w)/6.));
}
