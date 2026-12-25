const canvas=document.getElementById('designCanvas');
const ctx=canvas.getContext('2d');
const stage=document.getElementById('stageArea');
const wrap=document.getElementById('canvasWrap');
const list=document.getElementById('layerList');
const prop=document.getElementById('propertiesPanel');
const empty=document.getElementById('emptyState');
const toastEl=document.getElementById('toast');
const fileInput=document.getElementById('fileInput');
let background=null, backgroundLabel='Original image', layers=[], selectedId=null, designTitle='Untitled design', zoom=1, history=[], future=[], dragging=null, toastTimer, workerScript=null, ocrCancelled=false, currentObjectUrl=null;
let durationSeconds=6, fps=30, currentFrame=0, isPlaying=false, playbackRaf=null, lastPlaybackStamp=0, musicFile=null, musicUrl=null, audioVolume=.45, renderPollTimer=null, outputFormat='portrait', backgroundFit='blur', audioStart=0;
const uid=()=>Math.random().toString(36).slice(2,10);
const esc=(s)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function snapshot(){return JSON.stringify({layers,selectedId,designTitle});}
function remember(){history.push(snapshot());if(history.length>60)history.shift();future=[];syncHistoryButtons();}
function restore(state){const d=JSON.parse(state);layers=d.layers;selectedId=d.selectedId;designTitle=d.designTitle;updateTitle();draw();renderLayers();renderProperties();renderTimeline();scheduleAutosave();}
function undo(){if(!history.length)return;future.push(snapshot());restore(history.pop());syncHistoryButtons();}
function redo(){if(!future.length)return;history.push(snapshot());restore(future.pop());syncHistoryButtons();}
function syncHistoryButtons(){document.getElementById('undoBtn').style.opacity=history.length?'1':'.4';document.getElementById('redoBtn').style.opacity=future.length?'1':'.4';}
function notify(message){toastEl.textContent=message;toastEl.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>toastEl.classList.remove('show'),2600);}
function updateTitle(){document.getElementById('designName').textContent=designTitle;document.getElementById('crumbName').textContent=designTitle;document.title=designTitle==='Untitled design'?'Remix Studio':designTitle+' · Remix Studio';}
function loadImage(src,name){const img=new Image();img.onload=()=>{if(typeof stopPreview==='function')stopPreview();if(typeof setCurrentFrame==='function')setCurrentFrame(0);variantBase=null;variantItems=[];renderVariantNav();if(currentObjectUrl){URL.revokeObjectURL(currentObjectUrl);currentObjectUrl=null;}const max=1800,scale=Math.min(1,max/Math.max(img.naturalWidth,img.naturalHeight));const w=Math.round(img.naturalWidth*scale),h=Math.round(img.naturalHeight*scale);background=document.createElement('canvas');background.width=w;background.height=h;background.getContext('2d').drawImage(img,0,0,w,h);backgroundLabel='Original image';canvas.width=w;canvas.height=h;layers=[];selectedId=null;designTitle=name||'Untitled design';updateTitle();empty.style.display='none';wrap.classList.add('visible');document.getElementById('dimensions').textContent=w+' × '+h;zoom=1;setZoomLabel();fitCanvas();draw();renderLayers();renderProperties();document.querySelectorAll('.sample-card').forEach(el=>el.classList.toggle('active',el.dataset.src===src));history=[];future=[];syncHistoryButtons();document.querySelector('.save-state').innerHTML='<i></i> Editing locally';};img.onerror=()=>notify('Could not open that image. Try another file.');img.src=src;}
function fitCanvas(){if(!background)return;const pad=32,availW=Math.max(100,stage.clientWidth-pad*2),availH=Math.max(100,stage.clientHeight-pad*2);const fit=Math.min(availW/canvas.width,availH/canvas.height,1);canvas.style.width=Math.round(canvas.width*fit*zoom)+'px';canvas.style.height=Math.round(canvas.height*fit*zoom)+'px';updateFrameGuide();}
// Show the crop area in the preview when the export frame cuts the design.
function updateFrameGuide(){const guide=document.getElementById('frameGuide'),hole=document.getElementById('frameGuideHole');if(!guide||!hole)return;if(!background||backgroundFit!=='crop'||outputFormat==='source'){guide.hidden=true;return;}const out=getOutputDimensions(),w=canvas.width,h=canvas.height;const scale=Math.max(out.width/w,out.height/h);const fw=Math.min(w,out.width/scale),fh=Math.min(h,out.height/scale);if(fw>=w&&fh>=h){guide.hidden=true;return;}guide.hidden=false;hole.style.left=((w-fw)/2/w*100)+'%';hole.style.top=((h-fh)/2/h*100)+'%';hole.style.width=(fw/w*100)+'%';hole.style.height=(fh/h*100)+'%';}
function setZoomLabel(){document.getElementById('zoomValue').textContent=zoom===1?'Fit':Math.round(zoom*100)+'%';fitCanvas();}
function clamp01(value){return Math.max(0,Math.min(1,value));}
function animationFor(layer, frame){
  const motion=layer.motion||{preset:'none',startFrame:0,durationFrames:24};
  const preset=motion.preset||'none';
  if(preset==='none')return{visible:true,alpha:1,dx:0,dy:0,scale:1,reveal:1};
  const start=Math.max(0,Number(motion.startFrame)||0);
  const duration=Math.max(1,Number(motion.durationFrames)||24);
  const raw=clamp01((frame-start)/duration);
  const ease=1-Math.pow(1-raw,3);
  const state={visible:raw>0,alpha:1,dx:0,dy:0,scale:1,reveal:ease};
  if(preset==='fade')state.alpha=ease;
  if(preset==='fade-up'){state.alpha=ease;state.dy=(1-ease)*28;}
  if(preset==='slide-left'){state.alpha=ease;state.dx=(1-ease)*48;}
  if(preset==='slide-right'){state.alpha=ease;state.dx=(ease-1)*48;}
  if(preset==='zoom-in'){state.alpha=ease;state.scale=.82+.18*ease;}
  if(preset==='pop'){const overshoot=1+Math.sin(raw*Math.PI)*.07;state.alpha=ease;state.scale=(.72+.28*ease)*overshoot;}
  if(preset==='wipe')state.reveal=ease;
  if(preset==='typewriter')state.reveal=raw;
  if(preset==='float'){state.alpha=1;state.dy=Math.sin((frame-start)/Math.max(1,duration)*Math.PI*2)*5;}
  if(preset==='blink'){state.visible=frame>=start;state.alpha=Math.floor(((frame-start)/duration)*2)%2===0?1:0;}
  return state;
}
function layerHighlights(l){
  if(!l||!Array.isArray(l.highlights))return [];
  return l.highlights.map(h=>({text:String(h?.text||''),color:toHex(h?.color,'#d5f36a')})).filter(h=>h.text.trim());
}
function highlightWordsOf(l){return layerHighlights(l).map(h=>h.text).join(', ');}
function highlightColorOf(l){return layerHighlights(l)[0]?.color||'#d5f36a';}
// Split one line into colored runs. Each highlight entry colors every match of its text.
function textRuns(line,highlights,baseColor){
  if(!highlights.length)return [{text:line,color:baseColor}];
  const lower=String(line).toLowerCase();
  const marks=new Array(String(line).length).fill(null);
  for(const h of highlights){
    const needle=h.text.toLowerCase();
    if(!needle)continue;
    let from=0;
    while(from<=lower.length-needle.length){
      const at=lower.indexOf(needle,from);
      if(at<0)break;
      for(let i=at;i<at+needle.length;i++)if(!marks[i])marks[i]=h.color;
      from=at+needle.length;
    }
  }
  const runs=[];
  for(let i=0;i<line.length;i++){
    const color=marks[i]||baseColor;
    const last=runs[runs.length-1];
    if(last&&last.color===color)last.text+=line[i];
    else runs.push({text:line[i],color});
  }
  return runs.length?runs:[{text:'',color:baseColor}];
}
function drawTextLine(l,line,y,highlights){
  const baseColor=l.color||'#171816';
  const align=l.align||'left';
  if(!highlights.length){ctx.fillStyle=baseColor;ctx.textAlign=align;ctx.fillText(line,align==='center'?l.x+l.w/2:l.x,y,l.w||undefined);return;}
  const runs=textRuns(line,highlights,baseColor);
  const widths=runs.map(r=>ctx.measureText(r.text).width);
  const total=widths.reduce((a,b)=>a+b,0);
  const maxWidth=Number(l.w)||0;
  const scaleX=maxWidth&&total>maxWidth?maxWidth/total:1;
  const startX=align==='center'?l.x+maxWidth/2-total*scaleX/2:align==='right'?l.x+maxWidth-total*scaleX:l.x;
  ctx.save();
  ctx.textAlign='left';
  ctx.translate(startX,y);
  ctx.scale(scaleX,1);
  let offset=0;
  runs.forEach((run,i)=>{ctx.fillStyle=run.color;ctx.fillText(run.text,offset,0);offset+=widths[i];});
  ctx.restore();
}
function wireHighlightFields(l){
  const words=prop.querySelector('[data-highlight="words"]');
  const color=prop.querySelector('[data-highlight="color"]');
  if(!words||!color)return;
  const apply=(list,hex)=>{l.highlights=list.map(text=>({text,color:hex}));draw();scheduleAutosave();};
  const wordList=()=>words.value.split(',').map(s=>s.trim()).filter(Boolean);
  words.addEventListener('focus',()=>remember(),{once:true});
  color.addEventListener('focus',()=>remember(),{once:true});
  words.addEventListener('input',()=>apply(wordList(),color.value||'#d5f36a'));
  color.addEventListener('input',()=>{
    const hex=color.value||'#d5f36a';
    apply(wordList(),hex);
    const label=color.closest('.field')?.querySelector('.color-value');
    if(label)label.textContent=hex.toUpperCase();
  });
}
function draw(showSelection=true,frame=currentFrame){
  if(!background)return;
  ctx.clearRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(background,0,0);
  for(const l of layers){
    if(l.hidden)continue;
    const motion=animationFor(l,frame);
    if(!motion.visible)continue;
    const bounds=getBounds(l);
    ctx.save();
    ctx.globalAlpha=(l.opacity??1)*motion.alpha;
    ctx.translate(motion.dx, motion.dy);
    if(motion.scale!==1){const cx=bounds.x+bounds.w/2,cy=bounds.y+bounds.h/2;ctx.translate(cx,cy);ctx.scale(motion.scale,motion.scale);ctx.translate(-cx,-cy);}
    if((l.motion?.preset||'none')==='wipe'){
      ctx.beginPath();ctx.rect(bounds.x,bounds.y,bounds.w*motion.reveal,bounds.h);ctx.clip();
    }
    if(l.type==='text'){
      ctx.textBaseline='top';
      ctx.font=(l.bold?'700 ':'500 ')+(Number(l.size)||30)+'px '+(l.font||'Arial');
      const fullText=String(l.text||'');
      const renderText=(l.motion?.preset||'none')==='typewriter'?fullText.slice(0,Math.ceil(fullText.length*motion.reveal)):fullText;
      const lines=renderText.split(String.fromCharCode(10));
      const lineHeight=(Number(l.size)||30)*(Number(l.lineHeight)||1.05);
      const highlights=layerHighlights(l);
      lines.forEach((line,i)=>drawTextLine(l,line,l.y+i*lineHeight,highlights));
    }else if(l.type==='cover'||l.type==='rect'){
      ctx.fillStyle=l.color||'#ffffff';ctx.fillRect(l.x,l.y,l.w,l.h);
    }else if(l.type==='ellipse'){
      ctx.fillStyle=l.color||'#ffffff';ctx.beginPath();ctx.ellipse(l.x+l.w/2,l.y+l.h/2,Math.max(1,Math.abs(l.w/2)),Math.max(1,Math.abs(l.h/2)),0,0,Math.PI*2);ctx.fill();
    }else if(l.type==='line'){
      ctx.strokeStyle=l.color||'#111111';ctx.lineWidth=Number(l.thickness)||3;ctx.beginPath();ctx.moveTo(l.x,l.y);ctx.lineTo(l.x+l.w,l.y+l.h);ctx.stroke();
    }
    ctx.restore();
  }
  if(showSelection&&selectedId){
    const l=layers.find(x=>x.id===selectedId);
    if(l&&!l.hidden){const bounds=getBounds(l);ctx.save();ctx.strokeStyle='#8eaa35';ctx.lineWidth=Math.max(1,canvas.width/700);ctx.setLineDash([5,4]);ctx.strokeRect(bounds.x,bounds.y,bounds.w,bounds.h);ctx.setLineDash([]);ctx.fillStyle='#8eaa35';ctx.fillRect(bounds.x-2,bounds.y-2,4,4);ctx.fillRect(bounds.x+bounds.w-2,bounds.y+bounds.h-2,4,4);ctx.restore();}
  }
}
function getBounds(l){if(l.type==='text'){const lineCount=String(l.text||'').split(String.fromCharCode(10)).length;return{x:l.x,y:l.y,w:l.w||canvas.width*.6,h:Math.max(Number(l.size)||30,lineCount*(Number(l.size)||30)*(Number(l.lineHeight)||1.05))};}return{x:Math.min(l.x,l.x+(l.w||0)),y:Math.min(l.y,l.y+(l.h||0)),w:Math.max(12,Math.abs(l.w||0)),h:Math.max(12,Math.abs(l.h||0))};}
function renderLayers(){if(!background){list.innerHTML='';return;}const back='<div class="layer-row '+(!selectedId?'selected':'')+'" data-bg="1"><span class="layer-icon">▧</span><span class="layer-name">'+esc(backgroundLabel)+'</span><span class="layer-eye on">◉</span></div>';const rows=layers.slice().reverse().map(l=>'<div class="layer-row '+(l.id===selectedId?'selected':'')+'" data-id="'+l.id+'"><span class="layer-icon">'+(l.type==='text'?'T':l.type==='ellipse'?'◯':l.type==='line'?'╱':'▧')+'</span><span class="layer-name">'+esc(l.name||l.text||'Cover area')+'</span><button class="layer-eye '+(!l.hidden?'on':'')+'" data-eye="'+l.id+'" title="Toggle visibility">'+(l.hidden?'◌':'◉')+'</button></div>').join('');list.innerHTML=rows+back;list.querySelectorAll('.layer-row').forEach(row=>row.addEventListener('click',e=>{if(e.target.closest('[data-eye]'))return;selectedId=row.dataset.id||null;renderLayers();renderProperties();draw();}));list.querySelectorAll('[data-eye]').forEach(b=>b.addEventListener('click',e=>{e.stopPropagation();const l=layers.find(x=>x.id===b.dataset.eye);if(l){remember();l.hidden=!l.hidden;draw();renderLayers();scheduleAutosave();}}));renderTimeline();}
function field(label,inner){return '<label class="field"><span class="field-label">'+label+'</span>'+inner+'</label>';}
function renderProperties(){const l=layers.find(x=>x.id===selectedId);if(!l){prop.innerHTML='<div class="properties-empty"><div class="select-icon">⌖</div><strong>Select an element</strong><span>Choose a layer on your design to edit it.</span></div>';prop.classList.remove('open');return;}prop.classList.add('open');const position='<div class="two-fields">'+field('X','<input data-key="x" type="number" value="'+Math.round(l.x)+'">')+field('Y','<input data-key="y" type="number" value="'+Math.round(l.y)+'">')+'</div>';let body='';if(l.type==='text'){body+=field('TEXT','<textarea data-key="text" spellcheck="false">'+esc(l.text)+'</textarea>');body+=field('FONT','<select data-key="font"><option '+(l.font==='Arial'?'selected':'')+'>Arial</option><option '+(l.font==='Impact'?'selected':'')+'>Impact</option><option '+(l.font==='Georgia'?'selected':'')+'>Georgia</option><option '+(l.font==='Trebuchet MS'?'selected':'')+'>Trebuchet MS</option><option '+(l.font==='DM Sans'?'selected':'')+'>DM Sans</option></select>');body+='<div class="two-fields">'+field('SIZE','<input data-key="size" type="number" min="8" max="240" value="'+Math.round(l.size)+'">')+field('WEIGHT','<div class="segmented"><button data-bold="0" class="'+(!l.bold?'on':'')+'">Regular</button><button data-bold="1" class="'+(l.bold?'on':'')+'">Bold</button></div>')+'</div>';body+=field('COLOR','<div class="color-row"><input data-key="color" type="color" value="'+(l.color||'#171816')+'"><span class="color-value">'+(l.color||'#171816').toUpperCase()+'</span></div>');body+=field('ALIGN','<div class="segmented"><button data-align="left" class="'+((l.align||'left')==='left'?'on':'')+'">Left</button><button data-align="center" class="'+(l.align==='center'?'on':'')+'">Center</button></div>');body+=field('HIGHLIGHT WORDS','<input data-highlight="words" type="text" placeholder="word, phrase" value="'+esc(highlightWordsOf(l))+'" title="Comma separated. Each word or phrase gets the highlight color.">');body+=field('HIGHLIGHT COLOR','<div class="color-row"><input data-highlight="color" type="color" value="'+highlightColorOf(l)+'"><span class="color-value">'+highlightColorOf(l).toUpperCase()+'</span></div>');body+=position+'<div class="two-fields">'+field('WIDTH','<input data-key="w" type="number" min="10" value="'+Math.round(l.w)+'">')+field('OPACITY','<input data-key="opacity" type="number" min="0" max="1" step=".05" value="'+(l.opacity??1)+'">')+'</div>';body+='<div class="property-divider"></div><span class="property-note">Text is an editable overlay. Cover the old lettering first to make a clean replacement.</span>';}else{body+=field('FILL COLOR','<div class="color-row"><input data-key="color" type="color" value="'+(l.color||'#ffffff')+'"><span class="color-value">'+(l.color||'#ffffff').toUpperCase()+'</span></div>');body+=position+'<div class="two-fields">'+field('WIDTH','<input data-key="w" type="number" min="10" value="'+Math.round(l.w)+'">')+field('HEIGHT','<input data-key="h" type="number" min="10" value="'+Math.round(l.h)+'">')+'</div>'+field('OPACITY','<input data-key="opacity" type="range" min="0" max="1" step=".01" value="'+(l.opacity??1)+'">');body+='<div class="property-divider"></div><span class="property-note">Drag the cover over old text, then choose a fill color that matches the artwork.</span>';}
const motion=l.motion||{preset:'none',startFrame:0,durationFrames:24};
body+='<div class="property-divider"></div><div class="motion-property-heading"><span class="property-kicker">MOTION</span><span class="motion-chip">PER LAYER</span></div>';
body+=field('ANIMATION','<select data-motion-key="preset"><option value="none" '+(motion.preset==='none'?'selected':'')+'>No animation</option><option value="fade" '+(motion.preset==='fade'?'selected':'')+'>Fade in</option><option value="fade-up" '+(motion.preset==='fade-up'?'selected':'')+'>Fade + rise</option><option value="slide-left" '+(motion.preset==='slide-left'?'selected':'')+'>Slide from left</option><option value="slide-right" '+(motion.preset==='slide-right'?'selected':'')+'>Slide from right</option><option value="zoom-in" '+(motion.preset==='zoom-in'?'selected':'')+'>Zoom in</option><option value="pop" '+(motion.preset==='pop'?'selected':'')+'>Pop</option><option value="wipe" '+(motion.preset==='wipe'?'selected':'')+'>Wipe reveal</option><option value="typewriter" '+(motion.preset==='typewriter'?'selected':'')+'>Typewriter</option><option value="float" '+(motion.preset==='float'?'selected':'')+'>Float</option><option value="blink" '+(motion.preset==='blink'?'selected':'')+'>Blink (loop)</option></select>');
body+='<div class="two-fields">'+field('START (SEC)','<input data-motion-key="start" type="number" min="0" max="'+durationSeconds+'" step="0.1" value="'+((Number(motion.startFrame)||0)/fps).toFixed(1)+'">')+field('DURATION (SEC)','<input data-motion-key="duration" type="number" min="0.1" max="'+durationSeconds+'" step="0.1" value="'+((Number(motion.durationFrames)||24)/fps).toFixed(1)+'">')+'</div>';
prop.innerHTML='<div class="property-top"><div><span class="property-kicker">EDIT ELEMENT</span><h2>'+(l.type==='text'?'Text layer':l.type==='line'?'Line layer':l.type==='ellipse'?'Ellipse layer':'Shape layer')+'</h2></div><button class="delete-button" aria-label="Delete layer" title="Delete layer">⌫</button></div>'+body;const del=prop.querySelector('.delete-button');del.onclick=()=>{remember();layers=layers.filter(x=>x.id!==l.id);selectedId=null;renderLayers();renderProperties();draw();};prop.querySelectorAll('[data-key]').forEach(input=>{input.addEventListener('focus',()=>remember(),{once:true});const update=()=>{let v=input.value;if(input.type==='number'||input.type==='range')v=Number(v);l[input.dataset.key]=v;if(input.dataset.key==='text')l.name=v.split(String.fromCharCode(10))[0].slice(0,23);if(input.dataset.key==='color')prop.querySelector('.color-value').textContent=v.toUpperCase();draw();if(input.dataset.key==='text')renderLayers();scheduleAutosave();};input.addEventListener('input',update);input.addEventListener('change',update);});prop.querySelectorAll('[data-bold]').forEach(b=>b.onclick=()=>{remember();l.bold=b.dataset.bold==='1';renderProperties();draw();scheduleAutosave();});prop.querySelectorAll('[data-align]').forEach(b=>b.onclick=()=>{remember();l.align=b.dataset.align;renderProperties();draw();scheduleAutosave();});
prop.querySelectorAll('[data-motion-key]').forEach(input=>{input.addEventListener('focus',()=>remember(),{once:true});input.addEventListener('change',()=>{l.motion=l.motion||{preset:'none',startFrame:0,durationFrames:24};if(input.dataset.motionKey==='preset')l.motion.preset=input.value;else if(input.dataset.motionKey==='start')l.motion.startFrame=Math.max(0,Math.round(Number(input.value)*fps));else if(input.dataset.motionKey==='duration')l.motion.durationFrames=Math.max(1,Math.round(Number(input.value)*fps));renderTimeline();draw();scheduleAutosave();});});wireHighlightFields(l);}
function addText(){if(!background){notify('Upload an image first.');return;}remember();const l={id:uid(),type:'text',name:'New text',text:'Your text here',x:Math.round(canvas.width*.12),y:Math.round(canvas.height*.12),w:Math.round(canvas.width*.74),size:Math.max(24,Math.round(canvas.width*.065)),font:'Arial',color:'#171816',bold:true,opacity:1,align:'left',lineHeight:1.06,motion:{preset:'none',startFrame:0,durationFrames:24}};layers.push(l);selectedId=l.id;renderLayers();renderProperties();draw();if(window.innerWidth<=720)prop.classList.add('open');}
function addCover(){if(!background){notify('Upload an image first.');return;}remember();const l={id:uid(),type:'cover',name:'Cover area',x:Math.round(canvas.width*.28),y:Math.round(canvas.height*.43),w:Math.round(canvas.width*.44),h:Math.round(canvas.height*.11),color:'#ffffff',opacity:1,motion:{preset:'none',startFrame:0,durationFrames:24}};layers.push(l);selectedId=l.id;renderLayers();renderProperties();draw();if(window.innerWidth<=720)prop.classList.add('open');}
function canvasPoint(e){const r=canvas.getBoundingClientRect();return{x:(e.clientX-r.left)*canvas.width/r.width,y:(e.clientY-r.top)*canvas.height/r.height};}
canvas.addEventListener('pointerdown',e=>{if(!background)return;const p=canvasPoint(e);for(let i=layers.length-1;i>=0;i--){const l=layers[i];if(l.hidden)continue;const b=getBounds(l);if(p.x>=b.x&&p.x<=b.x+b.w&&p.y>=b.y&&p.y<=b.y+b.h){selectedId=l.id;dragging={id:l.id,px:p.x,py:p.y,start:snapshot()};canvas.setPointerCapture(e.pointerId);renderLayers();renderProperties();draw();return;}}selectedId=null;renderLayers();renderProperties();draw();});
canvas.addEventListener('pointermove',e=>{if(!dragging)return;const p=canvasPoint(e),l=layers.find(x=>x.id===dragging.id);if(!l)return;l.x=Math.round(l.x+p.x-dragging.px);l.y=Math.round(l.y+p.y-dragging.py);dragging.px=p.x;dragging.py=p.y;draw();});
canvas.addEventListener('pointerup',()=>{if(dragging){history.push(dragging.start);future=[];syncHistoryButtons();dragging=null;renderProperties();renderLayers();scheduleAutosave();}});
fileInput.addEventListener('change',e=>{const file=e.target.files?.[0];if(!file)return;if(!file.type.startsWith('image/')){notify('Please choose an image file.');return;}if(currentObjectUrl)URL.revokeObjectURL(currentObjectUrl);currentObjectUrl=URL.createObjectURL(file);loadImage(currentObjectUrl,file.name.replace(/\.[^.]+$/,'')||'Untitled design');e.target.value='';});
document.querySelectorAll('.sample-card').forEach(card=>card.addEventListener('click',()=>loadImage(card.dataset.src,card.dataset.src.includes('3.jpg')?'Risk poster':'Time poster')));
document.getElementById('textBtn').onclick=addText;document.getElementById('addLayerBtn').onclick=addText;document.getElementById('coverBtn').onclick=addCover;document.getElementById('undoBtn').onclick=undo;document.getElementById('redoBtn').onclick=redo;
document.getElementById('renameBtn').onclick=()=>{const name=prompt('Name your design',designTitle);if(name&&name.trim()){remember();designTitle=name.trim().slice(0,40);updateTitle();}};
document.getElementById('zoomIn').onclick=()=>{zoom=Math.min(2.5,Math.round((zoom+.15)*100)/100);setZoomLabel();};document.getElementById('zoomOut').onclick=()=>{zoom=Math.max(.4,Math.round((zoom-.15)*100)/100);setZoomLabel();};window.addEventListener('resize',fitCanvas);
document.getElementById('imageExportBtn').onclick=()=>exportStillPng();
function loadTesseract(){if(window.Tesseract)return Promise.resolve(window.Tesseract);if(workerScript)return workerScript;workerScript=new Promise((resolve,reject)=>{const s=document.createElement('script');s.src='https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';s.onload=()=>resolve(window.Tesseract);s.onerror=()=>reject(new Error('OCR library could not be loaded'));document.head.appendChild(s);});return workerScript;}
function averageColor(x,y,w,h){const imageCtx=background.getContext('2d');let lum=0,n=0;for(let gy=0;gy<6;gy++)for(let gx=0;gx<6;gx++){const sx=Math.max(0,Math.min(background.width-1,Math.round(x+(gx+.5)*w/6))),sy=Math.max(0,Math.min(background.height-1,Math.round(y+(gy+.5)*h/6)));const d=imageCtx.getImageData(sx,sy,1,1).data;lum+=.2126*d[0]+.7152*d[1]+.0722*d[2];n++;}return lum/Math.max(1,n)>142?'#111111':'#ffffff';}
const progress=document.getElementById('progressModal');
document.getElementById('cancelOcr').onclick=()=>{ocrCancelled=true;progress.hidden=true;};
document.getElementById('detectBtn').onclick=async()=>{if(!background){notify('Upload an image first.');return;}const btn=document.getElementById('detectBtn');btn.disabled=true;ocrCancelled=false;progress.hidden=false;document.getElementById('progressBar').style.width='8%';document.getElementById('progressMessage').textContent='Reading your graphic…';try{const T=await loadTesseract();if(ocrCancelled)return;const worker=await T.createWorker('eng',1,{logger:m=>{if(m.status==='recognizing text'){document.getElementById('progressBar').style.width=Math.round(15+m.progress*80)+'%';document.getElementById('progressMessage').textContent='Scanning lettering · '+Math.round(m.progress*100)+'%';}}});try{const result=await worker.recognize(background);if(ocrCancelled)return;const found=(result.data.lines||[]).filter(line=>line.text&&line.text.trim().length>0&&line.confidence>20).map(line=>{const b=line.bbox;const x=Math.max(0,b.x0),y=Math.max(0,b.y0),w=Math.max(20,b.x1-b.x0),h=Math.max(12,b.y1-b.y0);return{id:uid(),type:'text',name:line.text.trim().slice(0,23),text:line.text.trim(),x,y,w:w+8,size:Math.max(12,Math.round(h*.92)),font:'Arial',color:averageColor(x,y,w,h),bold:true,opacity:1,align:'left',lineHeight:1.05};});if(found.length){remember();layers.push(...found);selectedId=found[0].id;renderLayers();renderProperties();draw();notify(found.length+' text lines found. Edit each layer.');}else notify('No clear text found. Try a sharper image.');}finally{await worker.terminate();}}catch(err){console.error(err);notify('Text scan failed. Check your connection and try again.');}finally{progress.hidden=true;btn.disabled=false;}};
document.addEventListener('keydown',e=>{if(e.target.matches('input,textarea,select'))return;if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();e.shiftKey?redo():undo();return;}if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();redo();return;}if(e.key.toLowerCase()==='t'){addText();}if(e.key.toLowerCase()==='r'){addCover();}if(e.key==='Escape')prop.classList.remove('open');if((e.key==='Delete'||e.key==='Backspace')&&selectedId){const l=layers.find(x=>x.id===selectedId);if(l){remember();layers=layers.filter(x=>x.id!==selectedId);selectedId=null;renderLayers();renderProperties();draw();}}});
syncHistoryButtons();queueMicrotask(()=>loadImage('uploads/motivation-template-3.jpg','Risk poster'));
window.websim?.screenshotReady?.();

