'use strict'
const StudioUI=(()=>{
  const root=$('studio'), entry=$('enterStudio'), score=document.querySelector('main')
  const P=StudioProject, S=StudioSound, rate=48000
  const voices=['piano','pluck','bass','pad','lead','drums']
  const colors=['#83e4ba','#f4b678','#8ec1ff','#d7a8f4','#e4d970','#f393ac','#87dee4','#b3c0ed']
  const knobs={volume:[0,1,.01],pan:[-1,1,.01],attack:[.001,1,.001],release:[.02,2,.01],
    cutoff:[100,18000,1],resonance:[0,1,.01],drive:[0,1,.01],delay:[0,1,.01],reverb:[0,1,.01],lowGain:[-12,12,.5],compression:[0,1,.01],lfoRate:[.1,12,.1],lfoDepth:[0,1,.01]}
  let l=studioText('en'), session, project, trackIndex=0, bar=0, noteId=null
  let checkpoint=()=>{}, revision=0, modified=false, pinned, loop=false, write=false
  let exportJob,context, run, previewSource, ticket=0, measurement=null, drag, pending, inputEpoch=0
  const el=id=>root.querySelector('#st-'+id), current=()=>project.tracks[trackIndex]
  const active=()=>!root.hidden
  const msg=s=>{if(el('msg'))el('msg').textContent=s}
  const selectedNote=()=>current().notes.find(n=>n.id===noteId)
  const button=(id,label,title=label,on=false,disabled=false)=>
    `<button type="button" data-do="${id}" title="${title}" aria-label="${title}" class="${on?'lit':''}" ${disabled?'disabled':''}>${label}</button>`
  const number=(id,label,v,min,max)=>`<label>${label}<input id="st-${id}" type="number" min="${min}" max="${max}" value="${v}"></label>`
  const drums=t=>t.voice==='drums'&&!t.sample
  function saveDraft(){
    lastHit=null
    revision++
    checkpoint({project,trackIndex,bar,open:active(),modified})
  }
  function snapshot(){
    project=session.read()
    trackIndex=clamp(trackIndex,0,project.tracks.length-1)
    bar=clamp(bar,0,project.bars-1)
    measurement=null
    modified=true
    saveDraft()
  }
  function replace(p,changed=true){
    const next=P.create(p)
    stop()
    session=next;project=session.read();trackIndex=bar=0;noteId=pinned=measurement=null
    write=false;modified=changed
    drawStudio();saveDraft()
  }
  function connect(draft,callback){
    checkpoint=callback
    if(!draft)return
    try{
      session=P.create(draft.project);project=session.read()
      trackIndex=Number.isInteger(draft.trackIndex)?clamp(draft.trackIndex,0,project.tracks.length-1):0
      bar=Number.isInteger(draft.bar)?clamp(draft.bar,0,project.bars-1):0
      modified=!!draft.modified
      if(draft.open)enter()
    }catch{entry.textContent=l.studio+' · '+l.invalid}
  }
  function enter(){
    if(gesture)return
    userStop();opening++;score.hidden=true;root.hidden=false
    if(!session)replace(P.empty(),false)
    else {drawStudio();saveDraft()}
    root.querySelector('button').focus()
  }
  function leave(){
    if(exportJob)exportJob.cancel=true
    stop();root.hidden=true;score.hidden=false;saveDraft();entry.focus()
  }
  function locale(lang){
    l=studioText(lang);entry.textContent=l.studio
    if(active()){cancel();if(!exportJob)drawStudio()}
  }
  function inspect(){
    if(!active())return {ok:false,reason:score.hidden?'studioUnavailable':'scoreActive'}
    return StudioAnalysis.inspect(project,current().id,measurement)
  }
  function edit(action,realtime=false){
    if(!realtime)stop()
    session.edit(p=>action(p,p.tracks[trackIndex]))
    snapshot()
    if(realtime){
      updateRevision();paintCurve()
      for(const k of ['undo','redo'])root.querySelector('[data-do="'+k+'"]').disabled=k==='undo'?!session.canUndo():!session.canRedo()
    }else drawStudio()
  }
  function fail(s=l.errors){stop();drawStudio();msg(s)}
  function stop(natural=false){
    ticket++;lastHit=null;measurement=null
    if(natural){
      // Do not move an in-progress gesture back to the cue on pointer release.
      if(pending)pending.ended=true
    }else{
      drag=null;pending=null;inputEpoch++;measurement=null
    }
    if(previewSource){previewSource.stop();previewSource=null}
    if(run){
      if(run.node.port){
        run.node.port.postMessage({kind:'stop'})
        run.node.port.onmessage=null
        run.node.onprocessorerror=null
        run.node.port.close()
      }else run.node.onaudioprocess=null
      run.node.disconnect();run=null
    }
    transport()
  }
  function cutAt(t,at){
    const a=t.automation
    if(!a.length)return t.cutoff
    const i=a.findIndex(x=>x.at>=at)
    if(i<=0)return (i===0?a[0]:a.at(-1)).value
    const left=a[i-1],right=a[i]
    return left.value+(right.value-left.value)*(at-left.at)/(right.at-left.at)
  }
  async function audioReady(){
    context??=new AudioContext({sampleRate:rate,latencyHint:'interactive'})
    await context.resume()
    if(context.sampleRate!==rate||context.state!=='running')throw Error('audio')
  }
  let workletReady
  async function loadAudioThread(){
    if(!context.audioWorklet||typeof studioModule!=='string')return false
    const url=URL.createObjectURL(new Blob([studioModule],{type:'application/javascript'}))
    try{await context.audioWorklet.addModule(url);return true}
    catch{return false}
    finally{URL.revokeObjectURL(url)}
  }
  function threaded(p,compare){
    const node=new AudioWorkletNode(context,'music-together-render',{
      numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[2],processorOptions:{project:p,loop}
    })
    const synth={
      set:(id,key,value)=>node.port.postMessage({kind:'set',id,key,value}),
      setCurve:(id,value)=>node.port.postMessage({kind:'curve',id,value})
    }
    const state=run={node,compare,at:0,synth,p,peak:0,sequence:0}
    node.onprocessorerror=()=>{if(run===state)fail(l.audioError)}
    node.port.onmessage=({data})=>{
      if(run!==state)return
      if(data.kind==='end')return stop(true)
      if(data.kind!=='position')return fail(l.audioError)
      state.at=Math.min(p.bars*16-1,Math.floor(data.frame*p.bpm/720000))
      state.peak=data.measurement.peak
      if(!compare&&!pending&&data.sequence===state.sequence&&data.measurement.version===project.version&&
        data.measurement.endFrame===data.frame)measurement=data.measurement
      transport()
    }
    node.connect(context.destination)
    transport()
  }
  async function start(compare=false){
    stop();measurement=null
    const id=ticket, source=compare?pinned:project, startBar=Math.min(bar,source.bars-1)
    const p=structuredClone(source),length=S.frames(p)
    const offset=Math.round(startBar*16*720000/p.bpm)
    let synth=S.create(p)
    await audioReady()
    if(id!==ticket||!active()||(!compare&&p.version!==project.version))return
    // Seeking must not block the audio thread with a full forward render.
    if(!offset){
      const ready=await (workletReady??=loadAudioThread())
      if(id!==ticket||!active()||(!compare&&p.version!==project.version))return
      if(ready)return threaded(p,compare)
    }
    const node=context.createScriptProcessor(1024,0,2)
    const state=run={node,compare,startBar,at:startBar*16,synth,p,peak:0}
    // Advance all voices, delays and returns exactly as a render from zero.
    const advance=async engine=>{
      const lbuf=new Float32Array(32768),rbuf=new Float32Array(32768)
      while(engine.position()<offset){
        if(id!==ticket)return false
        const n=Math.min(offset-engine.position(),lbuf.length)
        engine.process(lbuf.subarray(0,n),rbuf.subarray(0,n))
        msg('▶ '+Math.floor(100*engine.position()/offset)+'%')
        await new Promise(resolve=>setTimeout(resolve,0))
      }
      if(id!==ticket)return false
      msg('')
      return true
    }
    if(offset&&!(await advance(synth)))return
    let lastMeasure=0
    node.onaudioprocess=e=>{
      if(run!==state)return
      try{
        const left=e.outputBuffer.getChannelData(0),right=e.outputBuffer.getChannelData(1)
        let cursor=0
        while(cursor<left.length){
          const end=length+(loop?0:4*rate)
          if(synth.position()>=end){
            if(!loop){stop(true);return}
            state.synth=synth=S.create(p)
            state.startBar=0
          }
          const next=Math.min(left.length,cursor+end-synth.position())
          synth.process(left.subarray(cursor,next),right.subarray(cursor,next))
          cursor=next
        }
        state.at=Math.min(source.bars*16-1,Math.floor(synth.position()*p.bpm/720000))
        if(context.currentTime-lastMeasure>.075){
          lastMeasure=context.currentTime
          let peak=0
          for(let i=0;i<left.length;i++)peak=Math.max(peak,Math.abs(left[i]),Math.abs(right[i]))
          state.peak=peak
          if(!compare&&!pending&&p.version===project.version&&synth.position()>=left.length)
            measurement=StudioAnalysis.block(left,right,p.version,synth.position())
          transport()
        }
      }catch{fail(l.audioError)}
    }
    node.connect(context.destination)
    transport()
  }
  async function audition(pitch){
    if(run)return
    stop()
    const id=ticket,t=structuredClone(current())
    t.notes=[{id:'audition',at:0,pitch,len:3,vol:86}];t.mute=t.solo=false
    t.cutoff=cutAt(t,bar*16);t.automation=[]
    await audioReady()
    if(ticket!==id||!active())return
    const buffer=context.createBuffer(2,rate,rate)
    S.create({...project,bars:1,tracks:[t]}).process(buffer.getChannelData(0),buffer.getChannelData(1))
    const src=previewSource=context.createBufferSource()
    src.buffer=buffer;src.connect(context.destination);src.start()
  }
  function transport(){
    if(!el('time'))return
    const at=run?.at??bar*16
    el('time').textContent=pad(Math.floor(at/16)+1)+' . '+pad(at%16+1)
    el('backend').textContent=run?(run.node.port?'AudioWorklet':'Web Audio')+' · 48 kHz':'48 kHz'
    el('meter').style.width=100*(run?.peak??0)+'%'
    root.querySelector('[data-do="play"]').classList.toggle('lit',!!run&&!run.compare)
    root.querySelector('[data-do="A"]').classList.toggle('lit',!!run?.compare)
    el('line').style.left=100*at/(project.bars*16)+'%'
    el('cursor').style.left=100*(at%16)/16+'%'
    el('cursor').hidden=!run||Math.floor(at/16)!==bar
  }

  function overview(p){
    const width=Math.max(100,p.bars*25)
    const cells=Array.from({length:p.bars},(_,i)=>button('bar-'+i,i+1,l.bar+' '+(i+1),i===bar)).join('')
    const lanes=p.tracks.map((t,i)=>{
      const path=t.notes.map(n=>'M'+n.at+' '+(drums(t)?36-(n.pitch-36)*5:41-n.pitch*.29)+'h'+n.len).join('')
      return `<svg data-lane="${i}" viewBox="0 0 ${16*p.bars} 44" preserveAspectRatio="none" style="color:${colors[i]};opacity:${t.mute?.38:1}">
        <rect x="${16*bar}" width="16" height="44" fill="currentColor" opacity=".15"/>
        <path d="${path}" stroke="currentColor" stroke-width="3" vector-effect="non-scaling-stroke"/></svg>`
    }).join('')
    return `<div class="st-arr"><div class="st-names">
      <div>${l.track} · ${p.tracks.length}/8</div>
      ${p.tracks.map((t,i)=>`<div style="--tone:${colors[i]}" class="${trackIndex===i?'chosen':''}">
      ${button('track-'+i,pad(i+1)+'　'+l[t.sample?'sample':t.voice])}
      ${button('mute-'+i,'M',l.mute,t.mute)}${button('solo-'+i,'S',l.solo,t.solo)}</div>`).join('')}</div>
      <div id="st-map"><div style="min-width:${width}px;--unit:${100/p.bars}%">
      <div class="st-bars">${cells}</div>${lanes}<i id="st-line"></i></div></div></div>`
  }
  const pitches=()=>drums(current())?[42,38,36]:Array.from({length:128},(_,i)=>127-i)
  const label=k=>drums(current())?({42:'HH',38:'SD',36:'BD'})[k]:
    ['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][k%12]+(Math.floor(k/12)-1)
  function roll(){
    const note=selectedNote(),keys=pitches(),from=bar*16
    const notes=current().notes.map((n,i)=>{
      if(n.at>=from+16||n.at+n.len<=from)return ''
      const x=Math.max(n.at-from,0),end=Math.min(n.at-from+n.len,16)
      return `<button type="button" data-note="${i}" aria-label="${label(n.pitch)} · ${n.vol}" class="${n===note?'sel':''}"
        style="left:${x*6.25}%;width:${(end-x)*6.25}%;top:${keys.indexOf(n.pitch)*20}px;opacity:${.57+n.vol*.0043}"></button>`
    }).join('')
    return `<div class="st-row">
      ${button('prev','‹',l.bar,false,!bar)}<b>${l.bar} ${bar+1}</b>${button('next','›',l.bar,false,bar===project.bars-1)}
      ${note?number('length',l.length,note.len,1,project.bars*16-note.at)+number('vol',l.vol,note.vol,1,100)+button('delete',l.del):'<span>'+l.hint2+'</span>'}
      </div><div class="st-beats"><div>4/4</div><div>1</div><div>2</div><div>3</div><div>4</div></div>
      <div id="st-roll" class="${drums(current())?'kit':''}"><div class="st-keys">${keys.map(k=>button('key-'+k,label(k))).join('')}</div>
      <div id="st-grid" style="height:${keys.length*20}px">${notes}<i id="st-cursor"></i></div></div>
      <div class="st-row"><b>${l.auto}</b>${button('write','● '+l.write,l.write,write)}${button('clear',l.clear)}
      <span>100 Hz – 18 kHz</span></div>
      <svg id="st-curve" viewBox="0 0 160 44" preserveAspectRatio="none"></svg>`
  }
  function paintCurve(t=current()){
    const points=Array.from({length:17},(_,i)=>[i*10,42-40*(cutAt(t,bar*16+i)-100)/17900])
    el('curve').innerHTML=`<polygon points="0,44 ${points.join(' ')} 160,44" fill="currentColor" opacity=".12"/>
      <polyline points="${points.join(' ')}" fill="none" stroke="currentColor" stroke-width="2" vector-effect="non-scaling-stroke"/>`+
      t.automation.filter(a=>a.at>=bar*16&&a.at<=bar*16+16).map(a=>{
        const [x,y]=points[a.at-bar*16];return `<rect x="${x-1}" y="${y-2}" width="2" height="4" fill="currentColor"/>`
      }).join('')
  }
  const unit=(k,v)=>k==='lowGain'?v+' dB':k==='lfoRate'?v.toFixed(1)+' Hz':k==='cutoff'?Math.round(v)+' Hz':['attack','release'].includes(k)?Math.round(v*1000)+' ms':Math.round(v*100)+'%'
  function waveform(sample){
    if(!sample)return ''
    const data=sample.data
    let path=''
    for(let i=0;i<240;i++){
      let hi=0,lo=0
      const end=Math.ceil((i+1)*data.length/240)
      for(let n=Math.floor(i*data.length/240);n<end;n++){
        hi=Math.max(hi,data[n]);lo=Math.min(lo,data[n])
      }
      path+='M'+i+' '+(21-hi*20)+'V'+(21-lo*20)
    }
    return `<svg viewBox="0 0 240 42" style="width:100%;height:52px;color:var(--tone)" preserveAspectRatio="none"><path d="${path}" stroke="currentColor"/></svg>
      <span>${l.sample} · ${(data.length/rate).toFixed(3)} s · C4</span>`
  }
  function device(t){
    return `<div class="st-device"><div class="st-row">
      <b>${pad(trackIndex+1)}　${l.voice}</b><select id="st-voice" aria-label="${l.voice}">
      ${(t.sample?['sample',...voices]:voices).map(k=>`<option value="${k}" ${k==='drums'&&t.notes.some(n=>![36,38,42].includes(n.pitch))?'disabled':''} ${k===(t.sample?'sample':t.voice)?'selected':''}>${l[k]}</option>`).join('')}</select>
      ${button('try','▶',l.listen)}</div>
      <div class="st-row">${button('sample','+ WAV · 2 s',l.sample)}
      ${button('remove','− '+l.track,l.del,false,project.tracks.length===1)}</div>
      ${waveform(t.sample)}<div class="st-faders">${Object.entries(knobs).map(([k,[min,max,step]])=>{
        const v=k==='cutoff'?cutAt(t,bar*16):t[k]??({compression:.5,lfoRate:2}[k]??0)
        return `<label>${l[k]}${k==='cutoff'&&t.automation.length?' ◆':''}<output>${unit(k,v)}</output>
          <input type="range" data-knob="${k}" min="${min}" max="${max}" step="${step}" value="${v}"></label>`
      }).join('')}</div></div>`
  }
  function updateRevision(){el('rev').textContent='v'+project.version+(modified?' *':'')}
  function drawStudio(){
    if(!active())return
    const p=project,t=current(),map=el('map'),scroll=map?.scrollLeft||0
    const previous=el('roll')?.scrollTop,key=trackIndex+'-'+drums(t)+'-'+bar+'-'+p.id
    const same=root.dataset.place===key
    root.dataset.place=key
    root.style.setProperty('--tone',colors[trackIndex])
    root.innerHTML=`
      <div class="st-top st-row">${button('back','‹ '+l.back)}
        <strong>♫　${l.studio}</strong><span id="st-rev"></span>
        ${button('new',l.new)}${button('demo',l.demo)}${button('bring',l.bring)}
        <div class="st-row st-end">${button('open',l.open+' · JSON / MIDI')}${button('save','↓ JSON')}
        ${button('midi','↓ MIDI',l.midiInfo)}${button('wav','↓ WAV')}${button('stem','↓ '+l.stem+' WAV')}</div></div>
      <div class="st-row st-transport">
        ${button('play','▶ '+l.listen,l.listenB)}${button('stop','■',l.stop)}${button('loop','↻ '+l.loop,l.loop,loop)}
        <b id="st-time"></b><div class="st-meter"><div id="st-meter"></div></div>
        ${number('bpm','BPM',p.bpm,60,180)}${number('bars',l.bars,p.bars,1,128)}
        ${button('undo','↶',l.undo,false,!session.canUndo())}${button('redo','↷',l.redo,false,!session.canRedo())}
        ${button('pin',l.pin)}${button('A','▶ A'+(pinned?' · v'+pinned.version:''),l.listenA,false,!pinned)}${pinned?button('takeA',l.takeA):''}
      </div>
      <div class="st-row st-status"><span id="st-msg" role="status"></span><span><em id="st-backend"></em>　·　${l.local}</span></div>
      ${overview(p)}
      <div class="st-row st-arr-tools">${button('add','＋ '+l.track,l.track,false,p.tracks.length===8)}${button('kit','＋ '+l.drums,l.preset,false,p.tracks.length===8)}
      ${number('from',l.bar,bar+1,1,p.bars)}${number('count','×',1,1,p.bars)}${number('to','→',Math.min(p.bars,bar+2),1,p.bars)}
      ${button('copy','⧉ '+l.trackCopy)}</div>
      <div class="st-work"><div class="st-pane">${roll()}</div>${device(t)}</div>
      <input type="file" hidden id="st-file" accept=".json,.mid,.midi">
      <input type="file" hidden id="st-wave" accept=".wav">
      <dialog id="st-confirm"><p>${l.loss}</p>${button('cancel',l.cancel)} ${button('ok',l.apply2)}</dialog>`
    const view=el('roll'),pitch=selectedNote()?.pitch??t.notes.find(n=>Math.floor(n.at/16)===bar)?.pitch??t.notes[0]?.pitch??60
    view.scrollTop=same?previous:(127-pitch)*20-view.clientHeight/2+10
    const m=el('map'),x=bar*m.scrollWidth/p.bars
    m.scrollLeft=x<scroll||x+m.scrollWidth/p.bars>scroll+m.clientWidth?Math.max(0,x-m.clientWidth/2):scroll
    updateRevision();transport();paintCurve()
  }

  function confirmAction(action){
    const d=el('confirm'),v=revision,g=inputEpoch
    d.returnValue=''
    d.onclose=()=>{
      if(d.returnValue!=='ok'||!active())return
      if(v!==revision||g!==inputEpoch)return msg(t.stale)
      try{action()}catch{fail()}
    }
    d.showModal()
  }
  function openProject(next,changed=true){
    const p=P.parse(next)
    if(modified||pinned)confirmAction(()=>replace(p,changed))
    else replace(p,changed)
  }
  async function downloadStudio(kind){
    stop()
    const a=document.createElement('a'),p=session.read()
    let data,type,ext=kind
    if(kind==='json'){data=JSON.stringify(p);type='application/json'}
    else if(kind==='mid'){data=StudioMedia.midi(p);type='audio/midi'}
    else{
      if(kind==='stem'){p.tracks=[p.tracks[trackIndex]];p.tracks[0].mute=false;ext='wav'}
      const job=exportJob={cancel:false}
      root.querySelectorAll('input,button,select').forEach(x=>{if(x.dataset.do!=='stop')x.disabled=true})
      try{
        data=await S.wavAsync(p,fraction=>{
          msg('WAV · '+Math.round(fraction*100)+'%')
          return !job.cancel
        })
      }finally{
        exportJob=null
        if(active())drawStudio()
      }
      if(job.cancel)return
      type='audio/wav'
    }
    a.href=URL.createObjectURL(new Blob([data],{type}))
    a.download='studio-v'+p.version+(kind==='stem'?'-'+pad(trackIndex+1):'')+'.'+ext
    a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000)
    msg(l.download+' · '+a.download)
  }
  async function importFile(input){
    const file=input.files[0],sample=input===el('wave')
    input.value=''
    if(!file)return
    const id=++inputEpoch,v=revision
    if(file.size>(sample?64:8)*1024*1024)throw Error('size')
    const bytes=await file.arrayBuffer()
    if(!active()||id!==inputEpoch||v!==revision||drag||pending)return msg(l.stale)
    if(sample){
      const sound=StudioMedia.sample(bytes)
      confirmAction(()=>edit((p,t)=>{t.sample=sound}))
    }else if(/\.midi?$/i.test(file.name))openProject(StudioMedia.fromMidi(bytes))
    else openProject(JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes)),false)
  }
  const num=id=>el(id).valueAsNumber
  function choose(index,at,seek=false){
    const playing=run&&!run.compare
    if(seek||run?.compare)stop()
    trackIndex=index;bar=clamp(at,0,project.bars-1);noteId=null;write=false
    drawStudio();saveDraft()
    if(seek&&playing)start().catch(()=>fail(l.audioError))
  }
  // Ordered after all parameter and curve messages for this commit, including
  // temporary overrides which return to the same project version.
  function syncMeasurement(){
    if(!run||run.compare)return
    measurement=null
    run.p.version=project.version
    if(run.node.port)run.node.port.postMessage({kind:'sync',sequence:++run.sequence,version:project.version})
  }
  function direct(index,key,value){
    if(!run||run.compare)return
    run.synth.set(project.tracks[index].id,key,value)
    run.p.tracks[index][key]=value
  }
  function actions(id){
    const [key,i]=id.split('-'),idx=Number(i)
    switch(key){
      case 'back':return leave()
      case 'ok':case 'cancel':return el('confirm').close(key)
      case 'new':return openProject(P.empty(),false)
      case 'demo':return openProject(P.demo())
      case 'bring':return openProject(P.fromScore(M.parse(editor.read())))
      case 'open':return el('file').click()
      case 'sample':return el('wave').click()
      case 'save':return downloadStudio('json')
      case 'wav':case 'stem':return downloadStudio(key)
      case 'midi':return downloadStudio('mid')
      case 'play':case 'A':return start(key==='A').catch(()=>fail(l.audioError))
      case 'stop':return stop()
      case 'pin':
        if(run?.compare)stop()
        pinned=session.read();drawStudio();return msg(l.pin+' · v'+pinned.version)
      case 'takeA':
        if(!pinned||pinned.id!==project.id)throw Error('A')
        return edit(p=>{p.tracks=structuredClone(pinned.tracks);p.bars=pinned.bars;p.bpm=pinned.bpm;noteId=null})
      case 'loop':loop=!loop;run?.node.port?.postMessage({kind:'loop',value:loop});return drawStudio()
      case 'undo':case 'redo':
        stop();session[key]();noteId=null;snapshot();return drawStudio()
      case 'track':return choose(idx,bar)
      case 'bar':return choose(trackIndex,idx,true)
      case 'prev':case 'next':return choose(trackIndex,bar+(key==='prev'?-1:1),true)
      case 'mute':case 'solo':{
        if(run?.compare)stop()
        const value=!project.tracks[idx][key]
        direct(idx,key,value)
        edit(p=>{p.tracks[idx][key]=value},true);syncMeasurement();return drawStudio()
      }
      case 'write':write=!write;return drawStudio()
      case 'clear':return edit((p,t)=>{t.automation=[]})
      case 'remove':return confirmAction(()=>edit(p=>{p.tracks.splice(trackIndex,1);noteId=null}))
      case 'kit':case 'add':
        edit(p=>{p.tracks.push(P.track(key==='kit'?'drums':voices[p.tracks.length%5]))})
        return choose(project.tracks.length-1,bar)
      case 'delete':return edit((p,t)=>{t.notes=t.notes.filter(n=>n.id!==noteId);noteId=null})
      case 'copy':{
        const from=num('from')-1,to=num('to')-1,count=num('count')
        const copy=()=>{edit((p,t)=>P.copyBars(p,t.id,from,to,count));choose(trackIndex,to)}
        return current().notes.some(n=>n.at>=(to*16)&&n.at<(to+count)*16)?confirmAction(copy):copy()
      }
      case 'try':case 'key':return audition(key==='key'?idx:drums(current())?36:60).catch(()=>fail(l.audioError))
    }
  }
  root.addEventListener('click',e=>{
    if(drag||pending)return
    if(exportJob){if(e.target.closest('[data-do="stop"]'))exportJob.cancel=true;return}
    try{
      const lane=e.target.closest('[data-lane]')
      if(lane){
        const rect=lane.getBoundingClientRect()
        return choose(+lane.dataset.lane,Math.floor((e.clientX-rect.left)*project.bars/rect.width),true)
      }
      const btn=e.target.closest('[data-do]')
      if(btn)Promise.resolve(actions(btn.dataset.do)).catch(err=>{
        if(err.code==='soundCancelled')msg(l.stopExport)
        else fail(err.code==='soundRenderLimit'?l.limit:l.errors)
      })
    }catch{fail()}
  })
  function applyPoint(t,at,value){
    t.automation=t.automation.filter(a=>a.at!==at)
    t.automation.push({at,value});t.automation.sort((a,b)=>a.at-b.at)
  }
  function fader(input){
    if(run?.compare)stop()
    const k=input.dataset.knob,value=input.valueAsNumber
    input.previousElementSibling.textContent=unit(k,value)
    if(!pending){pending={input,points:new Map()};measurement=null}
    if(pending.ended&&pending.points.size)return
    if(pending.input!==input)return
    if(k==='cutoff'&&write)pending.points.set(run?run.at:bar*16,value)
    direct(trackIndex,k,value)
  }
  root.addEventListener('input',e=>{
    if(e.target.dataset.knob&&!drag)try{fader(e.target)}catch{fail()}
  })
  root.addEventListener('change',e=>{
    const input=e.target,k=input.dataset.knob,id=input.id.slice(3),value=input.valueAsNumber
    if(drag)return
    try{
      if(k){
        if(!pending||pending.input!==input)return
        const points=pending.points
        pending=null
        const temporary=k==='cutoff'&&!write&&current().automation.length
        if(!temporary)edit((p,t)=>{
          if(points.size)for(const [at,v] of points)applyPoint(t,at,v)
          else t[k]=value
        },true)
        // An input during audio startup may have had no running synth yet.
        if(run&&!run.compare&&!temporary&&!points.size&&run.p.tracks[trackIndex][k]!==current()[k])
          direct(trackIndex,k,current()[k])
        if(k==='cutoff'&&current().automation.length){
          if(run){
            const curve=structuredClone(current().automation)
            run.p.tracks[trackIndex].automation=curve
            run.synth.setCurve(current().id,curve)
          }
          input.value=cutAt(current(),run?.at??bar*16)
          input.previousElementSibling.textContent=unit(k,input.valueAsNumber)
          msg(write?l.write:l.curveOn)
        }
        syncMeasurement()
      }else if(id==='voice'){
        const voice=input.value
        const change=()=>{
          const live=!!run&&!run.compare&&!current().sample
          edit((p,t)=>{
            if(voice==='drums'&&t.notes.some(n=>![36,38,42].includes(n.pitch)))throw Error('drum')
            delete t.sample;t.voice=voice
          },live)
          if(live){direct(trackIndex,'voice',voice);syncMeasurement();drawStudio()}
          else audition(drums(current())?36:60).catch(()=>fail(l.audioError))
        }
        if(current().sample){input.value='sample';confirmAction(change)}else change()
      }else if(id==='bpm'||id==='bars')edit(p=>{p[id]=value})
      else if(id==='vol'||id==='length')edit((p,t)=>{t.notes.find(n=>n.id===noteId)[id==='vol'?'vol':'len']=value})
      else if(input.type==='file')importFile(input).catch(err=>fail(err.code==='projectLimit'?l.limit:l.errors))
    }catch{fail()}
  })
  const eventPos=(e,r)=>[clamp((e.clientX-r.left)/r.width,0,.999999),clamp((e.clientY-r.top)/r.height,0,.999999)]
  function move(e){
    const d=drag
    if(!d||d.pointer!==e.pointerId)return
    const [x,y]=eventPos(e,d.host.getBoundingClientRect())
    if(d.curve){
      applyPoint(d.curve,bar*16+Math.round(x*16),Math.round(18000-y*17900))
      paintCurve(d.curve)
    }else{
      const keys=pitches()
      d.at=bar*16+Math.floor(x*16)
      d.pitch=keys[Math.floor(y*keys.length)]
      if(d.btn){
        d.btn.style.transform='translate('+((d.at-d.start)*d.host.clientWidth/16)+'px,'+((keys.indexOf(d.pitch)-keys.indexOf(d.note.pitch))*20)+'px)'
      }
    }
  }
  let lastHit
  root.addEventListener('pointerdown',e=>{
    const host=e.target.closest('#st-grid,#st-curve')
    if(!host||drag||pending||exportJob||e.button!==0)return
    const btn=e.target.closest('[data-note]')
    drag={host,pointer:e.pointerId,btn,note:btn?current().notes[+btn.dataset.note]:null,
      curve:host===el('curve')?{automation:structuredClone(current().automation),cutoff:current().cutoff}:null}
    host.setPointerCapture(e.pointerId);move(e);drag.start=drag.at
  })
  root.addEventListener('pointermove',move)
  root.addEventListener('pointerup',e=>{
    if(!drag||drag.pointer!==e.pointerId)return
    move(e)
    const {curve,at,pitch,start,note}=drag
    drag=null
    try{
      if(curve)return edit((p,t)=>{t.automation=curve.automation})
      const unchanged=note&&at===start&&pitch===note.pitch
      const time=performance.now()
      if(unchanged&&lastHit?.id===note.id&&time-lastHit.time<350){
        lastHit=null;noteId=note.id;return actions('delete')
      }
      noteId=note?.id??crypto.randomUUID()
      if(unchanged)drawStudio()
      else edit((p,t)=>{
        if(note)Object.assign(t.notes.find(n=>n.id===noteId),{at:note.at+at-start,pitch})
        else t.notes.push({id:noteId,at,pitch,len:1,vol:85})
      })
      audition(pitch).catch(()=>fail(l.audioError))
      lastHit=unchanged?{id:noteId,time}:null
    }catch{fail()}
  })
  function cancel(){
    if(drag||pending){stop();drawStudio()}
  }
  window.addEventListener('keydown',e=>{
    if(!active()||e.isComposing||e.defaultPrevented||e.repeat||drag||pending||el('confirm')?.open)return
    if(e.key==='Escape'){
      e.preventDefault()
      if(exportJob)exportJob.cancel=true
      else stop()
      return
    }
    if(exportJob||e.target.closest?.('input,select,textarea,[contenteditable]'))return
    let command
    if((e.ctrlKey||e.metaKey)&&!e.altKey){
      const key=e.key.toLowerCase()
      command=key==='z'?(e.shiftKey?'redo':'undo'):key==='y'?'redo':key==='s'?'save':null
    }else if(e.code==='Space'&&!e.target.closest?.('button'))command=run?'stop':'play'
    else if(e.key==='Delete'&&selectedNote())command='delete'
    if(command){
      e.preventDefault()
      root.querySelector('[data-do="'+command+'"]')?.click()
    }
  })
  root.addEventListener('pointercancel',cancel)
  window.addEventListener('blur',cancel)
  window.addEventListener('beforeunload',e=>{if(modified){e.preventDefault();e.returnValue=true}})
  entry.onclick=enter
  return {active,locale,inspect,stop,connect}
})()
