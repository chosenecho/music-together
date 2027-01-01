import test from 'node:test'
import assert from 'node:assert/strict'
import A from '../editor/analysis.js'
import {MusicHub} from '../hub.mjs'
import {projectStudio} from '../projection.mjs'

const pcm=(...values)=>Float32Array.from(values)
const tone=pcm(0,1,0,-1)
const meters=A.measure(tone,tone)
const block=A.block(tone,tone,3,12004)
const secret='private/voice.wav'
const track={id:secret,name:secret,voice:'pluck',mute:false,solo:true,notes:[{id:secret}],automation:[]}
const project={format:'studio-1',id:secret,bars:32,bpm:120.5,version:3,
  tracks:[track,{...track,id:'two',sample:{data:[0.1234567],name:secret}}]}
const inspect=()=>A.inspect(project,secret,block)
const args={op:'studioRead'}

test('A 本地双声道峰值、均方根、同反相与无信号',()=>{
  assert.deepEqual(meters,{rate:48000,frames:4,peak:1,rms:Math.SQRT1_2,correlation:1})
  assert.equal(A.measure(tone,tone.map(x=>-x)).correlation,-1)
  assert.equal(A.measure(tone,pcm(1,0,-1,0)).correlation,0)
  assert.deepEqual(A.measure(new Float32Array(4),tone,44100),
    {rate:44100,frames:4,peak:1,rms:.5,correlation:null})
  assert.deepEqual(A.measure(pcm(0),pcm(0)),{rate:48000,frames:1,peak:0,rms:0,correlation:null})
  assert.equal(A.measure(pcm(-2),pcm(0)).peak,2)
  assert.deepEqual(tone,pcm(0,1,0,-1))
})
test('A 拒绝空、错位、非有限音频和无效采样率',()=>{
  for(const input of [[[],[]],[pcm(),pcm()],[tone,pcm(0)],[pcm(NaN),pcm(0)],[pcm(1),pcm(Infinity)],
    [tone,tone,0],[tone,tone,12.3],[tone,tone,'48000']])
    assert.throws(()=>A.measure(...input),/invalidAnalysis/)
})
test('A 工程摘要只含固定字段，未测量和静音分开',()=>{
  const original=structuredClone(project)
  const summary=A.inspect(project,'two',{...block,data:secret})
  assert.deepEqual(summary,{ok:true,format:'studio-1',version:3,bpm:120.5,bars:32,activeTrack:2,
    tracks:['pluck','sample'].map(voice=>({voice,notes:1,cutoffPoints:0,mute:false,solo:true})),
    measurement:block,audioHeard:false,readOnly:true})
  assert.deepEqual(projectStudio(summary),summary)
  const empty=projectStudio(A.inspect(project,'gone',null))
  assert.equal(empty.activeTrack,null)
  assert.equal(empty.measurement,null)
  assert.throws(()=>A.inspect(project,secret,{...block,peak:secret}))
  assert.throws(()=>A.inspect({...project,tracks:[{...track,voice:secret}]}))
  assert.deepEqual(project,original)
})
test('A 服务端拒绝伪造状态、超限轨道和异常测量',()=>{
  const valid=inspect(),t=valid.tracks[0]
  for(const patch of [{ok:false},{format:'wind-1'},{version:1.5},{bars:129},{bpm:59},{activeTrack:3},
    {readOnly:false},{audioHeard:true},{tracks:[]},{tracks:Array(9).fill(t)},{tracks:[null]},
    {tracks:[t,{...t,notes:4096}]},{tracks:[{...t,cutoffPoints:514}]},{tracks:[{...t,voice:secret}]},
    {tracks:[{...t,mute:'false'}]},{measurement:undefined}])
    assert.throws(()=>projectStudio({...valid,...patch}))
  for(const patch of [{version:2},{startFrame:-1},{endFrame:12005},{point:secret},{rate:44100},
    {peakAlgorithm:secret},{levelUnit:secret},{rmsAlgorithm:secret},{correlationAlgorithm:secret},
    {startFrame:99999999,endFrame:100000003},{frames:-1},{frames:48000*601},{rate:0},{peak:Infinity},{rms:2},
    {peak:secret},{rms:NaN},{correlation:-2},{correlation:secret}])
    assert.throws(()=>projectStudio({...valid,measurement:{...block,...patch}}))
})

async function channel(t){
  const hub=new MusicHub({timeoutMs:500,pollMs:100})
  t.after(()=>hub.dispose())
  const send=(kind,data)=>hub.exchange({kind,session:'s',owner:'owner',...data})
  await send('join')
  async function dispatch(){
    const {id}=await send('poll')
    assert.ok(id)
    assert.ok((await send('claim',{id})).ok)
    assert.deepEqual((await send('dispatch',{id})).input,args)
    return id
  }
  return {hub,send,dispatch}
}
test('A studioRead 无参数、分会话、双重投影且不签发写凭据',async t=>{
  const {hub,send,dispatch}=await channel(t)
  for(const patch of [{view:'old'},{track:'all'},{bpm:120},{add:[]},{other:null},{op:'studioWrite'}])
    assert.equal((await hub.execute('s',{...args,...patch})).ok,false)
  assert.equal((await hub.execute('other',args)).ok,false)
  const pending=hub.execute('s',args),id=await dispatch()
  const result=inspect()
  result.view=secret
  result.tracks[0].name=secret
  result.measurement.data=[0.1234567]
  assert.ok((await send('answer',{owner:'other',id,result})).closed)
  assert.ok((await send('answer',{id,result})).ok)
  assert.deepEqual(await pending,inspect())
  assert.equal(hub.entries.get('s').views.size,0)
  assert.equal((await hub.execute('s',{op:'undo',view:secret})).ok,false)
})
test('A 拒绝旧谱回执、私有错误和取消后的迟到结果',async t=>{
  const {hub,send,dispatch}=await channel(t)
  for(const result of [{ok:true,instance:secret,version:1,selectionRevision:0},{ok:false,error:secret},null]){
    const pending=hub.execute('s',args),id=await dispatch()
    await send('answer',{id,result})
    const reply=await pending
    assert.equal(reply.ok,false)
    assert.ok(!JSON.stringify(reply).includes(secret))
  }
  const controller=new AbortController()
  const pending=hub.execute('s',args,{signal:controller.signal}),id=await dispatch()
  controller.abort()
  assert.equal((await pending).ok,false)
  assert.equal((await send('answer',{id,result:inspect()})).ok,false)
})
