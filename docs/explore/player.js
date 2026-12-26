import {create} from './renderer.js?v=4';
import * as audio from './listening.js';

const $=id=>document.getElementById(id);
const body=document.body, canvas=$('court'), menu=$('controls');
const query=new URLSearchParams(location.search);
const trace=query.has('stats');
let compact=query.has('compact')||matchMedia('(pointer:coarse)').matches||navigator.deviceMemory<=4||navigator.connection?.saveData===true;
const stills=[51,168,270,444,744,924], stops=[0,116,223,362,580,823];
const names=['The entrance','The fountain','The cascade','Sierra Nevada','The clerestory','The gallery'];
const pad=n=>String(n).padStart(2,'0');
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const rate=18, last=1127, startFrame=168;
const down=new Set(), buttons=['audioButton','match','settings'];
const diagnostics={samples:[],lastTime:0};
let mode='cover', frame=startFrame, clock=frame/24, playing=false, dragging=false;
let live, ready=false, failed=false, redraw=true, sizeDirty=true, quiet=false;
let previous, matching=-1, selection=0, timer, idleTimer, gesture=null, moving=null;
let stickX=0,stickY=0,lookX=0,lookY=0, autoPixels, lastDraw, due, startWindow, count=0, smooth=0;
let lastResize=0, slack=0, touched=matchMedia('(pointer:coarse)').matches;
const reduce= $('reduce'), quality=$('quality');
reduce.checked=matchMedia('(prefers-reduced-motion: reduce)').matches;
if(query.has('light'))quality.value='light';
const scope=$('scope');
scope.checked=query.has('scope');
function framing(){
 body.toggleAttribute('data-scope',scope.checked);
 sizeDirty=redraw=true;
}
scope.onchange=framing;
framing();
$('rate').checked=trace;
$('speed').hidden=!trace;
$('full').hidden=!document.fullscreenEnabled;

