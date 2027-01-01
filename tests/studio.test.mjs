import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {test} from 'node:test'
import assert from 'node:assert/strict'
import project from '../editor/project.js'
import sound from '../editor/sound.js'
import media from '../editor/media.js'
import {languages,dictionary} from '../messages.mjs'

const read=path=>readFileSync(path,'utf8').replaceAll('\r\n','\n')
const bundle=read('bundle.js')
const page=JSON.parse(bundle.slice(bundle.lastIndexOf('require,"<!doctype')+8,bundle.lastIndexOf(')\n}})')))
const moduleText=JSON.parse(page.match(/const studioModule=(.*)\n/)[1])

test('G1 八种界面语言、工作站构建与固定音频模块一致',()=>{
  const text=runInNewContext(read('editor/studio-text.js')+';studioText',{dictionary,languages})
  for(const lang of languages){
    const entries=text(lang)
    for(const key of Object.keys(text('zh')))assert.ok(entries[key]?.trim(),key+' '+lang)
    assert.ok(entries.studio&&entries.lfoDepth&&entries.curveOn)
  }
  const files=['project.js','media.js','sound.js','analysis.js','studio-text.js','studio.js','studio.css']
  for(const name of files)assert.ok(page.includes(read('editor/'+name)),name)
  assert.equal(moduleText,['sound','analysis','processor'].map(s=>read('editor/'+s+'.js')).join('\n;\n'))
  assert.doesNotMatch(page,/unsafe-eval|allow-same-origin|<script src=/)
})

function start(p,loop=false){
  let Processor
  const messages=[]
  runInNewContext(moduleText,{
    AudioWorkletProcessor:class{port={postMessage:value=>messages.push(value)}},
    registerProcessor(name,ctor){assert.equal(name,'music-together-render');Processor=ctor},Float32Array
  })
  const node=new Processor({processorOptions:{project:structuredClone(p),loop}})
  return {node,messages,send:data=>node.port.onmessage({data})}
}

test('G1 处理器 128 帧输出逐样本匹配离线引擎，实时写入与释放后恢复曲线',()=>{
  const p=project.demo(),{node,messages,send}=start(p),ref=sound.create(p),id=p.tracks[0].id
  const output=[new Float32Array(128),new Float32Array(128)]
  const expected=output.map(a=>a.slice())
  for(let block=0;block<420;block++){
    if(block===50||block===75){
      const key=block===50?'cutoff':'lfoDepth',value=block===50?670:.75
      ref.set(id,key,value);send({kind:'set',id,key,value})
    }
    if(block===135){
      const curve=[{at:0,value:800},{at:4,value:4200}]
      ref.setCurve(id,curve);send({kind:'curve',id,value:curve})
    }
    ref.process(...expected)
    assert.equal(node.process([], [output]),true)
    assert.deepEqual(output,expected)
  }
  assert.ok(messages.some(m=>m.kind==='position'&&m.measurement.peak>0))
  send({kind:'stop'})
  assert.equal(node.process([], [output]),false)
})

test('G1 非整块循环不丢起始音，停止循环保留尾音，错误参数使节点终止',()=>{
  const p=project.empty()
  p.bpm=137;p.bars=1
  p.tracks[0].notes.push({id:'one',pitch:60,at:0,len:1,vol:75})
  const {node,messages,send}=start(p,true)
  const length=sound.frames(p),initial=new Float32Array(128),second=new Float32Array(128)
  for(let off=0;off<length*2+sound.tail+256;off+=128){
    const left=new Float32Array(128)
    if(!node.process([],[[left,new Float32Array(128)]]))break
    if(!off)initial.set(left)
    for(let i=0;i<128;i++)if(off+i>=length&&off+i<length+128)second[off+i-length]=left[i]
    if(off>length+128)send({kind:'loop',value:false})
  }
  assert.ok(initial.some(v=>v!==0))
  assert.deepEqual(initial,second)
  assert.equal(messages.at(-1).kind,'end')
  const bad=start(p)
  bad.send({kind:'set',id:p.tracks[0].id,key:'cutoff',value:Infinity})
  assert.equal(bad.messages.at(-1).kind,'error')
})

