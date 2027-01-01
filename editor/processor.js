// Static AudioWorklet module, bundled with sound.js and analysis.js.
// Only the dedicated node's private port can send changes to its own snapshot.
class StudioProcessor extends AudioWorkletProcessor {
  constructor({processorOptions:{project,loop}}){
    super()
    this.project=project
    this.loop=loop
    this.engine=StudioSound.create(project)
    this.length=StudioSound.frames(project)
    this.count=0
    this.sequence=0
    this.port.onmessage=({data})=>{
      if(this.done)return
      try{
        if(data.kind==='stop'){this.done=true;return}
        if(data.kind==='loop'){this.loop=data.value;return}
        if(data.kind==='sync'){
          project.version=data.version
          this.sequence=data.sequence
          return
        }
        const t=project.tracks.find(t=>t.id===data.id)
        if(data.kind==='curve'){
          this.engine.setCurve(data.id,data.value)
          t.automation=data.value
        }else if(data.kind==='set'){
          this.engine.set(data.id,data.key,data.value)
          t[data.key]=data.value
        }
      }catch{this.finish('error')}
    }
  }
  finish(kind){
    this.done=true
    this.port.postMessage({kind})
    return false
  }
  process(inputs,outputs){
    if(this.done)return false
    try{
      const [left,right]=outputs[0]
      let off=0
      while(off<left.length){
        const end=this.length+(this.loop?0:StudioSound.tail)
        if(this.engine.position()>=end){
          if(!this.loop)return this.finish('end')
          this.engine=StudioSound.create(this.project)
        }
        const next=Math.min(left.length,off+end-this.engine.position())
        if(!off&&next===left.length)this.engine.process(left,right)
        else this.engine.process(left.subarray(off,next),right.subarray(off,next))
        off=next
      }
      if((this.count++%24)===0){
        const frame=this.engine.position()
        if(frame<left.length)return true // mixed loop tail and head
        const measurement=StudioAnalysis.block(left,right,this.project.version,frame)
        this.port.postMessage({kind:'position',frame,sequence:this.sequence,measurement})
      }
      return true
    }catch{return this.finish('error')}
  }
}
registerProcessor('music-together-render',StudioProcessor)
