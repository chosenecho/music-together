import test from 'node:test'
import assert from 'node:assert/strict'
import media from '../editor/media.js'
const {sample,midi,fromMidi}=media

function wave(raw,{rate=48000,channels=1,bits=16,format=1}={}) {
  const b=Buffer.alloc(44+raw.length+(raw.length&1))
  b.write('RIFF')
  b.writeUInt32LE(b.length-8,4)
  b.write('WAVEfmt ',8)
  b.writeUInt32LE(16,16)
  b.writeUInt16LE(format,20)
  b.writeUInt16LE(channels,22)
  b.writeUInt32LE(rate,24)
  b.writeUInt32LE(rate*channels*bits/8,28)
  b.writeUInt16LE(channels*bits/8,32)
  b.writeUInt16LE(bits,34)
  b.write('data',36)
  b.writeUInt32LE(raw.length,40)
  b.set(raw,44)
  return b.buffer
}
test('I01 WAV mono, stereo, resampling and two-second cap',()=>{
  assert.deepEqual(sample(wave([0,128,192],{bits:8,rate:24000})),
    {rate:48000,root:60,data:[-1,-.5,0,.25,.5,.5]})
  assert.deepEqual(sample(wave([0,128,0,64],{channels:2})).data,[-.25])
  assert.deepEqual(sample(wave([0,0,128,0,0,64],{bits:24,rate:96000})).data,[-.25])
  assert.deepEqual(sample(wave([0,0,0,128],{bits:32})).data,[-1])
  assert.deepEqual(sample(wave([0,0,0,63],{format:3,bits:32})).data,[.5])
  const data=sample(wave(Buffer.alloc(44100*6),{rate:44100})).data
  assert.equal(data.length,96000)
  assert.ok(data.every(x=>x===0))
})
test('I02 WAV refuses partial frames, invalid sizes, unsupported formats and nonfinite samples',()=>{
  const good=wave([0,1,2,3])
  for(let i=0;i<good.byteLength;i++) assert.throws(()=>sample(good.slice(0,i)),{code:'wav'})
  for(const i of [0,4,8,12,16,20,22,24,28,32,34,36,40]){
    const copy=good.slice()
    new Uint8Array(copy)[i]^=255
    assert.throws(()=>sample(copy),{code:'wav'})
  }
  for(const b of [wave([]),wave([0]),wave([255,255,255,255],{format:3,bits:32}),
    wave([0,0,0,64],{format:3,bits:32}),wave([0,0],{rate:1}),wave([0,0],{format:6})])
    assert.throws(()=>sample(b),{code:'wav'})
})

const note=(at,pitch=60,vol=100)=>({at,len:1,pitch,vol})
const project={bars:128,bpm:132.5,tracks:['piano','bass','pluck','pad','lead','drums','lead','pad']
  .map((voice,i)=>({voice,notes:i===5?[note(0,36),note(0,42)]:i===7?[]:
    [note(0,0,1),note(1,0,55),note(2047,127)]}))}
test('I03 SMF 1 conductor, eight tracks including empty, voices, drums, releases and final bar',()=>{
  const before=structuredClone(project)
  const bytes=midi(project)
  assert.deepEqual(project,before)
  assert.deepEqual([...bytes.slice(0,14)],[77,84,104,100,0,0,0,6,0,1,0,9,3,192])
  const p=fromMidi(bytes.buffer)
  assert.equal(p.format,'studio-1')
  assert.equal(p.version,1)
  assert.equal(p.bars,128)
  assert.equal(p.bpm,132.5)
  assert.deepEqual(p.tracks.map(({voice,notes})=>({voice,notes:notes.map(({id,...n})=>n)})),project.tracks)
  assert.deepEqual(midi(p),bytes)
})
function smf(events) {
  return Uint8Array.from([77,84,104,100,0,0,0,6,0,0,0,1,0,96,
    77,84,114,107,0,0,0,events.length+4,...events,0,255,47,0]).buffer
}
test('I04 independent SMF 0 running status, velocity-zero release and quantization report',()=>{
  let report
  const p=fromMidi(smf([0,192,33,13,144,60,127,35,60,0]),r=>report=r)
  assert.equal(p.bpm,120)
  assert.equal(p.tracks[0].voice,'bass')
  assert.deepEqual(p.tracks[0].notes,[{id:'n1',...note(1)}])
  assert.equal(report.ppq,96)
  assert.deepEqual(report.timing.map(e=>e.errorTicks),[11,0])
})
test('I05 malformed chunks, unsupported performance events and ambiguous notes fail atomically',()=>{
  const bytes=midi(project)
  for(let i=0;i<bytes.length;i++) assert.throws(()=>fromMidi(bytes.buffer.slice(0,i)),{code:'midi'})
  for(const events of [
    [0,144,60,1],[0,128,60,1],[0,144,60,1,1,60,0],[0,144,60,1,24,60,1],
    [0,176,64,127],[0,224,0,64],[0,240,0],[0,153,40,10],[0,192,0,0,193,1],
    [0,255,88,4,3,2,24,8],[1,255,81,3,7,161,32],[0,255,81,3,0,0,1],
    [128,128,128,128,0],[0,255,1,127],[0,60,1],[0,144,60,255],[0,255,47,0]
  ]) assert.throws(()=>fromMidi(smf(events)),{code:'midi'})
  for(const [i,value] of [[9,2],[12,128],[13,0],[11,10],[18,255]]){
    const b=smf([])
    new Uint8Array(b)[i]=value
    assert.throws(()=>fromMidi(b),{code:'midi'})
  }
  for(const notes of [[note(0),note(0)],[note(2048)],Array(4097).fill(note(0))])
    assert.throws(()=>midi({...project,tracks:[{voice:'lead',notes}]}),{code:'midi'})
})
