const StudioAnalysis=(()=>{
  function check(ok){if(!ok)throw Error('invalidAnalysis')}
  // Linear sample peak, joint stereo RMS and normalized L/R cross-product.
  function measure(left,right,rate=48000){
    check(left instanceof Float32Array&&right instanceof Float32Array&&left.length>0&&
      left.length===right.length&&Number.isSafeInteger(rate)&&rate>0)
    let peak=0,ll=0,rr=0,lr=0
    const frames=left.length
    for(let i=0;i<frames;i++){
      const l=left[i],r=right[i]
      peak=Math.max(peak,Math.abs(l),Math.abs(r))
      ll+=l*l;rr+=r*r;lr+=l*r
    }
    check(Number.isFinite(peak))
    const rms=Math.min(peak,Math.sqrt((ll+rr)/(2*frames)))
    const correlation=ll&&rr?Math.max(-1,Math.min(1,lr/Math.sqrt(ll*rr))):null
    return {rate,frames,peak,rms,correlation}
  }
  function block(left,right,version,endFrame){
    return {...measure(left,right),version,startFrame:endFrame-left.length,endFrame,point:'masterOutput',levelUnit:'linearFS',correlationUnit:'dimensionless',
      peakAlgorithm:'absoluteSampleMax',rmsAlgorithm:'jointStereoRMS',correlationAlgorithm:'normalizedLRDot'}
  }
  function inspect(project,activeTrackId,measurement=null){
    check(project?.format==='studio-1'&&Array.isArray(project.tracks)&&project.tracks.length>0&&project.tracks.length<=8)
    const {version,bpm,bars}=project
    check(Number.isSafeInteger(version)&&version>0&&Number.isFinite(bpm)&&bpm>=60&&bpm<=180&&
      Number.isInteger(bars)&&bars>=1&&bars<=128)
    const tracks=project.tracks.map(({voice,sample,notes,automation,mute,solo})=>{
      check(['piano','pluck','bass','pad','lead','drums'].includes(voice)&&
        Array.isArray(notes)&&Array.isArray(automation)&&typeof mute==='boolean'&&typeof solo==='boolean')
      return {voice:sample?'sample':voice,notes:notes.length,cutoffPoints:automation.length,mute,solo}
    })
    const active=project.tracks.findIndex(t=>t.id===activeTrackId)
    let meters=null
    if(measurement!==null){
      const {rate,frames,peak,rms,correlation}=measurement
      check(Number.isSafeInteger(rate)&&rate>0&&Number.isSafeInteger(frames)&&frames>0&&
        Number.isFinite(peak)&&Number.isFinite(rms)&&rms>=0&&rms<=peak&&
        (correlation===null||Number.isFinite(correlation)&&Math.abs(correlation)<=1))
      const {startFrame,endFrame}=measurement
      const labels={point:'masterOutput',levelUnit:'linearFS',correlationUnit:'dimensionless',
      peakAlgorithm:'absoluteSampleMax',rmsAlgorithm:'jointStereoRMS',correlationAlgorithm:'normalizedLRDot'}
      check(rate===48000&&measurement.version===version&&Number.isSafeInteger(startFrame)&&startFrame>=0&&
        Number.isSafeInteger(endFrame)&&endFrame-startFrame===frames&&endFrame<=Math.round(bars*16*720000/bpm)+192000&&
        Object.entries(labels).every(([key,value])=>measurement[key]===value))
      meters={rate,frames,peak,rms,correlation,version,startFrame,endFrame,...labels}
    }
    return {ok:true,format:'studio-1',version,bpm,bars,activeTrack:active<0?null:active+1,
      tracks,measurement:meters,audioHeard:false,readOnly:true}
  }
  return {measure,block,inspect}
})()
if(typeof module!=='undefined')module.exports=StudioAnalysis
