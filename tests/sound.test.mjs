import test from 'node:test'
import assert from 'node:assert/strict'
import S from '../editor/sound.js'

const note={id:'n',at:0,len:4,pitch:60,vol:90}
const track={id:'a',name:'A',voice:'piano',volume:.7,pan:0,mute:false,solo:false,
  attack:.003,release:.15,cutoff:12000,resonance:.2,delay:0,reverb:0,drive:0,
  automation:[],notes:[note]}
function project(...patches){
  return {format:'studio-1',id:'p',version:1,bars:1,bpm:120,
    tracks:patches.map(p=>({...structuredClone(track),...p}))}
}
function render(engine,size,block=size){
  const l=new Float32Array(size),r=new Float32Array(size)
  for(let i=0;i<size;i+=block) engine.process(l.subarray(i,i+block),r.subarray(i,i+block))
  return [l,r]
}
const mono=(patch,size=12000)=>render(S.create(project(patch)),size)[0]
const energy=a=>a.reduce((sum,x)=>sum+x*x,0)
const first=a=>a.findIndex(x=>x!==0)
const sample={rate:48000,root:60,data:[1,...Array(255).fill(0)]}

test('S 绝对帧取整、采样根音与移调、工程快照隔离',()=>{
  const p=project({sample:structuredClone(sample),notes:[{...note,at:1}]})
  assert.equal(S.frames(p),96000)
  const engine=S.create(p)
  p.tracks[0].sample.data[0]=0
  p.tracks[0].notes[0].at=0
  assert.equal(first(render(engine,8000)[0]),6000)
  assert.equal(energy(render(S.create(p),8000)[0]),0)
  const shifted={...sample,data:Array(80).fill(0).concat(sample.data)}
  assert.equal(first(mono({sample:shifted})),80)
  assert.equal(first(mono({sample:shifted,notes:[{...note,pitch:72}]})),40)
  p.bpm=137
  p.bars=128
  assert.equal(S.frames(p),Math.round(2048*720000/137))
  assert.equal(first(render(S.create(project({notes:[{...note,at:1}]})),6100)[0]),6001)
})

test('S 六音色和鼓组的波形不只是电平变化，力度、起音和释放可测',()=>{
  const sounds=['piano','pluck','bass','pad','lead','drums'].map(voice=>mono({voice,notes:[{...note,pitch:36}]}))
  for(const pitch of [38,42]) sounds.push(mono({voice:'drums',notes:[{...note,pitch}]}))
  for(const [i,a] of sounds.entries()){
    assert.ok(energy(a)>0.1)
    for(const b of sounds.slice(0,i)){
      const correlation=a.reduce((sum,x,j)=>sum+x*b[j],0)/Math.sqrt(energy(a)*energy(b))
      assert.ok(Math.abs(correlation)<.995, String(correlation))
    }
  }
  assert.ok(energy(mono({attack:1}))<energy(mono({}))/10)
  assert.ok(energy(mono({notes:[{...note,vol:12}]}))<energy(mono({}))/10)
  const late=release=>energy(mono({release,notes:[{...note,len:1}]}).subarray(8500))
  assert.ok(late(.5)>1 && late(.02)<1e-10)
})

test('S 分块、独立实例、混响、鼓噪声及手动接管曲线逐帧可复现',()=>{
  const p=project({pan:-.7,delay:.8,reverb:.7,drive:.6,automation:[{at:0,value:100},{at:12,value:16000}]},
    {id:'b',pan:.8,voice:'drums',notes:[{...note,pitch:38}],reverb:.8})
  const a=S.create(p), b=S.create(p), reference=S.create(p)
  const before=render(a,8192,128)
  assert.deepEqual(before,render(b,8192))
  assert.deepEqual(before,render(reference,8192))
  for(const e of [a,b]) e.set('a','cutoff',12000)
  const after=render(a,96000,317)
  assert.deepEqual(after,render(b,96000))
  assert.notDeepEqual(after[0],render(reference,96000)[0])
  assert.notDeepEqual(after[0],after[1])
  assert.equal(a.position(),104192)
  assert.equal(p.tracks[0].cutoff,12000)
  assert.equal(p.tracks[0].automation.length,2)
})

