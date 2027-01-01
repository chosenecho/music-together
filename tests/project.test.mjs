import test from 'node:test'
import assert from 'node:assert/strict'
import P from '../editor/project.js'

function score(notes=[]){
  return {format:'wind-1',meter:'4/4',steps:128,division:4,id:'wind',version:17,bpm:89,notes}
}
const note=(id,at=0,len=1,pitch=60)=>({id,at,len,pitch,vol:75})
const old=(at,len)=>({id:'n'+at,at,len,row:4,vol:68})

test('studio migration preserves all wind-1 cells, velocities and per-track order without changing the original',()=>{
  const pitches=[72,69,67,64,62,60,57,55,42,38,36]
  const s=score(Array.from({length:1408},(_,i)=>({
    id:'n'+i,at:i%128,row:Math.floor(i/128),len:1,vol:i%100+1
  })).reverse())
  for(const bpm of [89,137]){
    s.bpm=bpm
    const before=structuredClone(s)
    const p=P.fromScore(s)
    assert.notEqual(p.id,s.id)
    assert.deepEqual([p.version,p.bars,p.bpm,...p.tracks.map(t=>t.voice)],[1,8,bpm,'piano','drums'])
    for(const [i,t] of p.tracks.entries()){
      assert.deepEqual(t.notes,s.notes.filter(n=>Number(n.row>=8)===i)
        .map(({row,...n})=>({...n,pitch:pitches[row]})))
    }
    p.tracks[0].notes[0].pitch=0
    assert.deepEqual(s,before)
  }
  assert.equal(P.fromScore(score([old(112,16)])).tracks[0].notes[0].len,16)
  for(const bad of [score([old(1,4),old(3,1)]),score([old(127,2)]),score([old(0,17)]),
    {...s,steps:64},{...s,bpm:100.5},{...s,notes:Array(1409)}]) assert.throws(()=>P.fromScore(bad))
})

test('studio checkpoint reopens at last complete revision and failed transactions leave redo intact',()=>{
  const p=P.fromScore(score([old(4,2)]))
  const c=P.create(p)
  p.tracks.length=0
  let escaped
  const result=c.edit(d=>{
    escaped=d
    d.tracks[0].sample={rate:48000,root:60,data:[-.25,0,1]}
    d.tracks[1].automation=[{at:128,value:500},{at:0,value:12000}]
  })
  escaped.tracks[0].sample.data[0]=1
  result.tracks.length=0
  const snapshot=c.read()
  assert.equal(snapshot.tracks[0].sample.data[0],-.25)
  assert.equal(snapshot.tracks[1].automation[0].at,0)
  assert.equal(snapshot.version,2)
  assert.equal(c.undo().version,3)
  const before=c.read()
  for(const mutate of [
    d=>{d.tracks[1].notes.push(note('n4',0,1,36))},
    d=>{d.tracks[1].id=d.tracks[0].id},
    d=>{d.tracks[0].notes[0].len=128},
    d=>{d.version++},d=>{d.id='other'},d=>{d.bpm=95;throw Error('abort')},
    ()=>c.redo(),()=>c.edit(()=>{}),async d=>{d.bpm=90}
  ]){
    assert.throws(()=>c.edit(mutate))
    assert.deepEqual(c.read(),before)
    assert.ok(c.canRedo()&&!c.canUndo())
  }
  assert.deepEqual(c.redo(),{...snapshot,version:4})
  const saved=JSON.stringify(c.read())
  assert.throws(()=>JSON.parse(saved.slice(0,-1)))
  assert.throws(()=>P.create({...snapshot,format:'studio-2'}))
  const reopened=P.create(JSON.parse(saved))
  assert.deepEqual(reopened.read(),c.read())
  assert.equal(reopened.canUndo(),false)
  assert.equal(reopened.edit(d=>d.bpm++).version,5)
  c.undo()
  c.edit(d=>d.bars++)
  assert.equal(c.canRedo(),false)
  assert.equal(c.read().version,6)
  const full=P.create({...snapshot,version:Number.MAX_SAFE_INTEGER})
  assert.throws(()=>full.edit(d=>d.bpm++),/versionLimit/)
})

