'use strict'
const $=id=>document.getElementById(id), M=Music
let t=dictionary('en')
function translate(locale){
  t=dictionary(locale)
  document.documentElement.lang=locale
  document.title=t.title
  document.querySelectorAll('[data-i]').forEach(el=>el.textContent=t[el.dataset.i])
  document.querySelectorAll('[data-label]').forEach(el=>el.setAttribute('aria-label',t[el.dataset.label]))
  $('play').textContent=source||starting?'■ '+t.stop:'▶ '+t.listen
  $('labels').firstChild.textContent=t.bar
  for(const id of ['from','to'])$(id).setAttribute('aria-label',t.copy+' '+(id==='from'?'①':'②'))
  say(t.connected)
  if(!gesture)draw()
}
const names=['C5','A4','G4','E4','D4','C4','A3','G3','HH','SD','BD']
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v))
const pad=i=>String(i).padStart(2,'0')
const position=i=>pad(1+Math.floor(i/16))+' . '+pad(i%16+1)
const say=msg=>$('status').textContent=msg
const scope={a:0,b:128,track:'all'}
let editor=M.editor(M.demo()), page=0, selected=null, mode='', candidate=null
let audio, source, epoch=0, looping=false, dirty=false, gesture
let opening=0, starting=false
const all={a:0,b:128,track:'all'}
// Reject competing UI actions without rebuilding the grid under the pointer.
const whenIdle=(action,restoreInputs=false)=>event=>{
  lastTap=null
  if(!gesture)return action(event)
  if(restoreInputs){
    const s=editor.read()
    showInputs(s,find(s,selected))
  }
  say(t.busy)
}
function selectScope(changes){
  lastTap=null
  if(candidate)reset()
  Object.assign(scope,changes)
  editor.select(scope)
}
function pan(index){
  const scroll=document.querySelector('.scroll')
  scroll.scrollLeft=M.halfBarOffset(index,$('grid').clientWidth,scroll.clientWidth)
}
for(let i=0;i<4;i++){
  const button=document.createElement('button')
  button.onclick=whenIdle(()=>{stop();pan(i)})
  $('pan').append(button)
}
const find=(s,id)=>s.notes.find(n=>n.id===id)
function preview(){
  const s=editor.read()
  if(candidate)s.notes=s.notes.filter(n=>!candidate.remove.includes(n.id)).concat(candidate.add)
  return s
}
function stop(natural=false){
  if(!natural)opening++
  starting=false
  epoch++
  if(source){source.onended=null;source.stop();source=null;say(t.stop)}
  $('head').style.display='none'
  $('play').textContent='▶ '+t.listen
  $('clock').value=position(scope.a)
  document.querySelectorAll('.playing').forEach(b=>b.classList.remove('playing'))
}
function userStop(){
  lastTap=null
  stop()
  manualViewChanged()
  say(t.stop)
}
function manualViewChanged(){
  const s=editor.read()
  if(candidate&&(candidate.instance!==s.instance||candidate.id!==s.id||
    candidate.version!==s.version||candidate.selectionRevision!==s.selectionRevision)){
    candidate=null;mode='';draw()
  }
  editor.previewChanged()
  if(candidate)candidate.selectionRevision=editor.read().selectionRevision
}
function pickNote(id){
  if(selected===id)return
  selected=id
  editor.previewChanged()
}
function reset(){
  lastTap=null
  stop()
  if(candidate)editor.previewChanged()
  candidate=null;mode=''
}
function chooseVariant(choice){
  const next=choice?M.variant(editor.read(),scope,choice):null
  reset()
  if(next){
    editor.previewChanged()
    next.selectionRevision=editor.read().selectionRevision
  }
  candidate=next;mode=choice;draw()
}
function adoptVariant(origin='manual'){
  if(!candidate)throw Error('当前没有可采用的候选')
  const s=editor.read()
  const preserved=s.notes.filter(n=>(scope.track==='all'||M.group(n)===scope.track)&&
    n.at<scope.b&&n.at+n.len>scope.a&&(n.at<scope.a||n.at+n.len>scope.b))
  const beforeById=new Map(s.notes.map(n=>[n.id,n]))
  const changed=candidate.add.map(after=>({before:beforeById.get(after.id),after}))
    .filter(({before,after})=>before.len!==after.len||before.vol!==after.vol)
  editor.apply(candidate,scope,origin)
  return {adopted:mode,changed,preserved}
}
function updateMessage(result){
  if(result?.adopted)return t.applied.replace('{mode}',result.adopted).replace('{count}',result.changed.length).replace('{kept}',result.preserved.length)
  return t.modified
}
function perform(fn,redrawOnError=true){
  try{fn()}catch(e){say(t.invalid);if(redrawOnError)draw()}
}
function change(fn){
  perform(()=>{
    const result=fn()
    dirty=true
    reset()
    draw()
    say(updateMessage(result))
  })
}
function patch(remove,add){
  change(()=>editor.apply(M.proposal(editor.read(),remove,add),all))
}
function modify(fields){
  const n=find(editor.read(),selected)
  if(n&&!candidate)patch([n.id],[{...n,...fields}])
}
function noteColor(n){
  return n.row<8?'hsl(160 44% '+(78-n.vol*.39)+'%)':'hsl(24 88% '+(81-n.vol*.32)+'%)'
}
function showInputs(s,n){
  $('tempo').value=s.bpm
  $('len').value=n?.len||1
  $('vol').value=n?.vol||70
  $('level').value=n?.vol||'—'
}
function draw(){
  const s=preview(), n=find(s,selected)
  showInputs(s,n)
  $('version').textContent='8 × 4/4 · v'+s.version+(dirty?' · '+t.modified:'')
  $('range').textContent=scope.b-scope.a===128?t.all:position(scope.a)+' — '+position(scope.b-1)
  $('clock').value=position(scope.a)
  $('undo').disabled=!editor.canUndo()
  $('take').disabled=!candidate
  $('copy').disabled=!!candidate
  $('picked').textContent=n?names[n.row]+' · '+position(n.at):t.none
  for(const id of ['del','len','vol'])$(id).disabled=!n||!!candidate
  document.querySelectorAll('[data-track]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.track===scope.track))
  document.querySelectorAll('[data-mode]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.mode===mode))
  $('overview').replaceChildren()
  for(let i=0;i<8;i++){
    const bar=document.createElement('button')
    bar.className=i*16>=page&&i*16<page+32?'active':''
    bar.setAttribute('aria-label',t.bar+' '+(i+1))
    const blocks=s.notes.filter(x=>x.at<(i+1)*16&&x.at+x.len>i*16).map(x=>
      '<rect x="'+((x.at-i*16)*10)+'" y="'+(x.row*5)+'" width="'+(x.len*10-2)+'" height="3.8" rx="1.5" fill="'+(x.row<8?'#9ee3c4':'#ffb478')+'"/>').join('')
    bar.innerHTML=pad(i+1)+'<svg viewBox="0 0 160 55" preserveAspectRatio="none">'+blocks+'</svg>'
    bar.onclick=whenIdle(()=>{
      reset();page=Math.floor(i/2)*32;selectScope({a:i*16,b:i*16+16});pickNote(null);draw()
      pan((i%2)*2)
    })
    $('overview').append(bar)
  }
  drawGrid(s)
}
function paintRange(){
  Array.from($('ruler').children).forEach((x,i)=>x.classList.toggle('in',i+page>=scope.a&&i+page<scope.b))
  $('range').textContent=scope.b-scope.a===128?t.all:position(scope.a)+' — '+position(scope.b-1)
}
function drawGrid(s){
  Array.from($('pan').children).forEach((button,i)=>{
    button.textContent=(page/16+1+Math.floor(i/2))+' · '+(i%2?'9–16':'1–8')
  })
  $('ruler').replaceChildren()
  for(let i=0;i<32;i++){
    const tick=document.createElement('span')
    tick.textContent=i%16===0?pad((page+i)/16+1):i%4===0?i%16/4+1:''
    $('ruler').append(tick)
  }
  paintRange()
  $('notes').replaceChildren()
  for(const n of s.notes){
    if(n.at>=page+32||n.at+n.len<=page)continue
    const btn=document.createElement('button')
    btn.dataset.id=n.id
    btn.title=names[n.row]+' · '+position(n.at)+' · '+n.len+' · '+t.vol+' '+n.vol
    btn.setAttribute('aria-label',btn.title)
    btn.classList.toggle('sel',n.id===selected)
    const left=Math.max(n.at,page), right=Math.min(page+32,n.at+n.len)
    Object.assign(btn.style,{left:'calc('+((left-page)*3.125)+'% + 2px)',top:'calc('+n.row+' * var(--h) + 3px)',
      width:'calc('+((right-left)*3.125)+'% - 4px)',background:noteColor(n),
      opacity:scope.track==='all'||M.group(n)===scope.track?'1':'.32'})
    btn.onkeydown=e=>{
      if(candidate)return
      const shifts={ArrowLeft:{at:n.at-1},ArrowRight:{at:n.at+1},ArrowUp:{row:n.row-1},ArrowDown:{row:n.row+1}}
      if(!Object.hasOwn(shifts,e.key)&&!['Delete','Enter',' '].includes(e.key))return
      if(gesture){e.preventDefault();return}
      lastTap=null
      opening++
      pickNote(n.id)
      if(shifts[e.key])modify(shifts[e.key])
      else if(e.key==='Delete')patch([n.id],[])
      else if(e.key==='Enter'||e.key===' ')draw()
      else return
      e.preventDefault()
      document.querySelector('.sel')?.focus()
    }
    $('notes').append(btn)
  }
}
function cell(e){
  const box=$('notes').getBoundingClientRect()
  return {at:page+clamp(Math.floor(32*(e.clientX-box.left)/box.width),0,31),
    row:clamp(Math.floor(11*(e.clientY-box.top)/box.height),0,10)}
}
let lastTap
const tapMillis=360, tapRadius=8
const near=(tap,e)=>Math.hypot(e.clientX-tap.x,e.clientY-tap.y)<=tapRadius
globalThis.addEventListener?.('keydown',()=>{lastTap=null},true)
globalThis.addEventListener?.('pointerdown',e=>{
  if(!e.target?.closest?.('#notes button')||gesture)lastTap=null
},true)
$('grid').onpointerdown=e=>{
  if(e.button!==0||gesture)return
  const ruler=$('ruler').contains(e.target)
  if(candidate&&!ruler){say(t.preview);return}
  if(ruler){reset();draw()}
  else stop()
  $('grid').setPointerCapture(e.pointerId)
  gesture={...cell(e),pointer:e.pointerId,ruler,btn:e.target.closest('button'),x:e.clientX,y:e.clientY,
    started:performance.now(),moved:false}
  if(ruler||!gesture.btn)lastTap=null
  drag(e)
}
function drag(e){
  if(!gesture||gesture.pointer!==e.pointerId)return
  const {at,row}=cell(e),g=gesture
  if(g.ruler){
    selectScope({a:Math.min(at,g.at),b:Math.max(at,g.at)+1})
    $('clock').value=position(scope.a)
    paintRange()
  }else if(g.btn){
    if(!g.moved){
      const samples=e.getCoalescedEvents?.()||[]
      const moved=p=>{
        const c=cell(p)
        return c.at!==g.at||c.row!==g.row||!near(g,p)
      }
      if(moved(e)||samples.some(moved)){
        g.moved=true
        lastTap=null
      }
    }
    g.btn.style.transform='translate('+((at-g.at)*$('grid').clientWidth/32)+'px,'+((row-g.row)*$('notes').clientHeight/11)+'px)'
  }else if(e.pointerType==='touch'&&Math.hypot(e.clientX-g.x,e.clientY-g.y)>7)g.panned=true
}
$('grid').onpointermove=drag
function cancelGesture(){
  lastTap=null
  const g=gesture
  if(!g)return
  gesture=null
  const grid=$('grid')
  if(grid.hasPointerCapture?.(g.pointer))grid.releasePointerCapture(g.pointer)
  if(g.ruler||g.btn)draw()
}
$('grid').onpointercancel=$('grid').onlostpointercapture=e=>{
  if(gesture?.pointer===e.pointerId)cancelGesture()
}
globalThis.addEventListener?.('blur',cancelGesture)
$('grid').onpointerup=e=>{
  const g=gesture
  if(!g||g.pointer!==e.pointerId)return
  drag(e);gesture=null
  if(g.panned)return
  if(g.ruler){draw();return}
  const {at,row}=cell(e)
  if(!g.btn){
    pickNote(crypto.randomUUID())
    patch([],[{id:selected,at,row,len:1,vol:70}])
  }else{
    pickNote(g.btn.dataset.id)
    const n=find(editor.read(),selected)
    if(!n)return
    if(g.at!==at||row!==g.row){
      lastTap=null
      modify({at:n.at+at-g.at,row:n.row+row-g.row})
    }else if(g.moved||performance.now()-g.started>=tapMillis){
      lastTap=null;draw()
    }else if(lastTap?.id===selected&&lastTap.type===e.pointerType&&near(lastTap,e)&&
      lastTap.at===at&&lastTap.row===row&&performance.now()-lastTap.time<tapMillis){
      lastTap=null;patch([selected],[])
    }else{
      lastTap={id:selected,type:e.pointerType,time:performance.now(),at,row,x:e.clientX,y:e.clientY};draw()
    }
  }
}
let playhead=null
async function play(){
  lastTap=null
  stop()
  starting=true
  $('play').textContent='■ '+t.stop
  const token=epoch
  try{
    audio??=new AudioContext()
    await audio.resume()
    if(token!==epoch)return false
    if(audio.state!=='running')throw Error('请允许浏览器播放声音')
    const s=preview(), {a,b,track}=scope
    const samples=M.render(s,a,b,track)
    const buffer=audio.createBuffer(1,samples.length,M.rate)
    buffer.copyToChannel(samples,0)
    source=audio.createBufferSource()
    source.buffer=buffer;source.loop=looping
    source.connect(audio.destination)
    const start=audio.currentTime
    source.onended=()=>{if(token===epoch){stop(true);say(t.stop)}}
    source.start()
    starting=false
    $('play').textContent='■ '+t.stop
    say('▶ '+(mode||t.original)+' · '+position(a)+' — '+position(b-1))
    function tick(){
      if(token!==epoch)return
      const current=a+((audio.currentTime-start)%buffer.duration)/buffer.duration*(b-a)
      const i=Math.floor(current)
      playhead={at:i,sampledAt:Date.now()}
      $('clock').value=position(i)
      if(i<page||i>=page+32){page=Math.floor(i/32)*32;drawGrid(s)}
      const scroll=document.querySelector('.scroll'), px=(current-page)*$('grid').clientWidth/32
      if(px<scroll.scrollLeft||px>scroll.scrollLeft+scroll.clientWidth)scroll.scrollLeft=px
      Array.from($('overview').children).forEach((x,j)=>{
        x.classList.toggle('playing',j===Math.floor(i/16))
        x.classList.toggle('active',j*16>=page&&j*16<page+32)
      })
      Object.assign($('head').style,{display:'block',left:(current-page)*3.125+'%'})
      requestAnimationFrame(tick)
    }
    tick()
    return true
  }catch(e){
    if(token===epoch){
      stop()
      say(t.audioError)
      return null
    }
  }
  return false
}
$('labels').innerHTML=[t.bar,...names].map(x=>'<div>'+x+'</div>').join('')
for(let i=1;i<=16;i++)$('len').add(new Option(i,i))
const editInput=action=>whenIdle(action,true)
$('len').onchange=editInput(e=>modify({len:+e.target.value}))
$('vol').oninput=editInput(e=>$('level').value=e.target.value)
$('vol').onchange=editInput(e=>modify({vol:+e.target.value}))
$('del').onclick=whenIdle(()=>patch([selected],[]))
$('tempo').oninput=editInput(()=>{})
$('tempo').onchange=editInput(e=>change(()=>editor.tempo(+e.target.value)))
const startPlayback=whenIdle(play)
$('play').onclick=()=>source||starting?userStop():startPlayback()
$('loop').onclick=whenIdle(e=>{
  opening++
  manualViewChanged()
  looping=!looping
  $('loop').setAttribute('aria-pressed',looping)
  if(source)source.loop=looping
})
$('undo').onclick=whenIdle(()=>change(()=>editor.undo()))
for(const [id,value] of [['from',8],['to',6]]){
  for(let i=1;i<=8;i++)$(id).append(new Option(i,i))
  $(id).value=value
}
$('copy').onclick=whenIdle(()=>{
  const from=(+$('from').value-1)*16,to=(+$('to').value-1)*16
  change(()=>{
    editor.apply(M.copyBar(editor.read(),from,to),{a:to,b:to+16,track:'drums'})
    page=Math.floor(to/32)*32;selected=null
    selectScope({a:to,b:to+16,track:'drums'})
    pan((to-page)/8)
  })
})
$('full').onclick=whenIdle(()=>{reset();selectScope({a:0,b:128});draw()})
document.querySelectorAll('[data-track]').forEach(b=>b.onclick=whenIdle(()=>{
  reset();selectScope({track:b.dataset.track});draw()
}))
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=whenIdle(()=>perform(()=>{
  chooseVariant(b.dataset.mode);play()
})))
$('take').onclick=whenIdle(()=>change(adoptVariant))
// Mouse and Space activate on release. Bind the release to the target the
// person actually pressed, including a new proposal with the same label.
const guardPress=(()=>{
  const targets=new WeakMap()
  let generation=0, pointer, space
  const invalidate=()=>{generation++}
  function target(e){
    const button=e.target?.closest?.('button')
    return targets.has(button)?button:null
  }
  function identity(button){
    const s=editor.read()
    return JSON.stringify([s.id,s.instance,s.version,s.selectionRevision,mode,
      candidate?.request,selected,gesture?.pointer,targets.get(button).extra()])
  }
  function mark(button){
    return button&&!button.disabled?{button,generation,identity:identity(button)}:null
  }
  const stillCurrent=(button,press)=>press?.button===button&&
    press.generation===generation&&press.identity===identity(button)
  function reject(e,button){
    e.preventDefault()
    e.stopImmediatePropagation()
    targets.get(button).warn(t.stale)
  }
  // The headless data tests use controls without a browser event dispatcher.
  document.addEventListener?.('pointerdown',e=>{
    invalidate()
    const button=target(e)
    pointer=e.button===0&&e.isPrimary!==false&&button?
      {id:e.pointerId,press:mark(button)}:null
  },true)
  document.addEventListener?.('pointercancel',invalidate,true)
  document.addEventListener?.('keydown',e=>{
    if(e.key===' '&&e.repeat)return
    // A held Enter can follow focus onto a different button before mouseup.
    // Suppress only its repeat, preserving the independent pointer gesture.
    if(e.key==='Enter'&&e.repeat&&target(e)){
      e.preventDefault()
      return
    }
    invalidate()
    if(e.key===' ')space=mark(target(e))
  },true)
  document.addEventListener?.('keyup',e=>{
    if(e.key!==' ')return
    const button=target(e),held=space
    space=null
    if(button&&!stillCurrent(button,held))reject(e,button)
  },true)
  document.addEventListener?.('click',e=>{
    const button=target(e)
    if(button&&(e.detail>0||e.pointerType)){
      if(!stillCurrent(button,pointer?.press)||
         (e.pointerId!=null&&e.pointerId!==pointer?.id))reject(e,button)
    }
    // A keyboard or assistive activation may have no pointer sequence.
    invalidate()
    pointer=null
  },true)
  document.addEventListener?.('visibilitychange',()=>{if(document.hidden)invalidate()})
  document.defaultView?.addEventListener('blur',invalidate)
  document.defaultView?.addEventListener('pagehide',invalidate)
  return (button,extra=()=>null,warn=say)=>targets.set(button,{extra,warn})
})()
for(const key of ['take','undo','del'])guardPress($(key))
guardPress($('copy'),()=>[$('from').value,$('to').value])
const exportBase=version=>'score-v'+version
const scoreText=s=>JSON.stringify(s,null,2)
const crcTable=Uint32Array.from({length:256},(_,n)=>{
  for(let i=0;i<8;i++)n=(n>>>1)^((n&1)?0xedb88320:0)
  return n
})
function crc32(bytes){
  let crc=0xffffffff
  for(const byte of bytes)crc=(crc>>>8)^crcTable[(crc^byte)&255]
  return (crc^0xffffffff)>>>0
}
// ZIP store, UTF-8 names, 1980-01-01. Only the two fixed exports fit here.
function songZip(s){
  const encoder=new TextEncoder(), base=exportBase(s.version)
  const entries=[
    {name:encoder.encode(base+'.json'),data:encoder.encode(scoreText(s))},
    {name:encoder.encode(base+'.wav'),data:M.wav(s)}
  ]
  const size=entries.reduce((sum,e)=>sum+30+46+2*e.name.length+e.data.length,22)
  const zip=new Uint8Array(size), view=new DataView(zip.buffer)
  let pos=0
  function u16(value){view.setUint16(pos,value,true);pos+=2}
  function u32(value){view.setUint32(pos,value,true);pos+=4}
  function put(bytes){zip.set(bytes,pos);pos+=bytes.length}
  function fields(e){
    u16(20);u16(0x800);u16(0);u16(0);u16(33)
    u32(e.crc);u32(e.data.length);u32(e.data.length)
    u16(e.name.length);u16(0)
  }
  for(const e of entries){
    e.offset=pos
    e.crc=crc32(e.data)
    u32(0x04034b50);fields(e);put(e.name);put(e.data)
  }
  const directory=pos
  for(const e of entries){
    u32(0x02014b50);u16(20);fields(e)
    u16(0);u16(0);u16(0);u32(0);u32(e.offset);put(e.name)
  }
  const length=pos-directory
  u32(0x06054b50);u16(0);u16(0);u16(2);u16(2)
  u32(length);u32(directory);u16(0)
  return zip
}
function download(data,type,ext,version){
  const url=URL.createObjectURL(new Blob([data],{type}))
  const link=document.createElement('a')
  link.download=exportBase(version)+'.'+ext;link.href=url;link.click()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
  say(t.download+' · '+link.download)
  return link.download
}
function saveAs(format){
  const s=M.parse(editor.read())
  if(format==='json')return download(scoreText(s),'application/json',format,s.version)
  if(format==='wav')return download(M.wav(s),'audio/wav',format,s.version)
  return download(songZip(s),'application/zip',format,s.version)
}
for(const [id,format] of [['save','json'],['wav','wav'],['bundle','zip']])
  $(id).onclick=whenIdle(()=>perform(()=>saveAs(format),false))
$('open').onclick=whenIdle(()=>{opening++;$('file').click()})
$('file').onchange=async e=>{
  const ticket=++opening
  const f=e.target.files[0];e.target.value=''
  if(!f||gesture)return
  const before=editor.read()
  try{
    if(f.size>1e6)throw Error('文件过大')
    const text=await f.text()
    if(ticket!==opening)return
    const next=M.editor(JSON.parse(text))
    const now=editor.read()
    if(gesture||now.instance!==before.instance||now.version!==before.version||now.selectionRevision!==before.selectionRevision)throw Error('当前曲谱已变化，请重新打开')
    if(dirty||candidate){
      const dialog=$('replace')
      dialog.returnValue='cancel'
      const confirmed=new Promise(resolve=>dialog.onclose=()=>resolve(dialog.returnValue==='open'))
      for(const button of dialog.querySelectorAll('button'))button.onclick=()=>dialog.close(button.value)
      dialog.showModal()
      if(!await confirmed||ticket!==opening)return
      const current=editor.read()
      if(gesture||current.instance!==before.instance||current.version!==before.version||current.selectionRevision!==before.selectionRevision)return say(t.stale)
    }
    reset();editor=next;selected=null;lastTap=null;page=0;dirty=false
    selectScope(all);draw();pan(0);say(t.read)
  }catch(err){if(ticket===opening)say(t.invalid)}
}
draw()