test('S 自动化按 Hz 插值，低通、共振、失真与节拍延迟及空间返回生效',()=>{
  const bright={voice:'lead',notes:[{...note,pitch:96}]}
  const open=mono(bright),closed=mono({...bright,cutoff:100})
  assert.ok(energy(closed)<energy(open)*.001)
  const curve=mono({...bright,automation:[{at:0,value:100},{at:2,value:12000}]})
  assert.ok(energy(curve.subarray(0,500))<energy(curve.subarray(11000))*.1)
  assert.ok(energy(curve.subarray(5000,6000))>1)
  for(const change of [{drive:1},{resonance:1}]) assert.notDeepEqual(mono({...bright,...change}),open)
  const dry=mono({sample},19000)
  const difference=patch=>mono({sample,...patch},19000).findIndex((x,i)=>x!==dry[i])
  assert.equal(difference({delay:1}),18000)
  assert.equal(difference({reverb:1}),1493)
  const [l,r]=render(S.create(project({sample,reverb:1,pan:-1})),6000)
  assert.equal(first(l),0)
  assert.ok(first(r)>1493)
})

test('S 平滑推子、独听静音优先级、音色切换与错误原子性',()=>{
  const p=project({pan:-1,solo:true},{id:'b',pan:1})
  const e=S.create(p)
  let [l,r]=render(e,1000)
  assert.ok(energy(l)>0 && energy(r)===0)
  for(const args of [['a','pan',NaN],['a','constructor',1],['b','voice','other'],['z','volume',0]]){
    assert.throws(()=>e.set(...args),{code:'soundParameter'})
  }
  assert.throws(()=>e.process(l,l),{code:'soundBuffer'})
  assert.throws(()=>e.process(l,r.subarray(1)),{code:'soundBuffer'})
  assert.equal(e.position(),1000)
  e.set('a','mute',true)
  ;[l,r]=render(e,1000)
  assert.ok(energy(l.subarray(0,230))>0)
  assert.equal(energy(l.subarray(240))+energy(r),0)
  e.set('a','solo',false)
  ;[l,r]=render(e,1000)
  assert.ok(energy(r)>0 && energy(l)===0)
  const v=S.create(project({}))
  v.set('a','voice','lead')
  assert.deepEqual(render(v,12000)[0],mono({voice:'lead'}))
})

test('S WAV 回读整曲忽略临时独听、保留静音，逐帧匹配立体声 PCM16 与有限尾音',()=>{
  const p=project({pan:-1,solo:true,notes:[{...note,at:15,len:1}],reverb:.6},
    {id:'b',pan:1,delay:.7},{id:'c',mute:true})
  const bytes=S.wav(p), view=new DataView(bytes.buffer)
  assert.ok(bytes instanceof Uint8Array)
  assert.equal(Buffer.from(bytes).toString('ascii',0,4),'RIFF')
  assert.equal(view.getUint32(4,true),bytes.length-8)
  assert.equal(view.getUint16(20,true),1)
  assert.equal(view.getUint16(22,true),2)
  assert.equal(view.getUint32(24,true),48000)
  assert.equal(view.getUint16(34,true),16)
  assert.equal(view.getUint32(40,true),bytes.length-44)
  assert.equal(bytes.length,44+4*(96000+192000))
  assert.equal(p.tracks[0].solo,true)
  p.tracks[0].solo=false
  p.tracks.pop()
  const [l,r]=render(S.create(p),288128,1024)
  assert.ok(energy(l.subarray(96000))>0)
  assert.equal(energy(l.subarray(287999))+energy(r.subarray(287999)),0)
  for(let i=0;i<288000;i++){
    assert.ok(view.getInt16(44+i*4,true)===Math.round(l[i]*32767))
    assert.ok(view.getInt16(46+i*4,true)===Math.round(r[i]*32767))
  }
})

