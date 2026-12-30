const $ = id => document.getElementById(id);
const voices = [
  ['kick','Bass drum'],['snare','Snare'],['clap','Hand clap'],['closed-hat','Closed hi-hat'],['open-hat','Open hi-hat'],
  ['low-tom','Low tom'],['mid-tom','Mid tom'],['high-tom','High tom'],['low-conga','Low conga'],['mid-conga','Mid conga'],
  ['high-conga','High conga'],['rim','Rim shot'],['clave','Claves'],['maraca','Maracas'],['cowbell','Cowbell'],['cymbal','Cymbal']
];
const makeBank = () => ({ rows: Array(17).fill(0), length:16 });
const initial = () => ({ banks:Array.from({length:4},makeBank), bank:0, bpm:120, swing:0, master:75, levels:voices.map((_,i)=>i===0?85:60), pitch:voices.map(()=>0), muted:voices.map(()=>false), solo:voices.map(()=>false) });
let state = initial();
const storageKey = '808-blood-v1';
function validate(data) {
  const bounded = (n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  const array = (a,n,check)=>Array.isArray(a)&&a.length===n&&a.every(check);
  if (!data || !array(data.banks,4,b=>b&&[4,8,12,16].includes(b.length)&&array(b.rows,17,n=>bounded(n,0,65535))) ||
      !bounded(data.bank,0,3)||!bounded(data.bpm,40,240)||!bounded(data.swing,0,75)||!bounded(data.master,0,100)||
      !array(data.levels,16,n=>bounded(n,0,100))||!array(data.pitch,16,n=>bounded(n,-12,12))||
      !array(data.muted,16,n=>typeof n==='boolean')||!array(data.solo,16,n=>typeof n==='boolean')) throw Error('Invalid pattern file');
  return data;
}
try { const saved=localStorage.getItem(storageKey); if(saved) state=validate(JSON.parse(saved)); } catch {}
const persist = ()=>{try{localStorage.setItem(storageKey,JSON.stringify(state));}catch{}};
const bank = ()=>state.banks[state.bank];
let engine, context, master, buffers, playing=false, starting=false, transportGeneration=0, timer, step=0, nextTime=0, playhead=-1;
let scheduled=[], active=new Set(), hat=null;
const stepButtons=[];
const hardware = document.body.dataset.edition === 'hardware';
const voiceCodes = ['BD','SD','CP','CH','OH','LT','MT','HT','LC','MC','HC','RS','CL','MA','CB','CY','ACC'];
const voiceLabels = ['Bass Drum','Snare Drum','Hand Clap','Closed Hi-Hat','Open Hi-Hat','Low Tom','Mid Tom','High Tom','Low Conga','Mid Conga','High Conga','Rim Shot','Claves','Maracas','Cowbell','Cymbal','Accent'];
let selectedVoice = 0;
function updateDial(input) {
  if (!input || !input.closest('.dial')) return;
  const fraction = (Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min));
  input.closest('.dial').style.setProperty('--turn',(-135+270*fraction)+'deg');
}
function toggleStep(i,j) {
  if(!engine)return;
  bank().rows[i]=engine.drum_toggle(bank().rows[i],j)>>>0;
  persist();updateSteps();
}
async function audition(i) {
  if(!engine || i===16)return;
  try{await audioReady();trigger(i,context.currentTime,0);}catch(e){report(e.message);}
}
function makeDial(i,key,label,min,max,suffix) {
  const wrapper=document.createElement('label');wrapper.className='knob';
  const name=document.createElement('span');name.textContent=label;
  const dial=document.createElement('div');dial.className='dial';
  const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.value=state[key][i];
  input.setAttribute('aria-label',voices[i][1]+' '+label.toLowerCase());
  const out=document.createElement('output');out.value=input.value+suffix;
  input.oninput=()=>{state[key][i]=Number(input.value);out.value=input.value+suffix;updateDial(input);persist();};
  dial.append(input);wrapper.append(name,dial,out);updateDial(input);return wrapper;
}
function drawHardware(){
  $('voices').replaceChildren(...voiceCodes.map((code,i)=>{
    const name=i===16?'Accent':voices[i][1];
    const b=textButton('','Select '+name,()=>{selectedVoice=i;draw();},'voice-select-button');
    const label=document.createElement('span');label.className='voice-name';label.textContent=voiceLabels[i];
    const abbreviation=document.createElement('span');abbreviation.className='voice-code';abbreviation.textContent=code;
    b.append(label,abbreviation);
    b.classList.toggle('active',i===selectedVoice);b.setAttribute('aria-pressed',String(i===selectedVoice));b.title=voiceLabels[i];return b;
  }));
  const i=selectedVoice,name=i===16?'Accent':voices[i][1];
  $('voiceCode').textContent=String(i+1).padStart(2,'0')+' · '+voiceCodes[i];
  $('selectedVoice').textContent=name;
  $('voiceDescription').textContent=i===16?'Add emphasis to all voices on selected steps.':'Select steps to program '+name.toLowerCase()+'.';
  $('voiceControls').replaceChildren();
  if(i!==16){
    const buttons=document.createElement('div');buttons.className='voice-buttons';
    buttons.append(textButton('Audition','Audition '+name,()=>audition(i)));
    for(const [key,label] of [['muted','Mute'],['solo','Solo']]){
      const b=textButton(label,label+' '+name,()=>{state[key][i]=!state[key][i];persist();b.classList.toggle('active',state[key][i]);b.setAttribute('aria-pressed',String(state[key][i]));});
      b.classList.toggle('active',state[key][i]);b.setAttribute('aria-pressed',String(state[key][i]));buttons.append(b);
    }
    $('voiceControls').append(makeDial(i,'levels','LEVEL',0,100,'%'),makeDial(i,'pitch','TUNE',-12,12,' st'),buttons);
  }
  $('grid').replaceChildren();stepButtons.length=0;
  const pads=[];
  for(let j=0;j<16;j++){
    const b=textButton(String(j+1).padStart(2,'0'),name+' step '+(j+1),()=>toggleStep(i,j),'pad group'+Math.floor(j/4));
    pads.push(b);$('grid').append(b);
  }
  stepButtons[i]=pads;
  $('bankDisplay').textContent='BANK '+String.fromCharCode(65+state.bank);
}