const rebuildDialog=document.getElementById('rebuildDialog');
const promptBox=document.getElementById('llmPrompt');
const jsonBox=document.getElementById('jsonInput');
const importStatus=document.getElementById('importStatus');
function makeLayerPrompt(){
  const w=canvas.width,h=canvas.height;
  const example={width:w,height:h,background:'#f7f4ec',elements:[
    {type:'text',name:'Headline',text:'EDITABLE TEXT',x:42,y:50,w:420,h:80,fontFamily:'Arial',fontSize:58,fontWeight:'bold',color:'#171717',align:'left',opacity:1,highlights:[{text:'TEXT',color:'#d5f36a'}],motion:{preset:'fade-up',startFrame:0,durationFrames:24}},
    {type:'rect',name:'Accent bar',x:42,y:145,w:170,h:8,fill:'#e7a51b',opacity:1},
    {type:'ellipse',name:'Decorative shape',x:410,y:45,w:90,h:90,fill:'#e7a51b',opacity:1},
    {type:'line',name:'Rule',x:42,y:250,w:420,h:0,stroke:'#777777',strokeWidth:2,opacity:1}
  ]};
  return [
    'Recreate the attached graphic as a clean, editable, layered design. Treat the attached image as visual reference only; do not return it as a flattened image or embed it as a data URL.',
    'Canvas size: '+w+' × '+h+' pixels. Keep the original aspect ratio and use these exact dimensions.',
    'Rebuild the layout using separate text and simple shape layers. Preserve the wording, line breaks, hierarchy, approximate positions, colors, spacing, and alignment. Recreate the background as a solid color and use simple editable shapes for accents. Do not add descriptions or invent copy. If a decorative detail is too complex, simplify it to a few editable shapes.',
    'Return ONLY valid JSON (no markdown fences, commentary, HTML, or escaped outer JSON). Use this schema and layer types only: text, rect, ellipse, line. Elements are ordered back-to-front.',
    JSON.stringify(example,null,2),
    'Schema rules: x and y are top-left pixel coordinates; w and h are pixel dimensions. For line, x/y is its start point and w/h is the offset to its end point. Text must include text, fontSize, color, and preferably fontFamily, fontWeight, align, opacity, and line breaks as actual text characters. For shapes use fill; for line use stroke and strokeWidth. Use hex colors (#RRGGBB), numeric dimensions, and opacity from 0 to 1. Put each distinct line or text style in its own layer. Include every text line as editable text. Make all layers fit inside the canvas.',
    'Optional word highlighting: a text layer may include a highlights array. Each entry is {"text":"word or phrase","color":"#RRGGBB"}. Every match of that word or phrase inside the text is drawn in the highlight color, other words keep the layer color; matching ignores case. Use it for one or a few key words only, not for whole lines. Example: "highlights":[{"text":"risk","color":"#d5f36a"}].',
    'Optional motion: a layer may include a motion object with preset, startFrame, and durationFrames. Supported presets: none, fade, fade-up, slide-left, slide-right, zoom-in, pop, wipe, typewriter, float, blink. Use frame counts at 30 FPS. Blink repeats forever: the layer is shown for the first half of durationFrames and hidden for the second half, so durationFrames sets the blink speed (24 frames is about 0.8 seconds per on-off cycle). Only suggest purposeful animation for elements that benefit from it; omit motion or use preset none for elements that should remain still. Example: "motion":{"preset":"fade-up","startFrame":0,"durationFrames":24}.',
    'The JSON root must have width, height, background, and elements. Use this exact canvas size: '+w+' by '+h+'.'
  ].join(String.fromCharCode(10));
}
function openRebuild(){if(!background){notify('Upload a graphic first.');return;}promptBox.value=makeLayerPrompt();rebuildDialog.hidden=false;importStatus.textContent='Only text, rectangles, ellipses and lines are supported.';}
function decodeEntities(s){const named={quot:'"',amp:'&',lt:'<',gt:'>',apos:"'",nbsp:' '};s=s.replace(/&(?:quot|amp|lt|gt|apos|nbsp);/gi,m=>named[m.slice(1,-1).toLowerCase()]??m);return s.replace(/&#(?:x([0-9a-f]+)|(\d+));/gi,(m,h,d)=>{const n=h?parseInt(h,16):parseInt(d,10);try{return String.fromCodePoint(n);}catch{return m;}});}
function stripOutsideComments(s){let out='',inside=false,escaped=false;for(let i=0;i<s.length;i++){const c=s[i],n=s[i+1];if(inside){out+=c;if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inside=false;continue;}if(c==='"'){inside=true;out+=c;continue;}if(c==='/'&&n==='/'){while(i<s.length&&s[i]!==String.fromCharCode(10))i++;out+=' ';continue;}if(c==='/'&&n==='*'){i+=2;while(i<s.length&&!(s[i]==='*'&&s[i+1]==='/'))i++;i++;out+=' ';continue;}out+=c;}return out;}
function repairLooseJson(s){s=s.replace(/\uFEFF/g,'');let out='',inside=false,escaped=false;for(let i=0;i<s.length;i++){const c=s[i];if(inside){if(escaped){out+=c;escaped=false;continue;}if(c==='\\'){out+=c;escaped=true;continue;}if(c==='"'){out+=c;inside=false;continue;}if(c==='\n'){out+='\\n';continue;}if(c==='\r'){if(s[i+1]==='\n')i++;out+='\\n';continue;}if(c==='\t'){out+='\\t';continue;}out+=c;}else{if(c==='\\')continue;out+=c;if(c==='"')inside=true;}}return stripOutsideComments(out);}
function removeTrailingCommas(s){let out='',inside=false,escaped=false;for(let i=0;i<s.length;i++){const c=s[i];if(inside){out+=c;if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inside=false;continue;}if(c==='"'){inside=true;out+=c;continue;}if(c===','){let j=i+1;while(j<s.length&&/\s/.test(s[j]))j++;if(s[j]==='}'||s[j]===']')continue;}out+=c;}return out;}
function firstJsonValue(s){for(let start=0;start<s.length;start++){if(s[start]!=='{'&&s[start]!=='[')continue;const stack=[];let inside=false,escaped=false;for(let i=start;i<s.length;i++){const c=s[i];if(inside){if(escaped)escaped=false;else if(c==='\\')escaped=true;else if(c==='"')inside=false;continue;}if(c==='"'){inside=true;continue;}if(c==='{'||c==='[')stack.push(c);else if(c==='}'||c===']'){const open=stack.pop();if((open==='{'&&c!=='}')||(open==='['&&c!==']'))break;if(!stack.length)return s.slice(start,i+1);}}}throw new Error('Could not find a complete JSON object.');}
function parsePastedJson(raw){let s=String(raw||'').replace(/^\uFEFF/,'').trim();s=decodeEntities(decodeEntities(s)).replace(/[\u200B-\u200D\uFEFF]/g,'');s=s.replace(/<\/?(?:pre|code)[^>]*>/gi,'').replace(/^?\s*```(?:json|javascript|js)?\s*/i,'').replace(/```\s*$/,'').trim();let candidate='';try{candidate=firstJsonValue(s);}catch{}if(candidate){const repaired=removeTrailingCommas(repairLooseJson(candidate));try{const parsed=JSON.parse(repaired);return typeof parsed==='string'?JSON.parse(parsed):parsed;}catch(err){try{const direct=JSON.parse(s);return typeof direct==='string'?JSON.parse(direct):direct;}catch{throw new Error('Could not repair JSON. '+err.message);}}}try{const direct=JSON.parse(s);return typeof direct==='string'?JSON.parse(direct):direct;}catch(err){throw new Error('Could not find a repairable JSON object: '+err.message);}}
function toHex(value,fallback){if(/^#[0-9a-f]{6}$/i.test(String(value)))return String(value);if(/^#[0-9a-f]{3}$/i.test(String(value)))return '#'+String(value).slice(1).split('').map(x=>x+x).join('');const c=document.createElement('canvas').getContext('2d');c.fillStyle='#000000';try{c.fillStyle=String(value||fallback);const normalized=c.fillStyle;const m=normalized.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);if(m)return '#'+m.slice(1).map(x=>Number(x).toString(16).padStart(2,'0')).join('');if(/^#[0-9a-f]{6}$/i.test(normalized))return normalized;}catch{}return fallback;}
const supportedMotionPresets=new Set(['none','fade','fade-up','slide-left','slide-right','zoom-in','pop','wipe','typewriter','float','blink']);
function normalizeHighlights(raw){
  const list=Array.isArray(raw)?raw:(raw&&typeof raw==='object'?[raw]:[]);
  return list.slice(0,12).map(item=>typeof item==='string'?{text:item,color:'#d5f36a'}:{text:String(item?.text??item?.word??item?.phrase??''),color:toHex(item?.color??item?.fill,'#d5f36a')}).filter(h=>h.text.trim()).map(h=>({text:h.text.trim().slice(0,80),color:h.color}));
}
function normalizeMotion(raw){
  if(!raw||typeof raw!=='object')return{preset:'none',startFrame:0,durationFrames:24};
  const preset=supportedMotionPresets.has(String(raw.preset||'none'))?String(raw.preset||'none'):'none';
  const startFrame=raw.startFrame!==undefined?Number(raw.startFrame):Math.round(Number(raw.startSeconds??raw.start??0)*fps);
  const durationFrames=raw.durationFrames!==undefined?Number(raw.durationFrames):Math.round(Number(raw.durationSeconds??raw.duration??.8)*fps);
  return{preset,startFrame:Math.max(0,Number.isFinite(startFrame)?Math.round(startFrame):0),durationFrames:Math.max(1,Number.isFinite(durationFrames)?Math.round(durationFrames):24)};
}
function importLayerJson(){try{const parsed=parsePastedJson(jsonBox.value);const root=Array.isArray(parsed)?{elements:parsed}:(parsed.design||parsed);const meta=root.canvas||root;const srcW=Number(root.width||meta.width||canvas.width),srcH=Number(root.height||meta.height||canvas.height);if(!Number.isFinite(srcW)||!Number.isFinite(srcH)||srcW<16||srcH<16)throw new Error('Canvas width and height must be at least 16 pixels.');const rawElements=root.elements||root.layers||root.objects||meta.elements;if(!Array.isArray(rawElements))throw new Error('Expected an elements or layers array.');const factor=Math.min(1,1800/Math.max(srcW,srcH)),W=Math.round(srcW*factor),H=Math.round(srcH*factor);const imported=[];let skipped=0;for(const item of rawElements){if(!item||typeof item!=='object') {skipped++;continue;}const originalType=String(item.type||'text').toLowerCase();const type=originalType==='rectangle'||originalType==='rect'?'rect':originalType==='cover'?'cover':originalType==='circle'||originalType==='ellipse'?'ellipse':originalType==='line'?'line':originalType==='text'?'text':null;if(!type){skipped++;continue;}const sc=n=>Math.round((Number(n)||0)*factor);const x=sc(item.x),y=sc(item.y),w=sc(item.w??item.width??(type==='line'?0:100)),h=sc(item.h??item.height??(type==='line'?0:40));const opacity=Math.max(0,Math.min(1,Number(item.opacity??1)));if(type==='text'){const text=String(item.text??item.content??'');if(!text.trim()){skipped++;continue;}const weight=item.fontWeight??item.weight??item.bold;imported.push({id:uid(),type,name:String(item.name||text.split(String.fromCharCode(10))[0]).slice(0,32),text,x,y,w:Math.max(10,w),h:Math.max(10,h),size:Math.max(8,sc(item.fontSize??item.size??32)),font:String(item.fontFamily||item.font||'Arial').replace(/[^a-zA-Z0-9 ,_-]/g,''),color:toHex(item.color||item.fill,'#171717'),bold:weight===true||String(weight).toLowerCase()==='bold'||Number(weight)>=600,align:['center','right'].includes(item.align)?item.align:'left',opacity,lineHeight:Number(item.lineHeight)||1.05,highlights:normalizeHighlights(item.highlights??item.highlight??item.emphasis),motion:normalizeMotion(item.motion||item.animation)});}else{imported.push({id:uid(),type,name:String(item.name||(type==='rect'?'Rectangle':type==='cover'?'Cover area':type==='ellipse'?'Ellipse':'Line')).slice(0,32),x,y,w,h,color:toHex(item.fill||item.stroke||item.color,'#222222'),opacity,thickness:Math.max(1,sc(item.strokeWidth||item.thickness||3)),motion:normalizeMotion(item.motion||item.animation)});}}if(!imported.length)throw new Error('No supported text or shape layers were found.');variantBase=null;variantItems=[];renderVariantNav();background=document.createElement('canvas');background.width=W;background.height=H;const fill=typeof root.background==='string'?root.background:(root.background?.color||root.backgroundColor||'#f7f4ec');const bgctx=background.getContext('2d');bgctx.fillStyle=toHex(fill,'#f7f4ec');bgctx.fillRect(0,0,W,H);canvas.width=W;canvas.height=H;layers=imported;selectedId=imported[0].id;backgroundLabel='AI background';designTitle=String(root.title||root.name||designTitle||'Recreated design').slice(0,40);updateTitle();empty.style.display='none';wrap.classList.add('visible');document.getElementById('dimensions').textContent=W+' × '+H;zoom=1;setZoomLabel();renderLayers();renderProperties();draw();history=[];future=[];syncHistoryButtons();document.querySelectorAll('.sample-card').forEach(el=>el.classList.remove('active'));rebuildDialog.hidden=true;document.querySelector('.save-state').innerHTML='<i></i> Editing locally';notify('Layered design created'+(skipped?' · '+skipped+' unsupported layer(s) skipped':'' )+'.');scheduleAutosave();}catch(err){importStatus.textContent=err.message;importStatus.classList.add('import-error');}}
document.getElementById('rebuildBtn').addEventListener('click',openRebuild);
document.getElementById('closeRebuild').addEventListener('click',()=>rebuildDialog.hidden=true);
rebuildDialog.addEventListener('click',e=>{if(e.target===rebuildDialog)rebuildDialog.hidden=true;});
document.getElementById('copyPrompt').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(promptBox.value);document.getElementById('copyPrompt').textContent='Copied';setTimeout(()=>document.getElementById('copyPrompt').textContent='Copy prompt',1600);}catch{promptBox.focus();promptBox.select();document.execCommand('copy');document.getElementById('copyPrompt').textContent='Copied';setTimeout(()=>document.getElementById('copyPrompt').textContent='Copy prompt',1600);}});
document.getElementById('importJson').addEventListener('click',importLayerJson);
jsonBox.addEventListener('input',()=>{importStatus.textContent='Only text, rectangles, ellipses and lines are supported.';importStatus.classList.remove('import-error');});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!rebuildDialog.hidden)rebuildDialog.hidden=true;});