test('S 拒绝超限或损坏的输入，极限增益与共振输出保持有限',()=>{
  for(const patch of [{bars:129},{bpm:0},{tracks:Array(9).fill(track)}]){
    assert.throws(()=>S.wav({...project({}),...patch}),{code:'soundProject'})
  }
  for(const patch of [{notes:Array(4097).fill(note)},{sample:{...sample,data:[NaN]}},
    {sample:{...sample,data:Array(96001)}},{automation:[{at:17,value:123}]},{volume:Infinity}]){
    assert.throws(()=>S.create(project(patch)),{code:'soundProject'})
  }
  assert.throws(()=>S.create(project({notes:Array(129).fill(note)})),{code:'soundPolyphony'})
  const a=mono({volume:1,pan:-1,cutoff:18000,resonance:1,drive:1,
    notes:Array.from({length:64},(_,pitch)=>({...note,pitch:pitch*2,vol:100}))},4096)
  assert.ok(energy(a)>1 && a.every(x=>Math.abs(x)<1))
})

test('S 首帧前静音无泄漏，超长密集导出在分配 WAV 前失败',()=>{
  const e=S.create(project({}))
  e.set('a','mute',true)
  assert.equal(energy(render(e,1024)[0]),0)
  const p=project({notes:Array.from({length:12},(_,i)=>({...note,id:String(i),pitch:50+i,len:2048}))})
  p.bars=128
  p.bpm=60
  assert.equal(S.frames(p),24576000)
  assert.throws(()=>S.wav(p),{code:'soundRenderLimit'})
})

const sustained={...sample,data:Array(24000).fill(1)}
const dense={sample:sustained,notes:[note,{...note,id:'n2'}]}
const controls={lfoRate:4,lfoDepth:1,lowGain:12,compression:1}
test('S2 缺省值、实时参数范围与首帧设置等价于工程参数',()=>{
  assert.deepEqual(mono(dense),mono({...dense,lfoRate:2,lfoDepth:0,lowGain:0,compression:.5}))
  const e=S.create(project(dense))
  for(const [key,value] of Object.entries({lfoRate:12.1,lfoDepth:-.01,lowGain:12.1,compression:null})){
    assert.throws(()=>e.set('a',key,value),{code:'soundParameter'})
    assert.throws(()=>S.create(project({[key]:value})),{code:'soundProject'})
  }
  for(const [key,value] of Object.entries(controls)) e.set('a',key,value)
  assert.deepEqual(render(e,12000,113)[0],mono({...dense,...controls}))
})

test('S2 低架选择性、压缩关闭与播放中的平滑过渡',()=>{
  const tone=hz=>({...sample,data:Array.from({length:12000},(_,i)=>.25*Math.sin(i*2*Math.PI*hz/S.rate))})
  const power=(hz,lowGain)=>energy(mono({sample:tone(hz),lowGain}).subarray(2000))
  assert.ok(power(50,12)>power(50,0)*10)
  assert.ok(power(6000,12)<power(6000,0)*1.1)
  const level=compression=>mono({...dense,compression})[6000]
  assert.ok(level(0)>level(.5) && level(.5)>level(1))
  for(const [key,value] of [['lowGain',-12],['compression',0]]){
    // Isolate shelf changes from the compressor's longer envelope memory.
    const source=key==='lowGain'?{...dense,compression:0}:dense
    const e=S.create(project(source))
    const before=render(e,6000)[0].at(-1)
    e.set('a',key,value)
    const a=render(e,600)[0], end=mono({...source,[key]:value})[6599]
    assert.ok(Math.abs(before-end)>.02)
    assert.ok(Math.abs(a[0]-before)<Math.abs(end-before)*.02)
    assert.ok(Math.abs(a.at(-1)-end)<.00001)
  }
})