test('G1 示例 655 音符经多轨 MIDI 往返保持位置、音高、力度和时值',()=>{
  const p=project.demo()
  const reopened=project.parse(media.fromMidi(media.midi(p).buffer))
  const notes=t=>t.notes.map(({at,len,pitch,vol})=>[at,len,pitch,vol]).sort()
  assert.equal(p.tracks.flatMap(t=>t.notes).length,655)
  assert.deepEqual(reopened.tracks.map(notes),p.tracks.map(notes))
  assert.equal(reopened.bars,32)
  assert.equal(reopened.bpm,112)
})

import analysis from '../editor/analysis.js'
import {projectStudio} from '../projection.mjs'
async function studioHarness(threaded,facts=false,duringStart){
  const src=project.empty(),track=src.tracks[0]
  src.bars=1
  if(duringStart)track.notes.push({id:'tone',pitch:60,at:0,len:8,vol:90})
  const sent=[]
  const waiting=()=>duringStart?.(handlers,track)
  track.automation=[{at:0,value:800}]
  const handlers={},elements=new Map()
  function element(key){
    if(!elements.has(key))elements.set(key,{
      hidden:true,style:{setProperty(){}},classList:{toggle(){}},dataset:{},focus(){},
      querySelector:element,addEventListener:(k,fn)=>{handlers[k]=fn}
    })
    return elements.get(key)
  }
  let node,draft,processor,clock
  class AudioContext{
    sampleRate=48000
    constructor(){clock=this}
    currentTime=facts?1:0
    state='running'
    audioWorklet=threaded?{async addModule(){await waiting()}}:null
    async resume(){if(!threaded)await waiting()}
    createScriptProcessor(){return node={connect(){},disconnect(){}}}
  }
  class AudioWorkletNode{
    constructor(context,name,{processorOptions:{project:p}}){
      node=this
      if(facts){
        processor=start(p)
        this.port.postMessage=data=>{sent.push(data);processor.send(data)}
      }
    }
    port={postMessage(){},close(){}}
    connect(){}
    disconnect(){}
  }
  const ui=runInNewContext(read('editor/studio.js')+';StudioUI',{
    AudioContext,AudioWorkletNode,Blob,URL,studioModule:moduleText,
    StudioProject:project,StudioSound:sound,StudioAnalysis:analysis,
    $:element,studioText:dictionary,document:{querySelector:element},window:{addEventListener(){}},
    gesture:null,userStop(){},opening:0,pad:String,clamp:(x,a,b)=>Math.min(b,Math.max(x,a)),structuredClone
  })
  ui.connect({project:src,open:true},value=>{draft=value})
  const click=id=>handlers.click({target:{closest:s=>s==='[data-do]'?{dataset:{do:id}}:null}})
  click('write');click('play')
  await new Promise(resolve=>setImmediate(resolve))
  const input={dataset:{knob:'cutoff'},id:'',previousElementSibling:{}}
  let position=0
  function advance(until){
    if(threaded)return node.port.onmessage({data:{kind:'position',frame:until,measurement:{peak:0}}})
    while(position<until&&node.onaudioprocess){
      position+=1024
      node.onaudioprocess({outputBuffer:{getChannelData:()=>new Float32Array(1024)}})
    }
  }
  return {sent,advance,input,handlers,click,ui,node,processor,clock,getDraft:()=>draft}
}
for(const threaded of [true,false])test('G1 松手晚于自然结束，保留录写点与原曲线起点 · '+(threaded?'AudioWorklet':'ScriptProcessor'),async()=>{
  const {advance,input,handlers,node,getDraft}=await studioHarness(threaded)
  for(const [at,value] of [[13,8000],[14,8600]]){
    advance(at*6000)
    input.valueAsNumber=value
    handlers.input({target:input})
  }
  if(threaded)node.port.onmessage({data:{kind:'end'}})
  else advance(300000)
  handlers.change({target:input})
  const draft=getDraft()
  assert.deepEqual(draft.project.tracks[0].automation,[{at:0,value:800},{at:13,value:8000},{at:14,value:8600}])
  assert.equal(draft.project.version,2)
})