// Compact variant patches are applied to the original layer model, never rebuilt.
let variantBase=null, variantItems=[];
const variantDialog=document.getElementById('variantsDialog');
const variantPromptBox=document.getElementById('variantPrompt');
const variantJsonBox=document.getElementById('variantJson');
const variantStatus=document.getElementById('variantStatus');
function copyLayers(source){return JSON.parse(JSON.stringify(source));}
function makeVariantPrompt(language=document.getElementById('variantLanguage').value){
  const source=variantBase?.layers||layers;
  const compact=source.map(l=>[l.id,l.name||'',l.type,l.type==='text'?l.text:'',l.color||'',Math.round(l.x),Math.round(l.y),Math.round(l.w||0),Math.round(l.h||0),l.type==='text'?Math.round(l.size||0):'',l.type==='text'?l.font:'',l.type==='text'?!!l.bold:'',l.type==='text'?l.align:'',l.type==='text'?layerHighlights(l).map(h=>h.text+':'+h.color).join('|'):'']);
  const map={canvas:[canvas.width,canvas.height],background:backgroundLabel==='AI background'?(variantBase?.backgroundColor||'#f7f4ec'):'original-artwork (keep fixed)',layers:compact};
  return ['Create alternative versions of the attached graphic using this existing editable layer map. The image is visual reference; the layer IDs and positions below are already built in the app.', 'Write all replacement text in '+language+'. If Pidgin English is selected, use natural, conversational Nigerian Pidgin (not standard English with a few slang words); if English is selected, use clear, natural standard English.', 'Return ONLY valid JSON in this exact compact format: {"variants":[{"name":"Short option name","changes":{"LAYER_ID":{"text":"replacement text","color":"#RRGGBB"}}}]}. Include 10–30 distinct options (or fewer if asked), all in one response.', 'Preserve the original message, key idea, tone, and meaning. Create varied, concise wording options for existing text layers, keeping each phrase short enough for its current box and preserving useful line breaks. Also explore readable, coordinated color palette alternatives. Include wording-focused, color-focused, and combined word-and-color options. Do not remove or alter important words, names, numbers, or facts from the source unless a faithful translation into the selected language requires it. Use only IDs in the map; add only changed properties.', 'Allowed patch fields: text (text layers only), color (#RRGGBB, any layer), opacity (0–1), bold (true/false, text only), align (left/center/right, text only), highlights (text layers only: an array like [{"text":"word","color":"#RRGGBB"}] that colors single words inside the line; use [] to clear). You may highlight key words in a different color instead of recoloring the whole line. For a solid AI background only, you may also add changes["$background"]={"color":"#RRGGBB"}. Keep original artwork backgrounds fixed. Do not change coordinates, sizes, fonts, dimensions, layer IDs, or layer count. No HTML, CSS, image data, new layers, commentary, or markdown. Keep variant names short. A variant starts from the same original design, not another variant.', 'Existing map rows are [id, name, type, currentText, color, x, y, width, height, fontSize, fontFamily, bold, align, highlights]. Highlights are written as word:color separated by |; an empty value means no highlighted words. Canvas/background metadata and layer map:', JSON.stringify(map), 'Use the map exactly; every change must target an existing ID. Keep colors contrast-friendly and text legible against the image.'].join('\n');
}
function openVariants(){if(!background){notify('Open a design first.');return;}if(!variantBase){variantBase={layers:copyLayers(layers),backgroundColor:backgroundLabel==='AI background'?(background.getContext('2d').fillStyle||'#f7f4ec'):null,backgroundLabel};}variantPromptBox.value=makeVariantPrompt();variantDialog.hidden=false;variantStatus.textContent='Up to 100 variants. Text, color, and opacity changes only.';variantStatus.classList.remove('import-error');}
function safeVariantName(value,index){return String(value||('Option '+index)).replace(/[<>]/g,'').trim().slice(0,36)||('Option '+index);}
function applyVariantPatches(raw){
  const source=variantBase?.layers||layers;
  const byId=new Map(source.map(layer=>[layer.id,layer]));
  const changes=raw?.changes;
  const entries=Array.isArray(changes)?changes.map(c=>[c?.id||c?.layer,c]):(changes&&typeof changes==='object'?Object.entries(changes):[]);
  const copy=copyLayers(source);const target=new Map(copy.map(layer=>[layer.id,layer]));let applied=0;let backgroundColor=variantBase?.backgroundColor||null;
  for(const [id,patch] of entries){if(!patch||typeof patch!=='object')continue;if(String(id)==='$background'){if(backgroundColor&&typeof patch.color==='string'&&/^#[0-9a-f]{6}$/i.test(patch.color)){backgroundColor=patch.color;applied++;}continue;}const layer=target.get(String(id));if(!layer)continue;
    if(layer.type==='text'&&typeof patch.text==='string'){layer.text=patch.text.slice(0,500);layer.name=layer.text.split('\n')[0].slice(0,32)||layer.name;applied++;}
    if(typeof patch.color==='string'&&/^#[0-9a-f]{6}$/i.test(patch.color)){layer.color=patch.color;applied++;}
    if(Number.isFinite(Number(patch.opacity))&&patch.opacity!==''&&Object.hasOwn(patch,'opacity')){layer.opacity=Math.max(0,Math.min(1,Number(patch.opacity)));applied++;}
    if(layer.type==='text'&&typeof patch.bold==='boolean'){layer.bold=patch.bold;applied++;}
    if(layer.type==='text'&&['left','center','right'].includes(patch.align)){layer.align=patch.align;applied++;}
    if(layer.type==='text'&&patch.highlights!==undefined){layer.highlights=normalizeHighlights(patch.highlights);applied++;}
  }
  return applied?{layers:copy,backgroundColor}:null;
}
function renderVariantNav(){const nav=document.getElementById('variantNav'),select=document.getElementById('variantSelect');nav.hidden=variantItems.length<2;select.innerHTML=variantItems.map((item,i)=>'<option value="'+i+'">'+esc(item.name)+'</option>').join('');select.value=String(Math.max(0,variantItems.findIndex(v=>v.active)));}
function showVariant(index,recordHistory=true){const item=variantItems[index];if(!item)return;if(recordHistory)remember();variantItems.forEach(v=>v.active=false);item.active=true;layers=copyLayers(item.layers);if(backgroundLabel==='AI background'&&item.backgroundColor){const bg=document.createElement('canvas');bg.width=canvas.width;bg.height=canvas.height;const bctx=bg.getContext('2d');bctx.fillStyle=item.backgroundColor;bctx.fillRect(0,0,bg.width,bg.height);background=bg;}selectedId=null;renderLayers();renderProperties();draw();renderVariantNav();scheduleAutosave();}
function importVariants(){try{
  const parsed=parsePastedJson(variantJsonBox.value);const options=Array.isArray(parsed)?parsed:parsed.variants;
  if(!Array.isArray(options)||!options.length)throw new Error('Expected a JSON object with a non-empty "variants" array.');
  if(options.length>100)throw new Error('Please import 100 variants or fewer at a time.');
  const base=variantBase||{layers:copyLayers(layers),backgroundColor:null,backgroundLabel};variantBase=base;
  if(!variantItems.length)variantItems=[{name:'Original',layers:copyLayers(base.layers),backgroundColor:base.backgroundColor,active:true}];
  let added=0,ignored=0;
  options.forEach((option,i)=>{if(!option||typeof option!=='object'){ignored++;return;}const patched=applyVariantPatches(option);if(!patched){ignored++;return;}variantItems.push({name:safeVariantName(option.name,variantItems.length),layers:patched.layers,backgroundColor:patched.backgroundColor,active:false});added++;});
  if(!added)throw new Error('No usable changes found. Check that each changes object uses the layer IDs from the prompt.');
  const firstNew=variantItems.length-added;showVariant(firstNew,false);
  variantDialog.hidden=true;variantJsonBox.value='';notify(added+' variants added'+(ignored?' · '+ignored+' skipped':'')+'.');scheduleAutosave();
 }catch(err){variantStatus.textContent=err.message;variantStatus.classList.add('import-error');}}
document.getElementById('variantsBtn').addEventListener('click',openVariants);
document.getElementById('closeVariants').addEventListener('click',()=>variantDialog.hidden=true);
variantDialog.addEventListener('click',e=>{if(e.target===variantDialog)variantDialog.hidden=true;});
document.getElementById('variantLanguage').addEventListener('change',()=>{variantPromptBox.value=makeVariantPrompt();});
document.getElementById('copyVariantPrompt').addEventListener('click',async()=>{try{await navigator.clipboard.writeText(variantPromptBox.value);}catch{variantPromptBox.focus();variantPromptBox.select();document.execCommand('copy');}const b=document.getElementById('copyVariantPrompt');b.textContent='Copied';setTimeout(()=>b.textContent='Copy prompt',1500);});
document.getElementById('importVariants').addEventListener('click',importVariants);
variantJsonBox.addEventListener('input',()=>{variantStatus.textContent='Up to 100 variants. Text, color, and opacity changes only.';variantStatus.classList.remove('import-error');});
document.getElementById('variantSelect').addEventListener('change',e=>showVariant(Number(e.target.value)));
document.getElementById('variantPrev').addEventListener('click',()=>{const i=variantItems.findIndex(v=>v.active);showVariant((i-1+variantItems.length)%variantItems.length);});
document.getElementById('variantNext').addEventListener('click',()=>{const i=variantItems.findIndex(v=>v.active);showVariant((i+1)%variantItems.length);});


// -----------------------------------------------------------------------------
// Video studio: deterministic canvas preview + server-side Remotion MP4 export.
// The existing JSON hand-off remains untouched; animation/audio are project data.
// -----------------------------------------------------------------------------
const timelineTracks=document.getElementById('timelineTracks');
const timelineScrubber=document.getElementById('timelineScrubber');
const durationSelect=document.getElementById('durationSelect');
const fpsSelect=document.getElementById('fpsSelect');
const musicInput=document.getElementById('musicInput');
const musicPreview=document.getElementById('musicPreview');
const renderModal=document.getElementById('renderModal');
let renderJobId=null;

function formatTime(seconds){const s=Math.max(0,Number(seconds)||0);const m=Math.floor(s/60);const rem=s-m*60;return String(m).padStart(2,'0')+':'+rem.toFixed(2).padStart(5,'0');}
function setCurrentFrame(frame, syncAudio=false){currentFrame=Math.max(0,Math.min(Math.round(durationSeconds*fps),Math.round(frame)));timelineScrubber.max=String(Math.round(durationSeconds*fps));timelineScrubber.value=String(currentFrame);document.getElementById('playheadLabel').textContent=formatTime(currentFrame/fps)+' / '+formatTime(durationSeconds);draw();if(syncAudio&&musicPreview.src){try{musicPreview.currentTime=previewAudioTime(currentFrame);}catch{}}}
function previewAudioTime(frame){const sec=Math.max(0,audioStart)+Math.max(0,frame)/fps;const dur=musicPreview.duration;return Number.isFinite(dur)&&dur>0?sec%dur:sec;}
function renderTimeline(){
  const maxFrames=Math.max(1,Math.round(durationSeconds*fps));
  timelineScrubber.max=String(maxFrames);timelineScrubber.value=String(Math.min(currentFrame,maxFrames));
  document.getElementById('durationTimecode').textContent=formatTime(durationSeconds).slice(0,5);
  document.getElementById('playheadLabel').textContent=formatTime(currentFrame/fps)+' / '+formatTime(durationSeconds);
  if(!layers.length){timelineTracks.innerHTML='<div class="timeline-empty">Import a layered design to animate its elements.</div>';return;}
  timelineTracks.innerHTML=layers.map(layer=>{
    const motion=layer.motion||{preset:'none',startFrame:0,durationFrames:24};
    const start=Math.max(0,Number(motion.startFrame)||0)/maxFrames*100;
    const width=Math.max(1,Math.min(100-start,(Number(motion.durationFrames)||24)/maxFrames*100));
    const label=layer.type==='text'?(layer.name||layer.text||'Text'): (layer.name||layer.type);
    return '<div class="timeline-track-row" data-timeline-id="'+esc(layer.id)+'"><span class="track-label">'+esc(label.slice(0,22))+'</span><div class="track-lane"><button class="track-clip '+(layer.id===selectedId?'active':'')+'" data-clip-id="'+esc(layer.id)+'" style="left:'+start+'%;width:'+width+'%" title="'+esc(motion.preset||'none')+' · '+esc(label)+'"><span>'+esc((motion.preset||'none').replace('-',' '))+'</span></button></div></div>';
  }).join('');
  timelineTracks.querySelectorAll('[data-clip-id]').forEach(button=>button.addEventListener('click',()=>{selectedId=button.dataset.clipId;renderLayers();renderProperties();renderTimeline();draw();}));
}
function exportStillPng(){if(!background){notify('Open a design first.');return;}draw(false,currentFrame);canvas.toBlob(blob=>{draw(true,currentFrame);if(!blob){notify('Could not export this design.');return;}const a=document.createElement('a');const url=URL.createObjectURL(blob);a.href=url;a.download=(designTitle||'remix-design').toLowerCase().replace(/[^a-z0-9]+/g,'-')+'.png';a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);notify('PNG exported.');},'image/png');}
function stopPreview(){isPlaying=false;if(playbackRaf)cancelAnimationFrame(playbackRaf);playbackRaf=null;lastPlaybackStamp=0;document.getElementById('playBtn').innerHTML='▶ <span>Preview</span>';musicPreview.pause();}
function playPreview(){if(!background){notify('Open a design first.');return;}if(isPlaying){stopPreview();return;}if(currentFrame>=durationSeconds*fps)setCurrentFrame(0,true);isPlaying=true;lastPlaybackStamp=0;document.getElementById('playBtn').innerHTML='Ⅱ <span>Pause</span>';if(musicPreview.src){musicPreview.currentTime=previewAudioTime(currentFrame);musicPreview.volume=audioVolume;musicPreview.play().catch(()=>{});}const tick=stamp=>{if(!isPlaying)return;if(!lastPlaybackStamp)lastPlaybackStamp=stamp;const elapsed=(stamp-lastPlaybackStamp)/1000;lastPlaybackStamp=stamp;const next=currentFrame+elapsed*fps;if(next>=durationSeconds*fps){setCurrentFrame(durationSeconds*fps);stopPreview();return;}setCurrentFrame(next);playbackRaf=requestAnimationFrame(tick);};playbackRaf=requestAnimationFrame(tick);}
document.getElementById('playBtn').addEventListener('click',playPreview);
document.getElementById('stopBtn').addEventListener('click',()=>{stopPreview();setCurrentFrame(0,true);});
timelineScrubber.addEventListener('input',()=>{stopPreview();setCurrentFrame(Number(timelineScrubber.value),true);});
durationSelect.addEventListener('change',()=>{stopPreview();durationSeconds=Number(durationSelect.value)||6;setCurrentFrame(Math.min(currentFrame,durationSeconds*fps));renderTimeline();renderProperties();scheduleAutosave();});
fpsSelect.addEventListener('change',()=>{const oldFps=fps;fps=Number(fpsSelect.value)||30;layers.forEach(layer=>{if(layer.motion){layer.motion.startFrame=Math.round((layer.motion.startFrame/oldFps)*fps);layer.motion.durationFrames=Math.max(1,Math.round((layer.motion.durationFrames/oldFps)*fps));}});setCurrentFrame(Math.round((currentFrame/oldFps)*fps));renderTimeline();renderProperties();scheduleAutosave();});
document.getElementById('outputFormat').addEventListener('change',event=>{outputFormat=event.target.value;updateFrameGuide();notify('Video frame set to '+event.target.options[event.target.selectedIndex].text+'.');scheduleAutosave();});
document.getElementById('backgroundFit').addEventListener('change',event=>{backgroundFit=event.target.value;updateFrameGuide();notify('Background fill set to '+event.target.options[event.target.selectedIndex].text+'.');scheduleAutosave();});

musicInput.addEventListener('change',event=>{const file=event.target.files?.[0];if(!file)return;if(!file.type.startsWith('audio/')){notify('Choose an audio file.');return;}if(musicUrl)URL.revokeObjectURL(musicUrl);musicFile=file;musicUrl=URL.createObjectURL(file);musicPreview.src=musicUrl;musicPreview.loop=true;musicPreview.load();audioStart=0;document.getElementById('musicStart').value='0';document.getElementById('audioTrackName').textContent=file.name;document.getElementById('audioTrackMeta').textContent='Audio track · '+(file.size/1024/1024).toFixed(1)+' MB';document.getElementById('removeMusicBtn').disabled=false;renderTimeline();scheduleAutosave();event.target.value='';});
document.getElementById('musicVolume').addEventListener('input',event=>{audioVolume=Number(event.target.value);musicPreview.volume=audioVolume;scheduleAutosave();});
document.getElementById('musicStart').addEventListener('change',event=>{audioStart=Math.max(0,Math.min(3600,Number(event.target.value)||0));event.target.value=String(audioStart);if(musicPreview.src){try{musicPreview.currentTime=previewAudioTime(currentFrame);}catch{}}notify(audioStart?'Song starts at '+audioStart+'s.':'Song starts at the beginning.');scheduleAutosave();});
document.getElementById('removeMusicBtn').addEventListener('click',()=>{stopPreview();if(musicUrl)URL.revokeObjectURL(musicUrl);musicUrl=null;musicFile=null;musicPreview.removeAttribute('src');musicPreview.load();audioStart=0;document.getElementById('musicStart').value='0';document.getElementById('audioTrackName').textContent='No music added';document.getElementById('audioTrackMeta').textContent='Add a music or sound track';document.getElementById('removeMusicBtn').disabled=true;renderTimeline();scheduleAutosave();});

function getOutputDimensions(){if(outputFormat==='square')return{width:1080,height:1080};if(outputFormat==='landscape')return{width:1920,height:1080};if(outputFormat==='source')return{width:canvas.width,height:canvas.height};return{width:1080,height:1920};}
function projectPayload(){const output=getOutputDimensions();return {format:'remix-studio-project',version:2,title:designTitle,width:canvas.width,height:canvas.height,exportWidth:output.width,exportHeight:output.height,outputFormat,backgroundFit,durationSeconds,fps,layers:copyLayers(layers),backgroundLabel,audio:{volume:audioVolume,startSeconds:audioStart,hasAudio:!!musicFile,audioName:musicFile?.name||null},createdAt:new Date().toISOString()};}
function downloadBlob(blob,name){const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function saveProject(){if(!background){notify('Open a design first.');return;}const data=projectPayload();data.backgroundDataUrl=background.toDataURL('image/png');if(musicFile){const reader=new FileReader();reader.onload=()=>{data.audioDataUrl=reader.result;downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),(designTitle||'remix-project').replace(/[^a-z0-9-_]+/gi,'-')+'.remix');notify('Editable project saved.');};reader.onerror=()=>notify('Could not package the music file.');reader.readAsDataURL(musicFile);}else{downloadBlob(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),(designTitle||'remix-project').replace(/[^a-z0-9-_]+/gi,'-')+'.remix');notify('Editable project saved.');}}
function loadProjectObject(data){if(!data||data.format!=='remix-studio-project'||!data.backgroundDataUrl||!Array.isArray(data.layers))throw new Error('This is not a supported Remix Studio project.');const img=new Image();img.onload=()=>{stopPreview();background=document.createElement('canvas');background.width=img.naturalWidth;background.height=img.naturalHeight;background.getContext('2d').drawImage(img,0,0);canvas.width=background.width;canvas.height=background.height;layers=copyLayers(data.layers).map(layer=>({...layer,highlights:layer.type==='text'?normalizeHighlights(layer.highlights):layer.highlights,motion:normalizeMotion(layer.motion||layer.animation)}));selectedId=null;designTitle=String(data.title||'Imported project').slice(0,40);durationSeconds=Math.max(1,Math.min(60,Number(data.durationSeconds)||6));fps=[24,30,60].includes(Number(data.fps))?Number(data.fps):30;outputFormat=['portrait','square','landscape','source'].includes(data.outputFormat)?data.outputFormat:'portrait';document.getElementById('outputFormat').value=outputFormat;backgroundFit=['stretch','blur','crop'].includes(data.backgroundFit)?data.backgroundFit:'blur';document.getElementById('backgroundFit').value=backgroundFit;durationSelect.value=String(durationSeconds);fpsSelect.value=String(fps);audioVolume=Number(data.audio?.volume??.45);document.getElementById('musicVolume').value=String(audioVolume);audioStart=Math.max(0,Math.min(3600,Number(data.audio?.startSeconds)||0));document.getElementById('musicStart').value=String(audioStart);empty.style.display='none';wrap.classList.add('visible');document.getElementById('dimensions').textContent=canvas.width+' × '+canvas.height;updateTitle();fitCanvas();setCurrentFrame(0);renderLayers();renderProperties();renderTimeline();history=[];future=[];syncHistoryButtons();if(data.audioDataUrl){fetch(data.audioDataUrl).then(r=>r.blob()).then(blob=>{musicFile=new File([blob],data.audio?.audioName||'music-track',{type:blob.type||'audio/mpeg'});if(musicUrl)URL.revokeObjectURL(musicUrl);musicUrl=URL.createObjectURL(musicFile);musicPreview.src=musicUrl;musicPreview.loop=true;document.getElementById('audioTrackName').textContent=musicFile.name;document.getElementById('audioTrackMeta').textContent='Audio track · restored from project';document.getElementById('removeMusicBtn').disabled=false;});}else{document.getElementById('removeMusicBtn').click();}notify('Project opened.');};img.onerror=()=>notify('Could not restore the project background.');img.src=data.backgroundDataUrl;}
document.getElementById('saveProjectBtn').addEventListener('click',saveProject);
document.getElementById('openProjectBtn').addEventListener('click',()=>document.getElementById('projectFileInput').click());
document.getElementById('projectFileInput').addEventListener('change',async event=>{const file=event.target.files?.[0];if(!file)return;try{loadProjectObject(JSON.parse(await file.text()));}catch(error){notify(error.message||'Could not open project.');}event.target.value='';});