test('studio rejects non-JSON fields, sparse arrays, accessors and oversize projects',()=>{
  const p=P.fromScore(score())
  const t=p.tracks[0]
  let read=false
  const sparse=Array(1)
  const getter=Object.defineProperty([],0,{enumerable:true,get(){read=true;return note('a')}})
  for(const notes of [sparse,getter,Array(1e8),[note('a',.5)],[note('b',0,0)],
    [note('c',0,1,128)],[{...note('d'),vol:NaN}],[{...note('e'),path:'x'}]]){
    assert.throws(()=>P.parse({...p,tracks:[{...t,notes}]}))
  }
  assert.equal(read,false)
  for(const patch of [{voice:'other'},{pan:2},{volume:Infinity},{solo:1},{release:0},
    {automation:[{at:0,value:100},{at:0,value:200}]},{automation:[{at:129,value:200}]},
    {notes:[note('x')],voice:'drums'}]) assert.throws(()=>P.parse({...p,tracks:[{...t,...patch}]}))
  assert.throws(()=>P.parse({...p,tracks:Array(9)}),/projectLimit/)
  assert.throws(()=>P.parse({...p,extra:null}))
  t.notes=Array.from({length:4096},(_,i)=>note(String(i),i%128,1,Math.floor(i/128)))
  assert.equal(P.parse(p).tracks[0].notes.length,4096)
  p.tracks[1].notes.push(note('kick',0,1,36))
  assert.throws(()=>P.parse(p),/projectLimit/)
})

test('studio sample budgets apply per track and across tracks with independent data',()=>{
  const p=P.fromScore(score())
  const sample={rate:48000,root:60,data:Array(96000).fill(-1)}
  for(const t of p.tracks)t.sample=sample
  const clean=P.validate(p)
  clean.tracks[0].sample.data[0]=1
  assert.equal(clean.tracks[1].sample.data[0],-1)
  assert.equal(sample.data[0],-1)
  p.tracks.push({...P.track('lead'),sample:{...sample,data:[1]}})
  assert.throws(()=>P.parse(p),/projectLimit/)
  p.tracks.length=1
  for(const patch of [{root:61},{rate:44100},...[[],Array(96001),Array(2),[Infinity],[1.01],[-1.1],['0']].map(data=>({data}))]){
    p.tracks[0].sample={...sample,...patch}
    assert.throws(()=>P.parse(p))
  }
})

test('studio blank and 32-bar arrangements are independent, extensible and have two distinct refrains',()=>{
  const blank=P.empty()
  assert.equal(P.parse(blank).tracks[0].notes.length,0)
  assert.notEqual(blank.id,P.empty().id)
  const p=P.demo()
  assert.equal(p.bars,32)
  assert.deepEqual(p.tracks.map(t=>t.voice),['pluck','pad','bass','drums'])
  const section=(t,start,end)=>t.notes.filter(n=>n.at>=start*16&&n.at<end*16)
  for(const t of p.tracks){
    assert.ok(section(t,10,18).length&&section(t,22,30).length)
    const ends=new Map()
    for(const n of t.notes.slice().sort((a,b)=>a.at-b.at)){
      assert.ok(n.at>=(ends.get(n.pitch)??0))
      ends.set(n.pitch,n.at+n.len)
    }
  }
  const [lead,pad,,kit]=p.tracks
  assert.equal(section(kit,0,2).length,0)
  assert.ok(section(kit,18,22).length<section(kit,10,14).length)
  assert.equal(section(kit,30,32).length,0)
  assert.ok(section(lead,22,30).length>section(lead,10,18).length)
  assert.ok(section(lead,31,32).length)
  assert.equal(pad.automation.at(-1).at,512)
  const c=P.create(p)
  c.edit(d=>{d.bars=36;d.tracks.push(P.track('lead','Solo'))})
  c.edit(d=>P.copyBars(d,lead.id,10,32,4))
  assert.equal(c.read().tracks.length,5)
  assert.equal(section(c.read().tracks[0],32,36).length,section(lead,10,14).length)
})