function notify(text,delay=3100){
 clearTimeout(timer);
 $('notify').textContent=text;
 $('notify').classList.add('on');
 timer=setTimeout(()=>$('notify').classList.remove('on'),delay);
}
function icon(id,name,label){
 $(id).querySelector('use').setAttribute('href','#'+name);
 $(id).setAttribute('aria-label',label);
}
function wake(){
 body.classList.remove('idle');
 clearTimeout(idleTimer);
 if(mode==='free'||mode==='tour'&&playing)idleTimer=setTimeout(()=>{
   if(!menu.open&&!dragging&&!gesture&&!document.activeElement?.matches('a:focus-visible,button:focus-visible,input:focus-visible,select:focus-visible'))
    body.classList.add('idle');
 },3100);
}
function clean(value){
 quiet=value;
 body.classList.toggle('quiet',value);
 $('reveal').hidden=!value;
 if(!value)wake();
}
function instructions(){
 body.toggleAttribute('data-touch',touched);
 $('steer').hidden=mode!=='free'||!touched;
 $('howto').textContent=touched?'Drag to look around. Move with the circle at the lower left. Tap the scene to show controls.':'Drag to look around. Walk with WASD or the arrow keys. Hold Shift to move faster. Space pauses the route. V switches the guided walk to the film frame. Press H to hide controls, M for sound or C to compare the grade.';
}
function stopMotion(){
 down.clear();gesture=moving=null;lookX=lookY=stickX=stickY=0;
 $('steer').firstElementChild.style.transform='';
 body.classList.remove('drag');
}
function resetTiming(){
 lastDraw=due=startWindow=0;count=slack=0;
}
function switchTo(next){
 if(menu.open)menu.close();
 const changedSize=(mode==='compare')!==(next==='compare');
 mode=body.dataset.mode=next;
 for(const name of ['cover','tour','free'])$(name).hidden=name!==mode;
 $('imprint').hidden=mode!=='cover';
 $('split').hidden=$('comparison').hidden=mode!=='compare';
 $('notify').classList.remove('on');
 $('speed').hidden=!$('rate').checked||mode==='compare';
 if(mode!=='free')stopMotion();
 dragging=false;
 clean(false);instructions();redraw=true;
 if(changedSize||scope.checked)sizeDirty=true;
 resetTiming();
 if(mode==='compare')$('done').focus({preventScroll:true});
 else if(mode!=='cover')canvas.focus({preventScroll:true});
}
function syncPlay(value){
 playing=value;
 icon('toggle',value?'pause':'play',value?'Pause the walk':'Play the walk');
 resetTiming();wake();redraw=true;
}
function home(){
 frame=startFrame;clock=frame/24;
 live.bin.pose(frame);playing=false;switchTo('cover');
}
function tour(from=0){
 frame=clamp(from,0,last);
 if(frame>=last)frame=0;
 clock=frame/24;
 live.bin.pose(frame);
 switchTo('tour');syncPlay(true);timeline();
}
function toggle(){
 if(mode!=='tour')return tour(mode==='free'?frame:0);
 if(!playing&&frame>=last)frame=0;
 syncPlay(!playing);
}
let hinted=false;
function explore(k=null){
 if(k!==null){
  frame=stills[k];clock=frame/24;
  live.bin.pose(frame);
 }
 playing=false;
 switchTo('free');
 if(!hinted||k!==null)notify(k!==null?names[k]:touched?'Drag to look around  ·  Use the circle to walk':'WASD to walk   ·   Drag to look around   ·   H to hide controls');
 hinted=true;
}
function timecode(n){
 const tick=Math.round(n*4/3)+17;
 return '01:'+pad(Math.floor(tick/1440))+':'+pad(Math.floor(tick/24)%60)+':'+pad(tick%24);
}
function reference(index){
 matching=(index+stills.length)%stills.length;
 const n=stills[matching];
 const token=++selection;
 $('which').textContent=names[matching];
 $('tc').textContent='Loading reference…';
 $('reference').style.visibility='hidden';
 $('reference').src='compare/'+n+'.webp';
 $('reference').decode().then(()=>{
  if(token!==selection)return;
  $('reference').style.visibility='visible';
  $('tc').textContent='DWG   ·   '+timecode(n);
 }).catch(()=>{if(token===selection)$('tc').textContent='Reference unavailable'});
 live.bin.pose(n);
 redraw=true;
}
function compare(index=-1){
 if(mode==='compare')return leaveComparison();
 if(index<0)index=stills.reduce((i,n,j)=>Math.abs(frame-n)<Math.abs(frame-stills[i])?j:i,0);
 previous={mode,playing};
 live.bin.remember();
 playing=false;
 switchTo('compare');
 reference(index);
}
function leaveComparison(){
 if(mode!=='compare')return;
 ++selection;
 live.bin.restore();playing=previous.playing;switchTo(previous.mode);
 $('reference').removeAttribute('src');
}
function timeline(){
 const t=frame/last,n=Math.max(0,stops.findLastIndex(k=>frame>=k));
 const s=frame===last?63:Math.floor(frame/rate),time=Math.floor(s/60)+':'+pad(s%60);
 if($('place').textContent!==names[n]){
   $('place').textContent=names[n];$('number').textContent=pad(n+1);
 }
 if($('time').value!==time){
   $('time').value=time;$('timeline').setAttribute('aria-valuetext',time+' of 1:03');
 }
 if(!dragging)$('timeline').value=frame;
 $('bar').style.setProperty('--step',t*100+'%');
 $('bar').firstElementChild.style.transform='scaleX('+t+')';
}
function settings(){
 if(menu.open)return menu.close();
 stopMotion();clean(false);
 menu.showModal();menu.scrollTop=0;resetTiming();
}
async function sound(){
 const b=$('audioButton');if(b.disabled)return;
 b.disabled=true;
 try{
  const active=await audio.toggle();
  const label=active?'Mute sound':'Enable sound';
  icon('audioButton',active?'audio':'mute',label);
  b.setAttribute('aria-pressed',String(active));b.title=label+' (M)';
  audio.update(live.camera);
  notify(active?'Courtyard sound on':'Sound off',1450);
 }catch{notify('Audio unavailable in this browser.')}
 finally{b.disabled=false}
}
async function fullscreen(){
 try{
  if(document.fullscreenElement)await document.exitFullscreen();
  else if(document.fullscreenEnabled)await document.documentElement.requestFullscreen();
 }catch{notify('Fullscreen is unavailable.')}
}
document.addEventListener('fullscreenchange',()=>{
 const full=!!document.fullscreenElement;
 icon('full',full?'contract':'fit',full?'Exit fullscreen':'Enter fullscreen');
 sizeDirty=true;
});
for(let i=0;i<stills.length;i++){
 const b=document.createElement('button');
 b.style.setProperty('--preview','url("compare/mini-'+stills[i]+'.webp")');
 b.innerHTML='<div><span>'+pad(i+1)+'</span>'+names[i]+'</div>';
 b.onclick=()=>explore(i);
 b.title=names[i]+' ('+(i+1)+')';$('viewpoints').append(b);
 if(i>0){
  const mark=document.createElement('i');
  mark.style.left=(stops[i]/last*100)+'%';$('ticks').append(mark);
 }
}
const actions={
 watch:()=>tour(), walk:()=>explore(),leaveTour:()=>explore(),rejoin:()=>tour(frame),
 toggle,full:fullscreen,home,reveal:()=>clean(false), places:settings,settings,dismiss:()=>menu.close(),
 match:()=>compare(),done:leaveComparison,compareMore:()=>compare(),audioButton:sound,
 prev:()=>reference(matching-1),next:()=>reference(matching+1),retry:()=>location.reload()
};
for(const [id,action] of Object.entries(actions))$(id).onclick=action;
$('fraction').oninput=()=>$('split').style.setProperty('--cut',$('fraction').value+'%');
$('timeline').onpointerdown=()=>{dragging=true};
$('timeline').oninput=()=>{
 frame=Number($('timeline').value);clock=frame/24;redraw=true;timeline();wake();
};
function release(){
 if(!dragging)return;
 dragging=false;if(frame===last)syncPlay(false);
 resetTiming();wake();
}
window.addEventListener('pointerup',release);
window.addEventListener('pointercancel',release);
menu.onclose=()=>{redraw=true;resetTiming();wake()};
menu.onclick=e=>{
 if(e.target===menu&&e.clientX<menu.getBoundingClientRect().left)menu.close();
};
$('rate').onchange=()=>{$('speed').hidden=!$('rate').checked;redraw=true};
$('color').onchange=$('grain').onchange=$('blur').onchange=reduce.onchange=()=>{redraw=true};
quality.onchange=()=>{sizeDirty=true;resetTiming()};
window.addEventListener('resize',()=>{sizeDirty=true;wake()});
window.addEventListener('blur',()=>{stopMotion();release()});
document.addEventListener('visibilitychange',()=>{stopMotion();resetTiming();redraw=true});
window.addEventListener('pointermove',wake,{passive:true});
window.addEventListener('pointerdown',e=>{
 if(e.pointerType==='touch'&&!touched){touched=true;instructions()}
 if(quiet&&e.pointerType==='touch')clean(false);
 wake();
},{passive:true});
canvas.addEventListener('pointerdown',e=>{
 if(!ready||gesture||e.button!==0||mode==='compare')return;
 canvas.setPointerCapture(e.pointerId);
 gesture={id:e.pointerId,x:e.clientX,y:e.clientY,looking:false};
});
canvas.addEventListener('pointermove',e=>{
 if(e.pointerId!==gesture?.id)return;
 const dx=e.clientX-gesture.x,dy=e.clientY-gesture.y;
 if(!gesture.looking){
  if(Math.hypot(dx,dy)<4)return;
  if(mode!=='free')explore();
  body.classList.add('drag');gesture.looking=true;
 }
 const step=e.pointerType==='touch'?.0042:.003;
 lookX+=dx*step;lookY-=dy*step;
 gesture.x=e.clientX;gesture.y=e.clientY;
});
canvas.addEventListener('pointerup',e=>{
 if(e.pointerId===gesture?.id&&!gesture.looking&&mode==='tour'&&e.pointerType!=='touch')toggle();
});
canvas.addEventListener('lostpointercapture',e=>{
 if(e.pointerId!==gesture?.id)return;
 gesture=null;body.classList.remove('drag');wake();
});
const stick=$('steer');
function steer(e){
 if(moving!==e.pointerId)return;
 const b=stick.getBoundingClientRect(),x=e.clientX-b.left-b.width/2,y=e.clientY-b.top-b.height/2;
 const m=Math.max(34,Math.hypot(x,y));
 const s=clamp((Math.hypot(x,y)-3)/31,0,1);
 stickX=s*x/m;stickY=s*y/m;
 stick.firstElementChild.style.transform='translate('+x/m*32+'px,'+y/m*32+'px)';
}
stick.onpointerdown=e=>{
 if(moving!==null)return;
 moving=e.pointerId;stick.setPointerCapture(moving);steer(e);
};
stick.onpointermove=steer;
stick.onlostpointercapture=e=>{
 if(e.pointerId!==moving)return;
 stick.firstElementChild.style.transform='';moving=null;stickX=stickY=0;
};
const keys=['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','PageUp','PageDown'];
window.addEventListener('keyup',e=>down.delete(e.code));
window.addEventListener('keydown',e=>{
 if(!ready||e.metaKey||e.ctrlKey||e.altKey||e.defaultPrevented)return;
 wake();
 if(menu.open)return;
 if(e.key==='Tab'&&quiet)clean(false);
 const range=e.target.matches?.('input[type=range]');
 if(range&&[...keys.slice(4),'Home','End'].includes(e.code))return;
 if(e.code==='Space'&&e.target.matches?.('button:focus-visible,a:focus-visible'))return;
 if(mode==='compare'){
  if(e.code==='KeyC'||e.code==='Escape')leaveComparison();
  else if(e.code==='ArrowLeft')reference(matching-1);
  else if(e.code==='ArrowRight')reference(matching+1);
  else if(e.code==='KeyF')fullscreen();
  else if(e.code==='KeyM'&&!e.repeat)sound();
  else if(/^[1-6]$/.test(e.key))reference(Number(e.key)-1);
  else return;
  e.preventDefault();return;
 }
 if(e.key==='Shift')down.add(e.code);
 if(keys.includes(e.code)){
  if(mode!=='free')explore();
  down.add(e.code);e.preventDefault();return;
 }
 if(e.repeat)return;
 if(e.code==='Space')toggle();
 else if(e.code==='KeyM')sound();
 else if(e.code==='KeyC')compare();
 else if(e.code==='KeyF')fullscreen();
 else if(e.code==='KeyE')mode==='free'?tour(frame):explore();
 else if(e.code==='KeyV'){
  scope.checked=!scope.checked;framing();
  notify(scope.checked?'Guided walk  ·  Film frame 21∶9':'Guided walk  ·  Fill window',1650);
 }
 else if(e.code==='KeyH'&&mode!=='cover')clean(!quiet);
 else if(e.key==='?'||e.code==='Slash')settings();
 else if(/^[1-6]$/.test(e.key))explore(Number(e.key)-1);
 else if(e.key==='Escape'){
  if(quiet)clean(false);else if(!document.fullscreenElement)home();
 }else return;
 e.preventDefault();
});
function held(code){return down.has(code)?1:0}
function navigate(dt){
 const f=held('KeyW')+held('ArrowUp')-held('KeyS')-held('ArrowDown')-stickY;
 const side=held('KeyD')-held('KeyA')+stickX;
 const yaw=lookX+dt*1.6*(held('ArrowRight')-held('ArrowLeft'));
 const pitch=lookY+dt*1.2*(held('PageUp')-held('PageDown'));
 live.bin.move(dt,f,side,yaw,pitch,held('ShiftLeft')||held('ShiftRight'));
 lookX=lookY=0;
}

