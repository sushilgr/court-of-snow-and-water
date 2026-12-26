// These are the project's four procedural ambience loops. Voice positions are
// the same as the sound actors in Unreal, expressed in metres in camera space.
const voices=[
 ['Basin',-.51,.75,5.55,.665,1,2.51,21.1],
 ['FlutedBowl',.285,2.07,4.576,.436,1,2.13,18.8],
 ['Spring',.03,2.966,4.81,.249,1,2.08,16.6],
 ['Canopy',-7.15,5.8,-3.32,.112,.946,2.48,11.8],
 ['Canopy',7.15,5.6,-3.32,.105,1,2.48,11.8],
 ['Canopy',-7.65,5.1,6.85,.098,1.036,2.48,12],
 ['Canopy',7.65,5.1,6.85,.108,.971,2.48,12]
];
let audio,master,nodes=[],prepared,last=-1;
export let enabled=false;
async function prepare(){
 const files=new Map();
 for(const [name] of voices)if(!files.has(name))files.set(name,
  fetch(new URL('assets/'+name+'.m4a',import.meta.url)).then(r=>{if(!r.ok)throw Error('Ambience');return r.arrayBuffer()}).then(b=>audio.decodeAudioData(b)));
 await Promise.all(files.values());
 for(const [name,x,y,z,level,rate,near,far] of voices){
  const v=audio.createBufferSource(),gain=audio.createGain(),pan=audio.createStereoPanner();
  v.buffer=await files.get(name);v.loop=true;v.playbackRate.value=rate;
  gain.gain.value=0;v.connect(gain).connect(pan).connect(master);
  v.start(0,name==='Canopy'?nodes.length*2.86%v.buffer.duration:0);
  nodes.push({x,y,z,gain,pan,level,near,far});
 }
}
export async function toggle(){
 if(!audio){
  audio=new AudioContext();master=audio.createGain();master.gain.value=0;master.connect(audio.destination);
 }
 if(audio.state!=='running')await audio.resume();
 if(!prepared)prepared=prepare().catch(error=>{prepared=null;throw error});
 await prepared;
 enabled=!enabled;last=-1;
 master.gain.setTargetAtTime(enabled?.68:0,audio.currentTime,.065);
 return enabled;
}
export function update(a){
 if(!audio||!enabled||audio.currentTime-last<.055)return;
 last=audio.currentTime;
 for(const node of nodes){
  const x=node.x-a[0],y=node.y-a[1],z=node.z-a[2];
  const d=Math.max(.01,Math.hypot(x,y,z));
  const side=(a[4]*x+a[5]*y+a[6]*z)/d;
  const normalized=Math.min(1,Math.max(0,(d-node.near)/(node.far-node.near)));
  const fade=(1-normalized)**1.8;
  node.gain.gain.setTargetAtTime(fade*node.level,last,.057);
  node.pan.pan.setTargetAtTime(side*.87,last,.065);
 }
}
document.addEventListener('visibilitychange',()=>{
 if(!audio)return;
 if(document.hidden)audio.suspend().catch(()=>{});
 else if(enabled)audio.resume().catch(()=>{});
});