for(const threaded of [true,false])test('FACTS M3 主输出帧范围、实时版本、旧回调与停止 · '+(threaded?'AudioWorklet':'ScriptProcessor'),async()=>{
  const {advance,click,ui,node,processor,clock}=await studioHarness(threaded,true)
  const readMeter=()=>projectStudio(ui.inspect()).measurement
  const block=()=>{
    if(!threaded)return advance(1024)
    do{
      assert.ok(processor.node.process([],[[new Float32Array(128),new Float32Array(128)]]))
    }while(!processor.messages.length)
    const data=processor.messages.shift()
    node.port.onmessage({data})
    return data
  }
  const old=block()
  const m=readMeter()
  assert.equal(m.version,1)
  assert.equal(m.startFrame,0)
  assert.equal(m.endFrame,threaded?128:1024)
  assert.equal(m.point,'masterOutput')
  assert.equal(m.levelUnit,'linearFS')
  assert.equal(m.correlationUnit,'dimensionless')
  assert.equal(m.peakAlgorithm,'absoluteSampleMax')
  assert.equal(m.rmsAlgorithm,'jointStereoRMS')
  assert.equal(m.correlationAlgorithm,'normalizedLRDot')
  click('mute-0')
  assert.equal(readMeter(),null)
  if(threaded){
    node.port.onmessage({data:old})
    assert.equal(readMeter(),null)
    block()
    assert.equal(readMeter().version,2)
    assert.equal(readMeter().startFrame,24*128)
    node.port.onmessage({data:old})
    assert.equal(readMeter().version,2)
  }else{
    clock.currentTime+=1
    advance(2048)
    assert.equal(readMeter().version,2)
    assert.equal(readMeter().startFrame,1024)
  }
  click('stop')
  assert.equal(readMeter(),null)
})

for(const threaded of [true,false])test('FACTS M3 启动等待期间推子归零，松手后实测静音 · '+(threaded?'AudioWorklet':'ScriptProcessor'),async()=>{
  const target={dataset:{knob:'volume'},id:'',previousElementSibling:{},valueAsNumber:0}
  const {handlers,ui,node,processor,clock,sent}=await studioHarness(threaded,true,(events,track)=>{
    assert.equal(track.volume,.72)
    assert.equal(track.reverb,0)
    events.input({target})
  })
  function render(){
    const channels=[0,1].map(()=>new Float32Array(threaded?128:1024))
    if(threaded){
      assert.ok(processor.node.process([],[channels]))
      for(const data of processor.messages.splice(0))node.port.onmessage({data})
    }else{
      clock.currentTime+=.1
      node.onaudioprocess({outputBuffer:{getChannelData:i=>channels[i]}})
    }
    return channels
  }
  assert.ok(render()[0].some(v=>v!==0))
  assert.equal(projectStudio(ui.inspect()).measurement,null)
  handlers.change({target})
  // Allow the engine's 240-frame gain ramp and the next meter report.
  for(let i=0;i<(threaded?24:2);i++){
    const channels=render()
    if(i>=(threaded?2:1))for(const c of channels)assert.ok(c.every(v=>v===0))
  }
  const {measurement:m,audioHeard}=projectStudio(ui.inspect())
  assert.equal(audioHeard,false)
  assert.equal(m.version,2)
  assert.equal(m.peak,0)
  assert.equal(m.rms,0)
  target.valueAsNumber=.6
  handlers.input({target})
  if(threaded)assert.equal(sent.at(-1).kind,'set')
  handlers.change({target})
  if(threaded)assert.deepEqual(sent.map(x=>x.kind),['set','sync','set','sync'])
  assert.ok(render()[0].some(v=>v!==0))
})