const target=1000/60;
let pixels=compact?860000:2080000;
autoPixels=pixels;
function adjustSize(t){
 const b=$('view').getBoundingClientRect(), aspect=b.width/Math.max(1,b.height);
 if(b.width<1||b.height<1)return;
 const limit=quality.value==='auto'?autoPixels:quality.value==='light'?(compact?465000:790000):(compact?1520000:3180000);
 const ratio=Math.min(devicePixelRatio,Math.sqrt(limit/(b.width*b.height)),4096/Math.max(b.width,b.height));
 const h=Math.max(2,Math.round(b.height*ratio/2)*2);
 const w=Math.max(2,Math.round(h*aspect/2)*2);
 if(mode==='compare')live.resize(1344,576);
 else if(scope.checked&&mode==='tour'){
  const block=Math.max(1,Math.round(w/14));
  live.resize(block*14,block*6);
 }
 else live.resize(w,h);
 sizeDirty=false;redraw=true;lastResize=t;
 if($('rate').checked)$('speed').value=canvas.width+' × '+canvas.height;
}
function monitor(t,gap,active){
 if(!active){startWindow=0;count=0;return}
 if(trace&&gap>0){
  diagnostics.samples.push([t,gap,frame,canvas.width,canvas.height,live.info.visible,live.info.batches]);
  if(diagnostics.samples.length>14400)diagnostics.samples.splice(0,3600);
 }
 if(!startWindow){startWindow=t;count=0;return}
 count++;
 if(t-startWindow<980)return;
 const hz=1000*count/(t-startWindow);
 startWindow=t;count=0;
 smooth=(!smooth||Math.abs(hz-smooth)>8)?hz:.65*hz+.35*smooth;
 diagnostics.lastTime=smooth;
 if($('rate').checked)$('speed').value=Math.round(smooth)+' fps · '+canvas.width+' × '+canvas.height;
 if(quality.value!=='auto'||t-lastResize<1700||dragging)return;
 const p=canvas.width*canvas.height, min=compact?315000:560000;
 if(hz<54&&p>min*1.05){
  autoPixels=Math.max(min,p*clamp(hz/60,.65,.86));
  sizeDirty=true;slack=0;
 }else if(hz>59&&p<pixels*.97){
  if(++slack>5){
   if(autoPixels<pixels){
    autoPixels=Math.min(pixels,autoPixels*1.13);
    sizeDirty=true;
   }
   slack=0;
  }
 }else slack=0;
}
function tick(t){
 if(failed||!ready)return;
 requestAnimationFrame(tick);
 if(document.hidden)return;
 const active=!menu.open&&(mode==='free'||mode==='tour'&&playing&&!dragging||mode==='cover'&&!reduce.checked);
 if(!active&&!redraw&&!sizeDirty)return;
 if(!redraw&&!sizeDirty&&t<due-2)return;
 const gap=lastDraw?t-lastDraw:0,dt=Math.min(.12,gap/1000);
 due=!due||t-due>target? t+target : due+target;
 lastDraw=t;
 try{
  if(sizeDirty)adjustSize(t);
  if(mode==='tour'){
   if(active){
    frame=Math.min(last,frame+dt*rate);
    if(frame>=last)syncPlay(false);
   }
   clock=frame/24;live.bin.pose(frame);timeline();
  }else if(mode==='free'&&active){clock+=dt;navigate(dt)}
  else if(mode==='cover'&&active)clock+=dt*.75;
  const wide=canvas.width/canvas.height;
  const zoom=wide<1.1?1+clamp((1.1-wide)*.95,0,.63):1;
  const shutter=$('blur').checked&&!reduce.checked?.42:0;
  const grain=$('grain').checked;
  if(mode==='compare')live.draw(stills[matching]/24,1,1,1,shutter,grain);
  else live.draw(clock,Number($('color').value),reduce.checked?0:1,zoom,mode==='tour'?shutter:0,grain,mode==='tour'?shutter:shutter*.605);
  audio.update(live.camera);
  monitor(t,gap,active);
  redraw=false;
 }catch(error){fault(error)}
}
function fault(error){
 if(failed)return;
 failed=true;ready=false;
 console.warn('Walk the court',String(error));
 if(audio.enabled)audio.toggle().catch(()=>{});
 switchTo('cover');body.classList.remove('ready');
 $('progress').hidden=$('start').hidden=true;
 $('fallback').hidden=false;$('speed').hidden=true;
 $('engine').textContent='Film';
 for(const b of buttons)$(b).hidden=true;
 $('message').textContent=/WebGPU|adapter/i.test(String(error))?
  '3D needs hardware acceleration and WebGPU or WebGL 2. You can still watch the film here.':
  'The 3D scene couldn’t load. Try again, or watch the film here.';
 canvas.tabIndex=-1;
}
let percent=-1;
function progress(n){
 const next=Math.min(99,Math.floor(n/(compact?208600:398800)));
 if(next===percent)return;
 percent=next;
 $('track').firstElementChild.style.transform='scaleX('+(next/100)+')';
 $('percent').value=next+'%';
 if(next>=95)$('activity').textContent='Preparing the light';
}
async function enter(){
 instructions();
 const options={compact,samples:compact?1:4,measure:trace,onProgress:progress,onFault:fault};
 if(navigator.gpu&&!query.has('webgl')){
  try{live=await create(canvas,options)}
  catch(error){
   if(!/adapter|WebGPU unavailable|requestDevice/i.test(String(error)))throw error;
  }
 }
 if(!live){
  compact=true;pixels=autoPixels=860000;
  const {createGL}=await import('./compat.js?v=4');
  live=await createGL(canvas,options);
 }
 $('engine').textContent=live.backend;
 if(failed)return;
 live.bin.pose(frame);
 adjustSize(performance.now());
 live.draw(clock,1,reduce.checked?0:1);
 await live.settled();
 if(failed)return;
 live.water.more.then(()=>{redraw=true;setTimeout(()=>{redraw=true},335)});
 if(live.water.detail)live.water.detail().then(ok=>{
  // An inspection may already be paused when the last ripples arrive.
  if(ok)setTimeout(()=>{redraw=true},365);
 });
 if(trace)window.courtBench={live,diagnostics,get state(){return{mode,frame,playing,clock,matching,compact,ready}}};
 ready=true;body.classList.add('ready');
 $('progress').hidden=true;$('start').hidden=false;
 for(const id of buttons)$(id).disabled=false;
 if(query.has('compare'))compare(stills.indexOf(Number(query.get('compare'))));
 else if(query.has('tour'))tour(query.get('tour')==='fountain'?155:0);
 else if(query.has('walk')){
  if(query.get('walk')==='fountain'){
   frame=211;clock=frame/24;live.bin.pose(frame);
  }
  explore();
 }
 requestAnimationFrame(tick);
}
enter().catch(fault);
