'use strict'
const Music = (() => {
  const rate=48000, pitches=[72,69,67,64,62,60,57,55], uid=()=>crypto.randomUUID()
  const valid=(v,a,b)=>Number.isInteger(v)&&v>=a&&v<=b
  const check=(b,msg)=>{if(!b) throw Error(msg)}
  const group=n=>n.row<8?'melody':'drums'
  const end=n=>n.at+n.len
  const inside=(n,a,b)=>n.at>=a&&end(n)<=b
  const idOk=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(s)
  const maxEdit=1e12, historyLimit=60
  function parse(s){
    check(s?.format==='wind-1'&&s.meter==='4/4'&&s.steps===128&&s.division===4&&
      idOk(s.id)&&valid(s.version,1,maxEdit+historyLimit)&&valid(s.bpm,60,180)&&Array.isArray(s.notes)&&s.notes.length<=1408,'曲谱格式或速度无效')
    const ids=new Set(), occupied=new Set()
    // Array.map skips holes; validate each slot before it can enter editor history.
    const notes=Array.from({length:s.notes.length},(_,index)=>{
      const slot=Object.getOwnPropertyDescriptor(s.notes,index)
      check(slot?.value!==null&&typeof slot?.value==='object'&&!Array.isArray(slot.value),'音符列表缺项或格式无效')
      const {id,at,row,len,vol}=slot.value
      check(idOk(id)&&!ids.has(id)&&valid(row,0,10)&&valid(at,0,127)&&valid(len,1,16)&&at+len<=128&&valid(vol,1,100),'音符参数或编号无效')
      ids.add(id)
      for(let i=at;i<at+len;i++){
        const key=row*128+i
        check(!occupied.has(key),'同一行的音符不能重叠')
        occupied.add(key)
      }
      return {id,at,row,len,vol}
    })
    return {format:s.format,meter:s.meter,division:4,steps:128,id:s.id,version:s.version,bpm:s.bpm,notes}
  }
  function demo(){
    const notes=[]
    const add=(at,row,len,vol)=>notes.push({id:uid(),at,row,len,vol})
    const tune=[[5,3,2,1,2],[4,3,5,6,5],[3,2,1,0,1],[2,3,4,3,5],
      [5,3,2,1,0],[1,2,3,5,3],[4,3,2,4,6],[5,3,2,4,5]]
    tune.forEach((bar,k)=>{
      const t=k*16
      bar.forEach((r,i)=>add(t+[0,3,6,10,12][i],r,[3,2,4,2,4][i],[80,56,75,60,72][i]))
      for(const i of [0,2,4,6,8,10,12,14]) add(t+i,8,1,i%4?48:28)
      for(const i of [4,12]) add(t+i,9,1,55)
      for(const i of [0,7,10]) add(t+i,10,1,i?62:86)
    })
    return parse({id:uid(),format:'wind-1',meter:'4/4',division:4,steps:128,version:1,bpm:112,notes})
  }
  function checkScope({a,b,track}){
    check(valid(a,0,127)&&valid(b,a+1,128)&&['all','drums','melody'].includes(track),'范围无效')
  }
  function halfBarOffset(index,width,visible){
    return Math.min(index*width/4,Math.max(0,width-visible))
  }
  function editor(initial){
    return createEditor(parse(initial),{a:0,b:128,track:'all'},[])
  }
  // Checkpoint data is narrower than a UI snapshot. Never restore bindings or commands.
  function fields(value,keys){
    check(value!==null&&typeof value==='object'&&!Array.isArray(value)&&
      Reflect.ownKeys(value).length===keys.length&&keys.every(k=>{
        const d=Object.getOwnPropertyDescriptor(value,k)
        return d?.enumerable&&Object.hasOwn(d,'value')
      }),'恢复数据字段无效')
  }
  function list(value,limit){
    check(Array.isArray(value)&&value.length<=limit&&Reflect.ownKeys(value).length===value.length+1,'恢复列表无效')
    for(let i=0;i<value.length;i++){
      const d=Object.getOwnPropertyDescriptor(value,i)
      check(d?.enumerable&&Object.hasOwn(d,'value'),'恢复列表缺项')
    }
  }
  function checkedSong(s){
    fields(s,['format','meter','division','steps','id','version','bpm','notes'])
    list(s.notes,1408)
    for(let i=0;i<s.notes.length;i++)fields(s.notes[i],['id','at','row','len','vol'])
    return parse({...s,notes:Array.from({length:s.notes.length},(_,i)=>s.notes[i])})
  }
  function resume(saved){
    fields(saved,['song','selection','history'])
    fields(saved.selection,['a','b','track'])
    checkScope(saved.selection)
    list(saved.history,historyLimit)
    const song=checkedSong(saved.song), history=[]
    check(song.version+saved.history.length<=maxEdit+historyLimit,'撤销版本空间不足')
    let prior=0
    for(let i=0;i<saved.history.length;i++){
      const entry=checkedSong(saved.history[i])
      check(entry.id===song.id&&entry.version>prior&&entry.version<song.version&&entry.version<maxEdit,
        '历史作品或版本顺序无效')
      prior=entry.version
      history.push(entry)
    }
    return createEditor(song,{...saved.selection},history)
  }
  function createEditor(song,selection,history){
    const instance=uid(), receipts=new Map()
    let selectionRevision=0
    const checkpoint=()=>structuredClone({song,selection,history})
    function select({a,b,track}){
      checkScope({a,b,track})
      if(a!==selection.a||b!==selection.b||track!==selection.track){
        selection={a,b,track}
        selectionRevision++
      }
    }
    const read=()=>({...structuredClone(song),instance,selection:{...selection},selectionRevision})
    const log=[], sinceVersion=song.version
    function install(next,origin){
      const difference=(a,b)=>{
        const index=new Map(b.notes.map(n=>[n.id,n]))
        return a.notes.filter(n=>{
          const m=index.get(n.id)
          return !m||n.at!==m.at||n.row!==m.row||n.len!==m.len||n.vol!==m.vol
        })
      }
      log.push({version:next.version,origin,removed:difference(song,next),added:difference(next,song)})
      if(log.length>16)log.shift()
      song=next
    }
    function recent(r){
      const edits=[], visible=n=>n.at<r.b&&end(n)>r.a&&(r.track==='all'||group(n)===r.track)
      let remaining=64,truncated=song.version-sinceVersion>log.length
      for(let i=log.length-1;i>=0;i--){
        const entry=log[i],added=entry.added.filter(visible),removed=entry.removed.filter(visible)
        remaining-=added.length+removed.length
        if(remaining<0){truncated=true;break}
        if(added.length||removed.length)edits.unshift({...entry,added,removed})
      }
      return structuredClone({sinceVersion,priorUnavailable:sinceVersion>1,truncated,edits})
    }
    function commit(next,origin){
      check(song.version<maxEdit,'已达编辑版本上限，仍可撤销和保存')
      const parsed=parse({...next,version:song.version+1})
      history.push(song)
      if(history.length>historyLimit) history.shift()
      install(parsed,origin)
    }
    // Local edits and accepted proposals enter the same validator.
    function apply(p,scope,origin='manual'){
      check(idOk(p.request)&&p.instance===instance&&p.id===song.id,'作品已切换')
      const key=JSON.stringify(p), previous=receipts.get(p.request)
      if(previous){
        check(previous.key===key,'请求编号冲突')
        return previous.version
      }
      check(song.version===p.version,'版本已变，请重读曲谱')
      check(p.selectionRevision===selectionRevision,'选区已变，请重新生成提案')
      const {a,b,track}=scope
      checkScope(scope)
      const allowed=n=>inside(n,a,b)&&(track==='all'||track===group(n))
      const remove=new Set(p.remove)
      const old=song.notes.filter(n=>remove.has(n.id))
      check(Array.isArray(p.remove)&&old.length===p.remove.length&&old.every(allowed)&&Array.isArray(p.add)&&p.add.every(allowed),'越界或目标已失效')
      commit({...song,notes:song.notes.filter(n=>!remove.has(n.id)).concat(p.add)},origin)
      receipts.set(p.request,{key,version:song.version})
      return song.version
    }
    return {read,recent,select,apply,checkpoint,previewChanged(){selectionRevision++},
      canUndo:()=>history.length>0,tempo:(bpm,origin='manual')=>commit({...song,bpm},origin),
      undo(origin='manual'){
        if(!history.length)return
        install(parse({...history.at(-1),version:song.version+1}),origin)
        history.pop()
      }}
  }
  function proposal(s,remove,add){
    return {id:s.id,instance:s.instance,version:s.version,selectionRevision:s.selectionRevision,request:uid(),remove,add}
  }
  function copyBar(s,from=112,to=80,size=16){
    check(size===16&&[from,to].every(x=>valid(x,0,112)&&x%16===0)&&from!==to,'需要两个不同的完整小节')
    function drums(a){
      const ns=s.notes.filter(n=>group(n)==='drums'&&n.at<a+16&&end(n)>a)
      check(ns.every(n=>inside(n,a,a+16)),'有跨小节鼓点，未复制')
      return ns
    }
    return proposal(s,drums(to).map(n=>n.id),drums(from).map(n=>({...n,id:uid(),at:n.at+to-from})))
  }
  function variant(s,{a,b,track},mode){
    const ns=s.notes.filter(n=>inside(n,a,b)&&(track==='all'||group(n)===track))
    check(ns.length,'选段没有完整音符')
    const add=ns.map(n=>{
      if(mode==='A'){
        const limit=Math.min(b,...s.notes.filter(x=>x.row===n.row&&x.at>n.at).map(x=>x.at))
        return {...n,len:Math.min(limit-n.at,16,n.len+2),vol:Math.max(1,Math.round(n.vol*.75))}
      }
      return {...n,len:Math.max(1,n.len-1),vol:Math.min(100,n.at%4===0?95:Math.round(n.vol*.68))}
    })
    return proposal(s,ns.map(n=>n.id),add)
  }
  const frame=(s,i)=>Math.round(rate*15*i/s.bpm)
  function render(s,a=0,b=128,track='all'){
    const start=frame(s,a), data=new Float32Array(frame(s,b)-start)
    for(const n of s.notes){
      if((track!=='all'&&group(n)!==track)||n.at>=b||end(n)<=a)continue
      const offset=frame(s,n.at)-start, count=frame(s,end(n))-frame(s,n.at)
      let seed=173, last=0
      const hz=n.row<8?440*2**((pitches[n.row]-69)/12):0
      for(let j=0;j<count&&j+offset<data.length;j++){
        const t=j/rate, phase=2*Math.PI*hz*t
        seed=(Math.imul(seed,1664525)+1013904223)>>>0
        const noise=seed/2147483648-1
        let x
        if(n.row===8) x=(noise-last)*.32*Math.exp(-48*t)
        else if(n.row===9) x=(noise*.75+Math.sin(1160*t)*.38)*Math.exp(-21*t)
        else if(n.row===10) x=1.45*Math.sin(2*Math.PI*(53*t+2.2*(1-Math.exp(-34*t))))*Math.exp(-11*t)
        else x=(Math.sin(phase)+.25*Math.sin(2*phase)*Math.exp(-7*t)+.12*Math.sin(3*phase))*Math.exp(-2.7*t)
        last=noise
        if(j+offset>=0)data[j+offset]+=x*n.vol*.0046*Math.min(1,(j+1)/100,(count-j)/550)
      }
    }
    return data.map(x=>Math.tanh(x))
  }
  function wav(s){
    const samples=render(s), size=samples.length*2
    const bytes=new Uint8Array(44+size), view=new DataView(bytes.buffer)
    for(const [pos,str] of [[0,'RIFF'],[8,'WAVEfmt '],[36,'data']])bytes.set(new TextEncoder().encode(str),pos)
    for(const [pos,val] of [[4,size+36],[16,16],[24,rate],[28,rate*2],[40,size]])view.setUint32(pos,val,true)
    for(const [pos,val] of [[20,1],[22,1],[32,2],[34,16]])view.setUint16(pos,val,true)
    samples.forEach((x,i)=>view.setInt16(44+i*2,Math.round(x*32767),true))
    check(view.getUint32(40,true)===frame(s,128)*2&&samples.every((x,i)=>view.getInt16(44+i*2,true)===Math.round(x*32767)),'波形核验失败')
    return bytes
  }
  return {demo,editor,resume,parse,copyBar,proposal,variant,render,frame,wav,rate,group,halfBarOffset}
})()
if(typeof module!=='undefined') module.exports=Music