function showRenderStatus(title,message,progress,stage){document.getElementById('renderTitle').textContent=title;document.getElementById('renderMessage').textContent=message;document.getElementById('renderProgressBar').style.width=Math.round(progress*100)+'%';document.getElementById('renderPercent').textContent=Math.round(progress*100)+'%';document.getElementById('renderStage').textContent=stage||'';}
async function renderVideo(){
  if(!background){notify('Open a design first.');return;}
  if(document.getElementById('exportBtn').disabled)return;
  document.getElementById('exportBtn').disabled=true;
  stopPreview();
  renderModal.hidden=false;document.getElementById('closeRenderModal').hidden=true;showRenderStatus('Preparing your video','Packaging your design layers and audio…',.03,'Preparing assets');
  try{
    const form=new FormData();
    const project=projectPayload();
    form.append('project',JSON.stringify(project));
    const bgBlob=await new Promise(resolve=>background.toBlob(resolve,'image/png'));
    if(!bgBlob)throw new Error('Could not prepare the background image.');
    form.append('background',bgBlob,'background.png');
    if(musicFile)form.append('audio',musicFile,musicFile.name);
    const response=await fetch('/api/render',{method:'POST',body:form});
    if(!response.ok){const err=await response.json().catch(()=>({}));throw new Error(err.error||'Render server is unavailable. Start the Node server with npm run dev.');}
    const result=await response.json();renderJobId=result.id;
    showRenderStatus('Rendering your video','Remotion is rendering each frame and mixing your audio.',.08,'Rendering frames');
    await pollRenderJob(renderJobId);
  }catch(error){showRenderStatus('Export could not start',error.message||'Something went wrong.',0,'Export failed');document.getElementById('closeRenderModal').hidden=false;document.getElementById('exportBtn').disabled=false;}
}
async function pollRenderJob(id){
  const poll=async()=>{
    try{
      const response=await fetch('/api/render/'+encodeURIComponent(id));
      if(!response.ok)throw new Error('Could not read render status.');
      const job=await response.json();
      if(job.status==='failed'){document.getElementById('exportBtn').disabled=false;throw new Error(job.error||'The render failed.');}
      if(job.status==='completed'){
        showRenderStatus('Your video is ready','Your MP4 has been rendered with H.264 video and AAC audio.',1,'Completed');
        const a=document.createElement('a');a.href='/api/render/'+encodeURIComponent(id)+'/download';a.download=(designTitle||'remix-video').replace(/[^a-z0-9-_]+/gi,'-')+'.mp4';document.body.appendChild(a);a.click();a.remove();document.getElementById('closeRenderModal').hidden=false;document.getElementById('exportBtn').disabled=false;notify('MP4 export complete.');return;
      }
      showRenderStatus('Rendering your video','Remotion is rendering your design. You can keep this tab open.',Math.max(.08,job.progress||.08),job.stage||'Rendering frames');
      renderPollTimer=setTimeout(poll,900);
    }catch(error){showRenderStatus('Export failed',error.message||'Render status could not be read.',0,'Failed');document.getElementById('closeRenderModal').hidden=false;document.getElementById('exportBtn').disabled=false;}
  };
  await poll();
}
document.getElementById('exportBtn').addEventListener('click',renderVideo);
document.getElementById('closeRenderModal').addEventListener('click',()=>{renderModal.hidden=true;if(renderPollTimer)clearTimeout(renderPollTimer);});

