// Copy only types the fixed editor owns. A wire receipt isn't a model context.
function check(ok){if(!ok)throw Error('编辑器回执与此操作不一致，请重新读取。')}
const int=(n,min,max)=>Number.isSafeInteger(n)&&n>=min&&n<=max
const isId=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(s)
function ids(items){
  check(Array.isArray(items)&&items.length<=1408&&[...items].every(isId)&&new Set(items).size===items.length)
  return [...items]
}
function scope({a,b,track}){
  check(int(a,0,127)&&int(b,a+1,128)&&['melody','drums','all'].includes(track))
  return {a,b,track}
}
function note({at,id,row,vol,len},r){
  check(isId(id)&&int(row,0,10)&&int(at,0,127)&&int(vol,1,100)&&int(len,1,16)&&at+len<=128)
  check(at<r.b&&at+len>r.a&&(r.track==='all'||(row>=8?'drums':'melody')===r.track))
  return {id,at,row,len,vol}
}
function list(values,fn){
  check(Array.isArray(values)&&values.length<=1408)
  return Array.from(values,fn)
}
function requestScope(input,selection){
  const first=input.from??input.to,last=input.to??input.from
  return scope({a:first===undefined?selection.a:16*(first-1),b:last===undefined?selection.b:16*last,track:input.track??selection.track})
}
function position(p){
  if(p===null)return null
  check(int(p.at,0,127)&&Number.isSafeInteger(p.sampledAt))
  return {at:p.at,sampledAt:p.sampledAt}
}
const sameScope=(x,y)=>x.a===y.a&&x.b===y.b&&x.track===y.track
const sameSound=(x,y)=>x.at===y.at&&x.row===y.row&&x.len===y.len&&x.vol===y.vol
const inside=(n,r)=>n.at>=r.a&&n.at+n.len<=r.b
export const covers=(x,y)=>x.a<=y.a&&x.b>=y.b&&(x.track==='all'||x.track===y.track)
const matches=(n,r)=>n.at<r.b&&n.at+n.len>r.a&&(r.track==='all'||(n.row>=8?'drums':'melody')===r.track)
function validateNotes(notes){
  ids(notes.map(n=>n.id))
  const occupied=new Set()
  for(const n of notes)for(let i=n.at;i<n.at+n.len;i++){
    const cell=n.row*128+i
    check(!occupied.has(cell))
    occupied.add(cell)
  }
}
function transition(x,b,r){
  const write=['copy','patch','tempo','undo','adopt'].includes(x.op)
  const candidate=b.mode!=='original'
  if(write){
    check(candidate===(x.op==='adopt'))
    check(x.op==='undo'?b.canUndo:r.canUndo)
  }else check(b.canUndo===r.canUndo)
  const target=x.op==='copy'?scope({a:16*(x.to-1),b:16*x.to,track:'drums'}):
    x.op==='select'?scope(x):b.selection
  const reset=write||x.op==='select'||x.op==='variant'
  const mode=x.op==='variant'?x.mode:reset?'original':b.mode
  const revision=b.selectionRevision+Number(!sameScope(target,b.selection))+
    Number(reset&&candidate)+Number(x.op==='variant'&&mode!=='original')+Number(x.op==='stop')
  check(r.version===b.version+Number(write)&&r.selectionRevision===revision&&sameScope(r.selection,target))
  if(x.op==='loop'||x.op==='export'){
    check(r.mode===mode&&r.bpm===b.bpm)
    if(x.op==='loop')check(r.looping===x.enabled)
    return
  }
  check(r.mode===mode&&r.playing===(x.op==='listen'||x.op==='variant'))
  if(x.op!=='undo')check(r.bpm===(x.op==='tempo'?x.bpm:b.bpm))
}
function changes(x,b,r,target){
  const known=new Map(b.notes.map(n=>[n.id,n]))
  validateNotes(r.added)
  check(r.added.every(n=>inside(n,target)&&!known.has(n.id)))
  for(const id of r.removed){
    const n=known.get(id)
    check(n?matches(n,target)&&inside(n,target):!covers(b.range,target))
  }
  if(x.op==='patch'){
    check(x.add.length+x.remove.length>0&&r.removed.length===x.remove.length&&r.added.length===x.add.length)
    check(r.removed.every((id,i)=>id===x.remove[i])&&r.added.every((n,i)=>sameSound(n,x.add[i])))
  }else{
    check(x.track==='drums'&&int(x.from,1,8)&&int(x.to,1,8)&&x.from!==x.to)
    const source={a:16*(x.from-1),b:16*x.from,track:'drums'}
    const originals=b.notes.filter(n=>matches(n,source))
    const replaced=b.notes.filter(n=>matches(n,target))
    check(replaced.every(n=>r.removed.includes(n.id)))
    const shifted=r.added.map(n=>({...n,at:n.at+source.a-target.a}))
    check(originals.every(n=>shifted.some(m=>sameSound(n,m))))
    check(shifted.every(n=>!matches(n,b.range)||originals.some(m=>sameSound(n,m))))
  }
  validateNotes([...b.notes.filter(n=>!r.removed.includes(n.id)),...r.added])
}
function adoption(b,r){
  check(r.adopted===b.mode)
  const {selection:s}=b
  const changed=new Map(), preserved=new Map()
  for(const {before,after} of r.changed){
    check(before.id===after.id&&before.at===after.at&&before.row===after.row&&!sameSound(before,after))
    check(inside(before,s)&&inside(after,s)&&!changed.has(before.id))
    changed.set(before.id,{before,after})
  }
  for(const n of r.preserved){
    check(!inside(n,s)&&!preserved.has(n.id)&&!changed.has(n.id))
    preserved.set(n.id,n)
  }
  check(covers(b.range,s))
  const preview=new Map(b.previewNotes.map(n=>[n.id,n]))
  for(const n of b.notes.filter(n=>matches(n,s))){
    const after=preview.get(n.id)
    check(after)
    if(!inside(n,s)){
      check(sameSound(n,after)&&sameSound(n,preserved.get(n.id)))
      preserved.delete(n.id)
    }else if(!sameSound(n,after)){
      const pair=changed.get(n.id)
      check(pair&&sameSound(n,pair.before)&&sameSound(after,pair.after))
      changed.delete(n.id)
    }
  }
  check(!changed.size&&!preserved.size)
}
export function project(input,record,before){
  const {version,selectionRevision,bpm,mode,playing,looping,canUndo}=record
  check(int(bpm,60,180)&&['original','A','B'].includes(mode)&&[playing,looping,canUndo].every(v=>typeof v==='boolean'))
  const selection=scope(record.selection)
  const result={ok:true,version,selectionRevision,bpm,mode,playing,looping,canUndo,selection,playhead:position(record.playhead)}
  check(playing===(result.playhead!==null))
  if(result.playhead)check(int(result.playhead.at,selection.a,selection.b-1))
  if(input.op!=='read')transition(input,before,result)
  if(input.op==='read'){
    const r=requestScope(input,selection)
    check(record.range.a===r.a&&record.range.b===r.b&&record.range.track===r.track)
    const notes=list(record.notes,n=>note(n,r))
    check(record.selected===null||notes.some(n=>n.id===record.selected))
    const crossing={left:notes.filter(n=>n.at<r.a).map(n=>n.id),right:notes.filter(n=>n.at+n.len>r.b).map(n=>n.id)}
    Object.assign(result,{range:r,notes,crossing,selected:record.selected})
    check((record.previewNotes!==undefined)===(mode!=='original'))
    if(record.previewNotes!==undefined)result.previewNotes=list(record.previewNotes,n=>note(n,r))
    for(const ns of [notes,result.previewNotes??[]]){
      validateNotes(ns)
    }
  }
  if(input.op==='copy'||input.op==='patch'){
    let r
    if(input.op==='copy'){
      check(input.from===record.from&&input.to===record.to)
      Object.assign(result,{from:input.from,to:input.to})
      r=scope({a:16*(input.to-1),b:16*input.to,track:'drums'})
    }else r=scope(input)
    result.added=list(record.added,n=>note(n,r))
    check(result.added.every(n=>n.at>=r.a&&n.at+n.len<=r.b))
    result.removed=ids(record.removed)
    changes(input,before,result,r)
  }
  if(input.op==='adopt'){
    check(['A','B'].includes(record.adopted))
    result.adopted=record.adopted
    result.changed=list(record.changed,n=>({before:note(n.before,selection),after:note(n.after,selection)}))
    result.preserved=list(record.preserved,n=>note(n,selection))
    adoption(before,result)
  }
  if(input.op==='export'){
    check(['json','wav','zip'].includes(input.format)&&record.filename==='score-v'+version+'.'+input.format)
    Object.assign(result,{filename:record.filename,seconds:1920/bpm,downloadRequested:true})
  }
  return result
}
