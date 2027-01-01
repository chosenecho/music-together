'use strict'
const StudioProject=(()=>{
  const voices=['piano','pluck','bass','pad','lead','drums']
  const optionalRanges={lfoRate:[.1,12],lfoDepth:[0,1],lowGain:[-12,12],compression:[0,1]}
  const snapshotLimit=8*1024*1024-1024
  const uid=()=>crypto.randomUUID()
  function check(ok,code='invalidProject'){
    if(!ok) throw Object.assign(new Error(code),{code})
  }
  function number(x,min,max,integer=false){
    check(Number.isFinite(x)&&x>=min&&x<=max&&(!integer||Number.isSafeInteger(x)))
    return x
  }
  function text(x){
    check(typeof x==='string'&&x.length<=128&&x.trim()&&!/[\x00-\x1f\x7f]/.test(x))
    return x
  }
  // Copy only own JSON data. Never invoke a supplied getter or toJSON method.
  function field(obj,key){
    const d=Object.getOwnPropertyDescriptor(obj,key)
    check(d?.enumerable&&Object.hasOwn(d,'value'))
    return d.value
  }
  function record(obj,keys,exact=true){
    check(obj!==null&&typeof obj==='object'&&!Array.isArray(obj))
    const names=keys.split(' ')
    if(exact) check(Reflect.ownKeys(obj).length===names.length)
    const out={}
    for(const name of names) out[name]=field(obj,name)
    return out
  }
  function list(a,max,map){
    check(Array.isArray(a))
    check(a.length<=max,'projectLimit')
    check(Reflect.ownKeys(a).length===a.length+1)
    const out=[]
    for(let i=0;i<a.length;i++) out.push(map(field(a,i)))
    return out
  }
  function track(voice='piano',name=voice){
    check(voices.includes(voice),'invalidVoice')
    return {id:uid(),name:text(name),voice,volume:.72,pan:0,mute:false,solo:false,
      cutoff:voice==='bass'?1600:9500,resonance:.1,attack:voice==='pad' ? .12 : .005,
      release:voice==='pad' ? .65 : .18,delay:0,reverb:0,drive:0,notes:[],automation:[]}
  }
  function project(bars,bpm,tracks){
    return {format:'studio-1',id:uid(),version:1,bpm,bars,tracks}
  }
  function checkSize(p){
    // Fixed fields include up to 128 UTF-16 units per name/ID. Allow six bytes
    // per escaped unit, 32 per finite double with separator, and array delimiters.
    let bound=1024
    for(const t of p.tracks){
      bound+=4096+32*(t.sample?.data.length??0)+64*t.automation.length
      for(const n of t.notes) bound+=96+6*n.id.length
    }
    if(bound>snapshotLimit)
      check(new TextEncoder().encode(JSON.stringify(p)).byteLength<=snapshotLimit,'projectLimit')
  }
  function revised(p,version){
    const next={...p,version}
    // Validated snapshots can only grow here when the revision gains digits.
    if(String(version).length>String(p.version).length) checkSize(next)
    return next
  }
  function parse(obj){
    const p=record(obj,'format id version bpm bars tracks')
    check(p.format==='studio-1','invalidFormat')
    text(p.id)
    number(p.version,1,Number.MAX_SAFE_INTEGER,true)
    number(p.bpm,60,180)
    const steps=number(p.bars,1,128,true)*16
    const tracks=new Set(),notes=new Set()
    let frames=0
    p.tracks=list(p.tracks,8,input=>{
      const sampled=input!=null&&Object.hasOwn(input,'sample')
      const optional=Object.keys(optionalRanges).filter(k=>input!=null&&Object.hasOwn(input,k))
      const keys='id name voice volume pan mute solo cutoff resonance attack release delay reverb drive notes automation'
      const t=record(input,[keys,...optional,...(sampled?['sample']:[])].join(' '))
      for(const k of optional) number(t[k],...optionalRanges[k])
      check(!tracks.has(text(t.id)),'duplicateTrack')
      tracks.add(t.id)
      text(t.name)
      check(voices.includes(t.voice),'invalidVoice')
      check(typeof t.mute==='boolean'&&typeof t.solo==='boolean')
      for(const k of ['volume','resonance','delay','reverb','drive']) number(t[k],0,1)
      number(t.pan,-1,1)
      number(t.cutoff,100,18000)
      number(t.attack,.001,1)
      number(t.release,.02,2)
      t.notes=list(t.notes,4096-notes.size,x=>{
        const n=record(x,'id at len pitch vol')
        check(!notes.has(text(n.id)),'duplicateNote')
        notes.add(n.id)
        number(n.at,0,steps-1,true)
        number(n.len,1,steps-n.at,true)
        number(n.pitch,0,127,true)
        if(!sampled&&t.voice==='drums') check([36,38,42].includes(n.pitch),'invalidDrum')
        number(n.vol,1,100,true)
        return n
      })
      const positions=new Set()
      t.automation=list(t.automation,steps+1,x=>{
        const point=record(x,'at value')
        number(point.at,0,steps,true)
        check(!positions.has(point.at),'duplicatePoint')
        positions.add(point.at)
        number(point.value,100,18000)
        return point
      }).sort((a,b)=>a.at-b.at)
      if(sampled){
        const s=t.sample=record(t.sample,'rate data root')
        check(s.rate===48000&&s.root===60&&Array.isArray(s.data)&&s.data.length>0,'invalidSample')
        s.data=list(s.data,Math.min(96000,192000-frames),v=>number(v,-1,1))
        frames+=s.data.length
      }
      return t
    })
    check(p.tracks.length>0)
    checkSize(p)
    return p
  }

  // Standalone equivalent of wind-1 validation. Leave the source and its history intact.
  function fromScore(input){
    // The old editor's read() also returns instance and selection metadata.
    const s=record(input,'format meter steps division id version bpm notes',false)
    const legacyId=x=>typeof x==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(x)
    check(s.format==='wind-1'&&s.meter==='4/4'&&s.steps===128&&s.division===4&&legacyId(s.id),'invalidScore')
    number(s.version,1,1e12+60,true)
    number(s.bpm,60,180,true)
    const melody=track('piano'),drums=track('drums')
    const pitches=[72,69,67,64,62,60,57,55,42,38,36],occupied=new Set()
    list(s.notes,1408,x=>{
      const {id,at,row,len,vol}=record(x,'id at row len vol')
      check(legacyId(id),'invalidScore')
      number(row,0,10,true)
      number(at,0,127,true)
      number(len,1,Math.min(16,128-at),true)
      for(let i=at;i<at+len;i++){
        const cell=row*128+i
        check(!occupied.has(cell),'scoreOverlap')
        occupied.add(cell)
      }
      const target=row<8?melody:drums
      target.notes.push({id,at,len,pitch:pitches[row],vol})
    })
    return parse(project(8,s.bpm,[melody,drums]))
  }

  function create(initial){
    let current=parse(initial),busy=false
    const past=[],future=[]
    const read=()=>structuredClone(current)
    function transaction(change){
      check(!busy,'projectBusy')
      check(current.version<Number.MAX_SAFE_INTEGER,'versionLimit')
      busy=true
      try{return change(current.version+1)}
      finally{busy=false}
    }
    function edit(mutator){
      return transaction(version=>{
        const draft=read()
        const result=mutator(draft)
        check(typeof result?.then!=='function','asyncEdit')
        const next=parse(draft)
        check(next.id===current.id&&next.version===current.version,'projectIdentity')
        // These arrays never escape without a copy. Mixer edits can share unchanged PCM.
        for(const t of next.tracks){
          if(!t.sample) continue
          const previous=current.tracks.find(x=>x.id===t.id)?.sample
          const data=t.sample.data
          if(previous?.data.length===data.length&&data.every((v,i)=>v===previous.data[i]))
            t.sample=previous
        }
        const committed=revised(next,version)
        past.push(current)
        if(past.length>32) past.shift()
        future.length=0
        current=committed
        return read()
      })
    }
    function move(from,to){
      check(!busy,'projectBusy')
      if(!from.length) return false
      return transaction(version=>{
        const next=revised(from[from.length-1],version)
        to.push(current)
        from.pop()
        current=next
        return read()
      })
    }
    return {read,edit,undo:()=>move(past,future),redo:()=>move(future,past),
      canUndo:()=>past.length>0,canRedo:()=>future.length>0}
  }
  function copyBars(draft,trackId,fromBar,toBar,count=1){
    const p=parse(draft)
    check([fromBar,toBar,count].every(Number.isSafeInteger)&&count>0&&
      Math.min(fromBar,toBar)>=0&&Math.max(fromBar,toBar)+count<=p.bars&&
      Math.abs(fromBar-toBar)>=count,'barRange')
    const index=p.tracks.findIndex(t=>t.id===trackId)
    check(index>=0,'missingTrack')
    const t=p.tracks[index],start=fromBar*16,dest=toBar*16,width=count*16
    function inside(n,left){
      if(n.at>=left+width||n.at+n.len<=left) return false
      check(n.at>=left&&n.at+n.len<=left+width,'crossingNote')
      return true
    }
    const source=t.notes.filter(n=>inside(n,start))
    const kept=t.notes.filter(n=>!inside(n,dest))
    check(source.length,'emptySource')
    t.notes=kept.concat(source.map(n=>({...n,id:uid(),at:n.at+dest-start})))
      .sort((a,b)=>a.at-b.at)
    // Validate the combined note budget before touching even the caller's draft.
    parse(p)
    draft.tracks[index].notes=t.notes
    return draft
  }
  function empty(){
    return project(8,120,[track()])
  }
  function demo(){
    const melody=Object.assign(track('pluck'),{pan:.12,delay:.14,reverb:.16,release:.32})
    const chords=Object.assign(track('pad'),{volume:.42,pan:-.18,reverb:.2})
    const bass=Object.assign(track('bass'),{volume:.68,release:.08,drive:.08})
    const drums=Object.assign(track('drums'),{volume:.8,release:.05})
    const p=project(32,112,[melody,chords,bass,drums])
    // Bass root, close voicing, then the five-note response for each harmony.
    const parts={
      C:[36,[55,60,64,71],[76,79,81,79,76]],
      G:[43,[55,59,62,69],[74,71,74,79,74]],
      A:[45,[57,60,64,67],[72,76,79,76,72]],
      F:[41,[57,60,64,65],[69,72,76,79,76]],
      D:[38,[57,60,62,65],[74,77,76,72,69]]
    }
    const refrain='CGAFCDFG'
    const form='CAFG'+'ACFADG'+refrain+'ADFG'+refrain+'FC'
    for(let bar=0;bar<form.length;bar++){
      const [root,harmony,tune]=parts[form[bar]]
      const chorus=(bar>=10&&bar<18)||(bar>=22&&bar<30)
      const bridge=bar>=18&&bar<22,ending=bar>=30
      const add=(t,offset,len,pitch,vol)=>t.notes.push({id:uid(),at:16*bar+offset,len,pitch,vol})
      for(const pitch of harmony) add(chords,0,ending?14:15,pitch,chorus?67:49)
      if(ending){
        add(bass,0,12,root,68)
        add(melody,0,bar===31?12:6,bar===31?72:76,74)
        if(bar===30) add(melody,8,5,74,62)
        continue
      }
      if(chorus){
        tune.forEach((pitch,i)=>add(melody,[0,3,6,10,12][i],[3,2,4,2,3][i],pitch,[86,65,78,60,73][i]))
        if(bar>=22) add(melody,15,1,tune[0],52)
      }else if(bridge){
        add(melody,2,6,tune[2]-12,65)
        add(melody,10,4,tune[1]-12,58)
      }else{
        add(melody,0,4,tune[0]-12,72)
        add(melody,6,3,tune[1]-12,59)
        if(bar>=4) add(melody,11,4,tune[3]-12,67)
      }
      if(bar<2) continue
      add(bass,0,chorus?3:6,root,79)
      if(chorus) add(bass,6,2,root+12,57)
      add(bass,8,4,root+7,64)
      if(chorus) add(bass,13,2,root,69)
      for(let i=0;i<16;i+=chorus?2:4) add(drums,i,1,42,i%4?46:32)
      if(bar<4||bridge&&bar<20) continue
      for(const i of chorus?[0,6,8,11]:[0,10]) add(drums,i,1,36,i?76:92)
      for(const i of [4,12]) add(drums,i,1,38,chorus?78:60)
      if([9,17,21,29].includes(bar)) for(const i of [14,15]) add(drums,i,1,38,i===14?48:69)
    }
    chords.automation=[[0,950],[10,6700],[18,2200],[22,8100],[30,4500],[32,850]]
      .map(([bar,value])=>({at:bar*16,value}))
    return parse(p)
  }
  return {parse,validate:parse,track,fromScore,create,copyBars,empty,demo}
})()
if(typeof module!=='undefined')module.exports=StudioProject
