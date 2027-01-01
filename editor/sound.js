'use strict'
const StudioSound = (() => {
  const rate = 48000, tail = 4 * rate, ramp = 240
  const voices = ['piano','pluck','bass','pad','lead','drums']
  const ranges = {
    volume:[0,1], pan:[-1,1], cutoff:[100,18000], resonance:[0,1],
    attack:[.001,1], release:[.02,2], delay:[0,1], reverb:[0,1], drive:[0,1],
    lfoRate:[.1,12], lfoDepth:[0,1], lowGain:[-12,12], compression:[0,1]
  }
  const defaults={lfoRate:2,lfoDepth:0,lowGain:0,compression:.5}
  function check(ok, code='soundProject'){
    if(!ok) throw Object.assign(new RangeError(code), {code})
  }
  const within = (v,a,b) => Number.isFinite(v) && v>=a && v<=b
  const integer = (v,a,b) => Number.isInteger(v) && within(v,a,b)
  function valid(key,value){
    if(key==='voice') return voices.includes(value)
    if(key==='solo'||key==='mute') return typeof value==='boolean'
    return typeof key==='string' && Object.hasOwn(ranges,key) && within(value,...ranges[key])
  }
  const frame = (at,bpm) => Math.round(at*720000/bpm)
  function frames(p){
    check(integer(p?.bars,1,128) && within(p.bpm,60,180))
    return frame(p.bars*16,p.bpm)
  }

  // A note owns its oscillator and deterministic noise state. No wall clock or shared RNG.
  function note(n,bpm,steps){
    check(integer(n?.at,0,steps-1) && integer(n.len,1,steps-n.at) &&
      integer(n.pitch,0,127) && integer(n.vol,1,100))
    const start=frame(n.at,bpm), hz=440*2**((n.pitch-69)/12)
    return {start, gate:frame(n.at+n.len,bpm)-start, pitch:n.pitch, gain:n.vol*.0034,
      step:hz*2*Math.PI/rate, ratio:2**((n.pitch-60)/12),
      harmonics:Math.floor(22000/hz), seed:(n.pitch+1)*31337, noise:0,
      voice:'', attack:0, release:0}
  }
  const sin=Math.sin, exp=Math.exp
  function oscillator(n,i,sample){
    if(sample){
      const pos=i*n.ratio, k=Math.floor(pos)
      if(k>=sample.length) return 0
      const a=sample[k], b=sample[k+1]??0
      return (a+(b-a)*(pos-k))*Math.min(1,(sample.length-pos)/Math.min(sample.length/4,96*n.ratio))
    }
    const t=i/rate, x=i*n.step, h=n.harmonics
    switch(n.voice){
      case 'piano':
        return .85*sin(x)*exp(-1.45*t)+(h>=2 ? .4*sin(2.002*x)*exp(-4*t):0)+
          (h>=4 ? .23*sin(4.014*x)*exp(-12*t):0)+(h>=7 ? .14*sin(7.06*x)*exp(-32*t):0)
      case 'pluck':
        return exp(-5*t)*(.87*sin(x)+(h>=3 ? .53*sin(3*x)*exp(-10*t):0)+
          (h>=5 ? .32*sin(5*x)*exp(-16*t):0)+(h>=8 ? .26*sin(8*x)*exp(-34*t):0))
      case 'bass':
        return 1.12*sin(x)+(h>=2 ? .32*sin(2*x)*exp(-2*t):0)+(h>=3 ? .14*sin(3*x):0)
      case 'pad':
        return (.35*sin(x)+.31*sin(.996*x)+.31*sin(1.005*x)+(h>=2 ? .18*sin(2*x):0))*
          (.8+.2*sin(3*t))*Math.min(1,t*6)
      case 'lead': {
        const phase=x+.11*sin(32*t)
        return .74*sin(phase)+(h>=2 ? .36*sin(2*phase):0)+(h>=3 ? .24*sin(3*phase):0)+
          (h>=4 ? .16*sin(4*phase):0)+(h>=5 ? .12*sin(5*phase):0)
      }
      case 'drums': {
        n.seed=(Math.imul(1664525,n.seed)+1013904223)>>>0
        const noise=n.seed/2147483648-1, high=noise-n.noise
        n.noise=noise
        if(n.pitch===36) return 1.65*sin(315*t+19*(1-exp(-52*t)))*exp(-9*t)+noise*.3*exp(-180*t)
        if(n.pitch===38) return .84*noise*exp(-15*t)+.72*sin(1194*t+2*sin(420*t))*exp(-21*t)
        return .52*high*exp(-39*t)
      }
    }
  }
  function compileCurve(points,steps,bpm,code){
    check(Array.isArray(points) && points.length<=steps+1,code)
    let previous=-1
    return Array.from(points,a=>{
      check(integer(a?.at,previous+1,steps) && valid('cutoff',a.value),code)
      previous=a.at
      return {time:frame(a.at,bpm),value:a.value}
    })
  }
  function compile(p,exporting){
    const length=frames(p), steps=p.bars*16
    check(Array.isArray(p.tracks) && p.tracks.length<=8)
    const ids=new Set(), edges=[]
    let count=0, samples=0, voiceFrames=0
    const tracks=Array.from(p.tracks,t=>{
      check(typeof t?.id==='string' && !ids.has(t.id))
      ids.add(t.id)
      const params={}
      for(const key of [...Object.keys(ranges),'voice','mute','solo']){
        const value=t[key]===undefined?defaults[key]:t[key]
        check(valid(key,value))
        params[key]=exporting && key==='solo'?false:value
      }
      let sample=null
      if(t.sample!==undefined){
        const s=t.sample
        check(s?.rate===rate && s.root===60 && Array.isArray(s.data) &&
          integer(s.data.length,1,96000) && (samples+=s.data.length)<=192000)
        sample=Float32Array.from(s.data,v=>{check(within(v,-1,1));return v})
      }
      check(Array.isArray(t.notes) && (count+=t.notes.length)<=4096)
      const notes=Array.from(t.notes,v=>{
        const n=note(v,p.bpm,steps)
        // Bound synchronous export work before allocating the WAV.
        voiceFrames+=n.gate+Math.ceil(params.release*rate)
        check(!exporting || voiceFrames<=rate*4800,'soundRenderLimit')
        // Reserve the longest legal release so live edits cannot exceed the budget.
        edges.push(n.start+1,-(n.start+n.gate+2*rate+1))
        return n
      }).sort((a,b)=>a.start-b.start)
      const curve=compileCurve(t.automation,steps,p.bpm)
      return channel(params,sample,notes,curve,frame(3,p.bpm),t.id)
    })
    let concurrent=0
    for(const edge of edges.sort((a,b)=>Math.abs(a)-Math.abs(b)||a-b)){
      concurrent+=Math.sign(edge)
      check(concurrent<=128,'soundPolyphony')
    }
    return {tracks,length,steps,bpm:p.bpm}
  }

  function channel(p,sample,notes,curve,delayFrames,id){
    const active=new Array(notes.length), echo=new Float32Array(delayFrames)
    let next=0, used=0, point=0, manual=false, head=0
    let low=0, band=0, body=0, envelope=0, damping=0
    let frequency=curve[0]?.value??p.cutoff, g=Math.tan(Math.PI*frequency/rate)
    let base=frequency, phase=0, restoring=0
    const targets={left:0,right:0,drive:p.drive,delay:p.delay,reverb:p.reverb,resonance:p.resonance,
      lfoRate:p.lfoRate,lfoDepth:p.lfoDepth,shelf:0,compression:p.compression}
    const values={...targets}, keys=Object.keys(values)
    let remaining=0
    function update(solo,initial){
      const gain=p.mute || (solo&&!p.solo)?0:p.volume
      targets.left=gain*Math.sqrt((1-p.pan)*.5)
      targets.right=gain*Math.sqrt((1+p.pan)*.5)
      targets.drive=p.drive
      targets.delay=p.delay
      targets.reverb=p.reverb
      targets.resonance=p.resonance
      targets.lfoRate=p.lfoRate
      targets.lfoDepth=p.lfoDepth
      targets.shelf=p.lowGain===0?.09:1.09*10**(p.lowGain/20)-1
      targets.compression=p.compression
      if(initial){
        Object.assign(values,targets)
        if(manual){
          base=frequency=p.cutoff
          g=Math.tan(Math.PI*frequency/rate)
        }
      }
      else remaining=ramp
    }
    function set(key,value){
      p[key]=value
      if(key==='cutoff'){
        manual=true
        restoring=0
      }
    }
    function setCurve(points,initial){
      curve=points
      point=0
      manual=false
      restoring=initial?0:ramp
    }
    function tick(time){
      while(next<notes.length && notes[next].start===time){
        const n=notes[next++]
        n.voice=p.voice
        n.attack=p.attack*rate
        n.release=p.release*rate
        active[used++]=n
      }
      let x=0
      for(let j=0;j<used;){
        const n=active[j], age=time-n.start, after=age-n.gate
        if(after>=n.release || (sample && age*n.ratio>=sample.length)){
          active[j]=active[--used]
          continue
        }
        const gain=Math.min(1,(Math.min(age,n.gate)+1)/n.attack)
        const fade=after<=0?1:(1-after/n.release)**2
        x+=oscillator(n,age,sample)*n.gain*gain*fade
        j++
      }
      if(remaining){
        for(let j=0;j<keys.length;j++){
          const k=keys[j]
          values[k]=remaining===1?targets[k]:values[k]+(targets[k]-values[k])/remaining
        }
        remaining--
      }
      let target=p.cutoff
      if(!manual && curve.length){
        while(point+1<curve.length && time>=curve[point+1].time) point++
        const a=curve[point], b=curve[point+1]
        target=b && time>a.time?a.value+(b.value-a.value)*(time-a.time)/(b.time-a.time):a.value
      }
      if(restoring){
        base=restoring===1?target:base+(target-base)/restoring
        restoring--
      } else base=manual && Math.abs(target-base)>.01?base+(target-base)*.015:target
      // Free-running sine, up to two octaves either side of the current base.
      target=values.lfoDepth?Math.max(100,Math.min(18000,base*2**(2*values.lfoDepth*sin(phase)))):base
      phase+=2*Math.PI*values.lfoRate/rate
      if(phase>=2*Math.PI) phase-=2*Math.PI
      if(target!==frequency){
        frequency=target
        g=Math.tan(Math.PI*frequency/rate)
      }
      // Topology-preserving state variable low-pass, then gentle low shelf and compression.
      const k=1.45-1.22*values.resonance
      const v1=(band+g*(x-low))/(1+g*(g+k)), v2=low+g*v1
      band=2*v1-band
      low=2*v2-low
      body+=.022*(v2-body)
      x=v2+values.shelf*body
      const level=Math.abs(x)
      envelope+=(level-envelope)*(level>envelope ? .006 : .00025)
      if(envelope>.32 && values.compression)
        x*=values.compression===.5?Math.sqrt(.32/envelope):(.32/envelope)**values.compression
      if(values.drive) x+=values.drive*(.62*Math.tanh(x*(2+10*values.drive))-x)
      damping+=.4*(echo[head]-damping)
      echo[head]=x*values.delay+.35*damping
      if(++head===delayFrames) head=0
      return x+.55*damping*values.delay
    }
    return {id,p,set,setCurve,update,tick,values}
  }

  // Shared stereo return. Orthogonal feedback spreads reflections between four damped lines.
  function room(){
    const lines=[1493,1777,1999,2341].map(size=>new Float32Array(size))
    const tap=new Float64Array(4), pos=new Uint32Array(4)
    return function reflect(l,r,mix){
      let sum=0
      for(let i=0;i<4;i++){
        tap[i]+=.54*(lines[i][pos[i]]-tap[i])
        sum+=tap[i]
      }
      for(let i=0;i<4;i++){
        lines[i][pos[i]]=(i&1?r:l)+.76*(tap[i]-.5*sum)
        if(++pos[i]===lines[i].length) pos[i]=0
      }
      mix[0]+=.19*(tap[0]+tap[2])
      mix[1]+=.19*(tap[1]+tap[3])
    }
  }
  function renderer(project,exporting){
    const {tracks,length,steps,bpm}=compile(project,exporting)
    const reflect=room(), mix=new Float64Array(2)
    let cursor=0
    function update(initial){
      const solo=tracks.some(t=>t.p.solo)
      for(const t of tracks) t.update(solo,initial)
    }
    update(true)
    function set(id,key,value){
      const t=tracks.find(t=>t.id===id)
      check(t && valid(key,value),'soundParameter')
      t.set(key,value)
      update(cursor===0)
    }
    function setCurve(id,automation){
      const t=tracks.find(t=>t.id===id)
      check(t,'soundParameter')
      t.setCurve(compileCurve(automation,steps,bpm,'soundParameter'),cursor===0)
    }
    function process(left,right){
      check(left instanceof Float32Array && right instanceof Float32Array && left.length===right.length &&
        (left.buffer!==right.buffer || Math.abs(left.byteOffset-right.byteOffset)>=left.byteLength),'soundBuffer')
      for(let i=0;i<left.length;i++,cursor++){
        if(cursor>=length+tail){
          left.fill(0,i)
          right.fill(0,i)
          cursor+=left.length-i
          break
        }
        mix[0]=mix[1]=0
        let sendL=0,sendR=0
        for(let j=0;j<tracks.length;j++){
          const t=tracks[j], x=t.tick(cursor), v=t.values
          const l=x*v.left, r=x*v.right
          mix[0]+=l
          mix[1]+=r
          sendL+=v.reverb*l
          sendR+=v.reverb*r
        }
        reflect(sendL,sendR,mix)
        const fade=Math.min(1,(length+tail-1-cursor)/960)
        left[i]=fade*.98*Math.tanh(mix[0])
        right[i]=fade*.98*Math.tanh(mix[1])
      }
    }
    return {process,set,setCurve,position:()=>cursor}
  }
  function* encode(project){
    const engine=renderer(project,true), size=frames(project)+tail
    yield 0
    const bytes=new Uint8Array(44+size*4), view=new DataView(bytes.buffer)
    function tag(offset,name){
      for(let i=0;i<4;i++) bytes[offset+i]=name.charCodeAt(i)
    }
    tag(0,'RIFF')
    view.setUint32(4,bytes.length-8,true)
    tag(8,'WAVE')
    tag(12,'fmt ')
    view.setUint32(16,16,true)
    view.setUint16(20,1,true)
    view.setUint16(22,2,true)
    view.setUint32(24,rate,true)
    view.setUint32(28,rate*4,true)
    view.setUint16(32,4,true)
    view.setUint16(34,16,true)
    tag(36,'data')
    view.setUint32(40,size*4,true)
    const l=new Float32Array(4096), r=new Float32Array(4096)
    for(let start=0;start<size;start+=l.length){
      engine.process(l,r)
      for(let i=0;i<Math.min(size-start,l.length);i++){
        const offset=44+4*(start+i)
        view.setInt16(offset,Math.round(l[i]*32767),true)
        view.setInt16(offset+2,Math.round(r[i]*32767),true)
      }
      const end=start+l.length
      if(end<size && end%32768===0) yield end/size
    }
    yield 1
    return bytes
  }
  function wav(project){
    const encoder=encode(project)
    let step=encoder.next()
    while(!step.done) step=encoder.next()
    return step.value
  }
  async function wavAsync(project,onProgress){
    const encoder=encode(project)
    for(;;){
      const step=encoder.next()
      if(step.done) return step.value
      check(onProgress?.(step.value)!==false,'soundCancelled')
      if(step.value<1) await new Promise(resolve=>setTimeout(resolve,0))
    }
  }
  return {create:project=>renderer(project,false),frames,wav,wavAsync,rate,tail}
})()
if(typeof module!=='undefined') module.exports=StudioSound