// Persist a recovery copy locally after meaningful edits; no account or AI API is involved.
const LOCAL_KEY='remix-studio-autosave-v2';
function autosaveLocal(){if(!background)return;try{const data=projectPayload();data.backgroundDataUrl=background.toDataURL('image/png');localStorage.setItem(LOCAL_KEY,JSON.stringify(data));document.querySelector('.save-state').innerHTML='<i></i> Saved locally';}catch{document.querySelector('.save-state').innerHTML='<i></i> Editing locally';}}
let autosaveHandle=null;
function scheduleAutosave(){clearTimeout(autosaveHandle);autosaveHandle=setTimeout(autosaveLocal,450);}
const originalRemember=remember;
remember=function(){originalRemember();scheduleAutosave();};
window.addEventListener('beforeunload',()=>{stopPreview();if(musicUrl)URL.revokeObjectURL(musicUrl);});

// Restore the local working copy only when the current session has no open design.
try{const recovered=localStorage.getItem(LOCAL_KEY);if(recovered&&!background){const parsed=JSON.parse(recovered);if(parsed?.format==='remix-studio-project'&&parsed.backgroundDataUrl){const recoverPrompt=document.createElement('div');recoverPrompt.className='recovery-banner';recoverPrompt.innerHTML='<span>We found a saved local project.</span><button class="button button-outline" id="restoreLocalProject">Restore</button><button class="mini-button" id="dismissRecovery">×</button>';document.body.appendChild(recoverPrompt);document.getElementById('restoreLocalProject').onclick=()=>{loadProjectObject(parsed);recoverPrompt.remove();};document.getElementById('dismissRecovery').onclick=()=>recoverPrompt.remove();}}}catch{}
renderTimeline();