function textButton(text, label, handler, cls='') {
  const button=document.createElement('button');button.textContent=text;button.className=cls;button.setAttribute('aria-label',label);button.addEventListener('click',handler);return button;
}
function slider(i,key,min,max) {
  const input=document.createElement('input');input.type='range';input.min=min;input.max=max;input.value=state[key][i];input.className='mix';
  input.setAttribute('aria-label',voices[i][1]+' '+(key==='pitch'?'tuning in semitones':'level')); input.title=input.value;
  input.oninput=()=>{state[key][i]=Number(input.value);input.title=input.value;persist();};return input;
}
function draw() {
  if(hardware)drawHardware();else drawGrid();
  drawTransport();
  updateSteps();
}
function drawGrid() {
  $('grid').replaceChildren();stepButtons.length=0;
  const head=document.createElement('div');head.className='row head';
  for(const title of ['INSTRUMENT','M','S','LEVEL','TUNE',...Array.from({length:16},(_,i)=>String(i+1).padStart(2,'0'))]) {const s=document.createElement('span');s.textContent=title;head.append(s);}
  $('grid').append(head);
  for(let i=0;i<17;i++) {
    const row=document.createElement('div');row.className='row'+(i===16?' accent':'');
    const name=i===16?'Accent':voices[i][1];
    if(i===16){const label=document.createElement('span');label.className='voice';label.textContent=name;row.append(label,...Array.from({length:4},()=>document.createElement('span')));}
    else {
      row.append(textButton(name,'Audition '+name,()=>audition(i),'voice'));
      for(const [key,label] of [['muted','Mute'],['solo','Solo']]) {const b=textButton(label[0],label+' '+name,()=>{state[key][i]=!state[key][i];persist();b.classList.toggle('active',state[key][i]);b.setAttribute('aria-pressed',String(state[key][i]));},key==='muted'?'mute':'solo');b.classList.toggle('active',state[key][i]);b.setAttribute('aria-pressed',String(state[key][i]));row.append(b);}
      row.append(slider(i,'levels',0,100),slider(i,'pitch',-12,12));
    }
    const buttons=[];
    for(let j=0;j<16;j++){
      const b=textButton('',name+' step '+(j+1),()=>{if(!engine)return;toggleStep(i,j);},'step group'+Math.floor(j/4));buttons.push(b);row.append(b);
    }
    stepButtons.push(buttons);$('grid').append(row);
  }
  }