test('studio copying replaces only destination notes, including internal ties, as one undoable edit',()=>{
  const p=P.empty()
  const t=p.tracks[0]
  t.notes=[note('a',0,16),note('b',15,17,62),note('c',32),note('d',63),note('e',64)]
  t.automation=[{at:1,value:800},{at:33,value:700}]
  const other=P.track('bass')
  other.notes=[note('z',31,3)]
  p.tracks.push(other)
  const c=P.create(p)
  const after=c.edit(d=>P.copyBars(d,t.id,0,2,2))
  assert.deepEqual(after.tracks[1],other)
  assert.deepEqual(after.tracks[0].automation,t.automation)
  const notes=after.tracks[0].notes
  assert.deepEqual(notes.map(n=>n.at),[0,15,32,47,64])
  for(const i of [0,1]){
    assert.ok(!t.notes.some(n=>n.id===notes[i+2].id))
    assert.deepEqual(notes[i+2],{...notes[i],id:notes[i+2].id,at:notes[i].at+32})
  }
  c.edit(d=>d.tracks[0].notes[2].pitch++)
  assert.equal(c.read().tracks[0].notes[0].pitch,60)
  assert.deepEqual(c.undo(),{...after,version:4})
  assert.deepEqual(c.undo(),{...p,version:5})
})

test('studio rejects crossings at all four edges, overlapping ranges and excess copies without partial changes',()=>{
  const p=P.empty()
  const t=p.tracks[0]
  for(const at of [15,31,47,63]){
    t.notes=[note('a',20),note('b',at,2)]
    const before=structuredClone(p)
    assert.throws(()=>P.copyBars(p,t.id,1,3,1),/crossingNote/)
    assert.deepEqual(p,before)
  }
  for(const args of [[0,1,2],[-1,2,1],[1,8,1],[.5,1,1],[1,2,0],[1,1,1]])
    assert.throws(()=>P.copyBars(p,t.id,...args),/barRange/)
  assert.throws(()=>P.copyBars(p,'gone',1,3,1),/missingTrack/)
  t.notes=[]
  assert.throws(()=>P.copyBars(p,t.id,0,1,1),/emptySource/)
  t.notes=Array.from({length:4096},(_,i)=>note(String(i),i%32,1,Math.floor(i/32)))
  const before=structuredClone(p)
  assert.throws(()=>P.copyBars(p,t.id,0,2,2),/projectLimit/)
  assert.deepEqual(p,before)
})

test('studio migration accepts legacy editor reads and drops transient editor bindings',()=>{
  const s={...score([old(0,3)]),instance:'old',selection:{a:0,b:128,track:'all'},selectionRevision:7}
  const p=P.fromScore(s)
  assert.deepEqual(Object.keys(p).sort(),['bars','bpm','format','id','tracks','version'])
  assert.equal(p.tracks[0].notes[0].pitch,62)
  assert.equal(s.selectionRevision,7)
})

test('studio mixer history isolates sample edits across reorder, undo, redo and the history limit',()=>{
  const p=P.fromScore(score())
  p.tracks[0].sample={rate:48000,root:60,data:[.25,-.5]}
  const c=P.create(p)
  c.edit(d=>d.tracks.reverse())
  c.edit(d=>d.tracks[1].sample.data[0]=.75)
  assert.equal(c.undo().tracks[1].sample.data[0],.25)
  assert.equal(c.undo().tracks[0].sample.data[0],.25)
  c.redo()
  assert.equal(c.redo().tracks[1].sample.data[0],.75)
  for(let i=0;i<33;i++) c.edit(d=>d.tracks[1].pan=i/40)
  for(let i=0;i<32;i++) assert.equal(c.undo().tracks[1].sample.data[0],.75)
  assert.equal(c.canUndo(),false)
  assert.equal(c.undo(),false)
})