test('S2 LFO 叠加到曲线上，速率和深度可在播放中改变，异步与同步 WAV 字节相同',async()=>{
  const t={...controls,automation:[{at:0,value:600}],voice:'lead',notes:[{...note,pitch:96}]}
  const p=project(t), e=S.create(p)
  const [signal,right]=render(e,12000,127)
  assert.ok(energy(signal.subarray(2500,3500))>100*energy(signal.subarray(8500,9500)))
  e.set('a','lfoRate',.1)
  e.set('a','lfoDepth',0)
  assert.deepEqual(render(e,12000)[0].subarray(6000),mono({...t,lfoDepth:0},24000).subarray(18000))
  const bytes=S.wav(p), view=new DataView(bytes.buffer)
  for(let i=0;i<signal.length;i++){
    assert.ok(view.getInt16(44+i*4,true)===Math.round(signal[i]*32767))
    assert.ok(view.getInt16(46+i*4,true)===Math.round(right[i]*32767))
  }
  const progress=[]
  let yielded=false
  const pending=S.wavAsync(p,x=>{
    if(x===0) setTimeout(()=>{yielded=true},0)
    else assert.ok(yielded)
    progress.push(x)
  })
  p.tracks[0].notes=[]
  p.bars=2
  assert.deepEqual(await pending,bytes)
  assert.deepEqual(progress,[0,...Array.from({length:8},(_,i)=>(i+1)*32768/288000),1])
})

test('S2 异步取消拒绝返回残缺文件，进度回调错误透传',async()=>{
  const p=project({}), progress=[]
  await assert.rejects(S.wavAsync(p,x=>{progress.push(x);return x===0}),{code:'soundCancelled'})
  assert.deepEqual(progress,[0,32768/288000])
  await assert.rejects(S.wavAsync(p,()=>{throw Error('callback')}),/callback/)
  await assert.rejects(S.wavAsync({...p,bars:0}),{code:'soundProject'})
})

test('S2 手动接管后从当前帧恢复曲线，拒绝非法替换并隔离调用方修改',()=>{
  const automation=[{at:0,value:100},{at:1,value:200},{at:3,value:12000},{at:16,value:100}]
  const t={voice:'lead',automation,notes:[{...note,pitch:96}]}
  const e=S.create(project(t)), reference=mono(t,24000)
  render(e,6000)
  e.set('a','cutoff',100)
  assert.throws(()=>e.setCurve('missing',[]),{code:'soundParameter'})
  for(const bad of [null,[automation[1],automation[0]],[automation[0],automation[0]],
    [{at:17,value:100}],[{at:0,value:99}],[{at:.5,value:200}]]){
    assert.throws(()=>e.setCurve('a',bad),{code:'soundParameter'})
  }
  assert.ok(energy(render(e,6000)[0].subarray(3000))<.001)
  e.setCurve('a',automation)
  automation[2].value=100
  const a=render(e,6000,73)[0]
  assert.ok(energy(a.subarray(0,5))<.001)
  assert.deepEqual(a.subarray(2000),reference.subarray(14000,18000))
  e.setCurve('a',[])
  assert.ok(energy(render(e,6000)[0].subarray(3000))<.001)
  assert.equal(e.position(),24000)
})

test('S2 播放中单调 LFO 速率保持相位连续并改变后续周期',()=>{
  const t={lfoRate:2,lfoDepth:1,cutoff:600,voice:'lead',notes:[{...note,pitch:96}]}
  const a=S.create(project(t)), b=S.create(project(t))
  render(a,3000)
  render(b,3000)
  a.set('a','lfoRate',12)
  const changed=render(a,4000,128)[0], original=render(b,4000)[0]
  assert.equal(changed[0],original[0])
  assert.ok(energy(changed.subarray(2500,3000))<energy(original.subarray(2500,3000))*.01)
})