function drawTransport(){
  $('banks').replaceChildren(...state.banks.map((_,i)=>{const b=textButton((hardware?'':'Pattern ')+String.fromCharCode(65+i),'Select pattern '+String.fromCharCode(65+i),()=>{state.bank=i;step%=bank().length;persist();draw();},'bank');b.classList.toggle('active',state.bank===i);b.setAttribute('aria-pressed',String(state.bank===i));return b;}));
  for(const id of ['tempo','swing','master','length']){const key=id==='tempo'?'bpm':id;$(id).value=id==='length'?bank().length:state[key];updateDial($(id));}
  $('tempoOut').value=state.bpm+' BPM';$('swingOut').value=state.swing+'%';$('masterOut').value=state.master+'%';
  updateSteps();
}
function updateSteps(){
  stepButtons.forEach((row,i)=>row.forEach((b,j)=>{const on=engine?engine.drum_hit(bank().rows[i],j):((bank().rows[i]>>>j)&1);b.classList.toggle('on',!!on);b.classList.toggle('outside',j>=bank().length);b.classList.toggle('current',playing&&j===playhead);b.setAttribute('aria-pressed',String(!!on));}));
}
function report(message){$('status').textContent=message;}
let audioPromise;
async function audioReady(){
  if(!context){context=new AudioContext();master=context.createGain();master.gain.value=state.master/100;const limiter=context.createDynamicsCompressor();master.connect(limiter).connect(context.destination);}
  await context.resume();
  if(!audioPromise)audioPromise=Promise.all(voices.map(async ([id])=>{const r=await fetch('samples/'+id+'.wav');if(!r.ok)throw Error('Missing sample: '+id);return context.decodeAudioData(await r.arrayBuffer());})).then(b=>{buffers=b;}).catch(e=>{audioPromise=null;throw e;});
  await audioPromise;
}
function trigger(i,time,accent){
  const src=context.createBufferSource(), gain=context.createGain();
  src.buffer=buffers[i];src.playbackRate.value=2**(state.pitch[i]/12);
  gain.gain.value=engine.drum_gain(state.levels[i]/100,accent,0.45)*0.55;
  src.connect(gain).connect(master);
  if(i===3||i===4){if(hat){try{hat.stop(time);}catch{}}hat=src;}
  active.add(src);src.onended=()=>{active.delete(src);src.disconnect();gain.disconnect();};src.start(time);
}
function schedule(){
  while(nextTime<context.currentTime+0.1){
    if(nextTime<context.currentTime-0.1){nextTime=context.currentTime+0.02;}
    const current=bank();step%=current.length;
    const accent=engine.drum_hit(current.rows[16],step);
    const solo=state.solo.some(Boolean);
    // Open hat before closed hat, so a simultaneous closed hit chokes the open one.
    for(const i of [0,1,2,4,3,5,6,7,8,9,10,11,12,13,14,15]){
      if(!state.muted[i]&&(!solo||state.solo[i])&&engine.drum_hit(current.rows[i],step))trigger(i,nextTime,accent);
    }
    scheduled.push({time:nextTime,step});
    nextTime+=engine.drum_interval(state.bpm,state.swing/100,step);
    step=engine.drum_next(step,current.length);
  }
}
function animate(){if(playing){while(scheduled.length&&scheduled[0].time<=context.currentTime){playhead=scheduled.shift().step;updateSteps();}}requestAnimationFrame(animate);}
async function play(){
  if(!engine||playing||starting)return;starting=true;const generation=++transportGeneration;
  try{await audioReady();if(generation!==transportGeneration)return;playing=true;step=0;nextTime=context.currentTime+0.06;scheduled=[];timer=setInterval(schedule,25);schedule();$('play').textContent='❚❚ Stop';report('Playing');}catch(e){if(generation===transportGeneration)report(e.message);}finally{if(generation===transportGeneration)starting=false;}
}
function stop(){transportGeneration++;starting=false;playing=false;clearInterval(timer);scheduled=[];playhead=-1;for(const src of active){try{src.stop();}catch{}}hat=null;$('play').textContent='▶ Play';report(engine?'Ready':'Engine unavailable');updateSteps();}
$('play').onclick=()=>playing||starting?stop():play();$('stop').onclick=stop;
for(const [id,key] of [['tempo','bpm'],['swing','swing'],['master','master']])$(id).oninput=()=>{state[key]=Number($(id).value);updateDial($(id));$(id+'Out').value=state[key]+(id==='tempo'?' BPM':'%');if(master)master.gain.value=state.master/100;persist();};
$('length').onchange=()=>{bank().length=Number($('length').value);step%=bank().length;persist();updateSteps();};
$('clear').onclick=()=>{bank().rows.fill(0);persist();updateSteps();};
$('demo').onclick=()=>{bank().rows=[0x1111,0x1010,0x1010,0x5555,0x4040,0,0,0,0,0,0,0x0080,0,0,0,0,0x1111];persist();updateSteps();};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(state,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='808-patterns.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
$('load').onclick=()=>$('file').click();
$('file').onchange=async()=>{try{state=validate(JSON.parse(await $('file').files[0].text()));stop();persist();draw();if(master)master.gain.value=state.master/100;}catch(e){report(e.message);}finally{$('file').value='';}};
document.addEventListener('keydown',e=>{if(e.code==='Space'&&!['INPUT','BUTTON','SELECT'].includes(e.target.tagName)){e.preventDefault();if(playing||starting)stop();else play();}});
draw();animate();
try{const r=await fetch('drum.wasm');if(!r.ok)throw Error('Build drum.wasm first');const result=await WebAssembly.instantiate(await r.arrayBuffer());engine=result.instance.exports;$('play').disabled=false;report('Ready');updateSteps();}catch(e){report('Engine: '+e.message);}