test('studio optional mixer fields preserve absence, numeric endpoints and history',()=>{
  const p=P.empty(),t=p.tracks[0]
  const ranges={lfoRate:[.1,12],lfoDepth:[0,1],lowGain:[-12,12],compression:[0,1]}
  const c=P.create(p)
  for(const [key,[lo,hi]] of Object.entries(ranges)){
    assert.ok(!Object.hasOwn(c.read().tracks[0],key))
    for(const value of [lo,hi,(lo+hi)/2]){
      const changed=c.edit(d=>{d.tracks[0][key]=value})
      assert.deepEqual(P.parse(JSON.parse(JSON.stringify(changed))).tracks[0],{...t,[key]:value})
      assert.deepEqual(c.undo().tracks[0],t)
    }
    for(const value of [lo-.01,hi+.01,NaN,Infinity,null,undefined,String(lo)])
      assert.throws(()=>c.edit(d=>{d.tracks[0][key]=value}),/invalidProject/)
  }
  assert.throws(()=>c.edit(d=>{d.tracks[0].lfoSpeed=2}),/invalidProject/)
})

test('studio drum samples take all MIDI pitches until detached',()=>{
  const p=P.empty(),t=p.tracks[0]
  t.voice='drums'
  t.sample={rate:48000,root:60,data:[.25]}
  t.notes=Array.from({length:128},(_,i)=>note(String(i),i,1,i))
  const c=P.create(p)
  for(const pitch of [-1,128,36.5])
    assert.throws(()=>c.edit(d=>{d.tracks[0].notes[0].pitch=pitch}),/invalidProject/)
  assert.throws(()=>c.edit(d=>{delete d.tracks[0].sample}),/invalidDrum/)
  assert.deepEqual(c.read(),p)
  c.edit(d=>{
    delete d.tracks[0].sample
    d.tracks[0].notes=t.notes.filter(n=>[36,38,42].includes(n.pitch))
  })
  assert.throws(()=>c.edit(d=>{d.tracks[0].notes[0].pitch=60}),/invalidDrum/)
  assert.deepEqual(c.undo().tracks[0],t)
})

test('studio UTF-8 snapshot limit includes JSON escaping and the committed revision',()=>{
  const bytes=p=>Buffer.byteLength(JSON.stringify(p))
  const limit=8*1024*1024-1024
  const p=P.empty()
  p.version=8
  p.bars=128
  while(p.tracks.length<8)p.tracks.push(P.track())
  for(const t of p.tracks.slice(0,2))
    t.sample={rate:48000,root:60,data:Array(96000).fill(-0.0000012345678901234567)}
  for(const t of p.tracks)t.automation=Array.from({length:2049},(_,at)=>({at,value:100}))
  const t=p.tracks[0]
  t.name='乐'.repeat(100)
  t.notes=Array.from({length:4096},(_,i)=>note(String(i).padStart(128,'\ud800')))
  assert.ok(bytes(p)>8*1024*1024)
  assert.throws(()=>P.validate(p),/projectLimit/)
  // Remove escaped surrogates in six-byte steps and fill the difference with ASCII.
  const excess=bytes(p)-limit
  let units=Math.ceil(excess/6)
  for(const n of t.notes){
    const cut=Math.min(units,120)
    n.id=n.id.slice(cut)
    units-=cut
    if(!units)break
  }
  t.name+='x'.repeat((6-excess%6)%6)
  assert.equal(bytes(p),limit)
  const c=P.create(p)
  t.name+='x'
  assert.ok(JSON.stringify(p).length<limit)
  assert.throws(()=>P.parse(p),/projectLimit/)
  assert.throws(()=>c.edit(d=>{d.tracks[0].name=t.name}),/projectLimit/)
  assert.equal(c.canUndo(),false)
  assert.equal(c.edit(()=>{}).version,9)
  assert.throws(()=>c.edit(()=>{}),/projectLimit/)
  assert.throws(()=>c.undo(),/projectLimit/)
  assert.equal(c.read().version,9)
  assert.ok(c.canUndo()&&!c.canRedo())

  t.name=t.name.slice(0,-1)
  const r=P.create({...p,version:7,tracks:[P.track()]})
  r.edit(d=>{d.tracks=p.tracks})
  const before=r.undo()
  assert.throws(()=>r.redo(),/projectLimit/)
  assert.deepEqual(r.read(),before)
  assert.ok(r.canRedo()&&!r.canUndo())
})
