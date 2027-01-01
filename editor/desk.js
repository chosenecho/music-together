// Loaded only after the trusted editor, in the same document.
const musicDesk=(() => {
  'use strict'
  const shapes={
    copy:['from','to','track'], tempo:['bpm'], undo:[],
    select:['a','b','track'], loop:['enabled'],export:['format'],listen:[], stop:[], variant:['mode'], adopt:[],
    patch:['a','b','track','remove','add']
  }
  const base=['op','instance','version','selectionRevision','request']
  const allowedTracks=['drums','melody','all']
  const receipts=new WeakMap()
  const check=(condition,error,reason='invalid')=>{
    if(!condition)throw Object.assign(Error(error),{reason})
  }
  const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max
  const object=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)
  function keys(x,required,optional=[]){
    check(object(x)&&required.every(k=>Object.hasOwn(x,k))&&
      Object.keys(x).every(k=>required.includes(k)||optional.includes(k)),'参数字段不完整或未开放')
  }
  function range(a,b,track){
    check(integer(a,0,127)&&integer(b,a+1,128)&&allowedTracks.includes(track),'格范围或声部无效')
    return {a,b,track}
  }
  const bar=n=>integer(n,1,8)
  const matches=(n,r)=>n.at<r.b&&n.at+n.len>r.a&&(r.track==='all'||M.group(n)===r.track)
  function state(s){
    return {ok:true,instance:s.instance,version:s.version,selectionRevision:s.selectionRevision,
      selection:s.selection,bpm:s.bpm,mode:mode||'original',playing:!!source&&audio?.state==='running',
      playhead:source&&audio?.state==='running'?playhead:null,looping,canUndo:editor.canUndo()}
  }
  function read(x,s){
    keys(x,['op'],['from','to','track','recent'])
    check(x.recent===undefined||typeof x.recent==='boolean','参数无效')
    const from=x.from??x.to,to=x.to??x.from
    if('from' in x||'to' in x){
      check((!('from' in x)||bar(x.from))&&(!('to' in x)||bar(x.to))&&from<=to,'小节范围无效')
    }
    const r=range(from===undefined?s.selection.a:(from-1)*16,to===undefined?s.selection.b:to*16,
      'track' in x?x.track:s.selection.track)
    const filter=n=>matches(n,r)
    const notes=s.notes.filter(filter)
    return {...state(s),range:r,notes,...(x.recent?{recent:editor.recent(r)}:{}),
      crossing:{left:notes.filter(n=>n.at<r.a).map(n=>n.id),
        right:notes.filter(n=>n.at+n.len>r.b).map(n=>n.id)},
      selected:notes.some(n=>n.id===selected)?selected:null,
      ...(candidate?{previewNotes:preview().notes.filter(filter)}:{})}
  }
  function move(r){
    selectScope(r)
    page=Math.floor(r.a/32)*32
    selected=null
    pan(Math.floor((r.a-page)/8))
  }
  function makePatch(s,x){
    const r=range(x.a,x.b,x.track)
    check(Array.isArray(x.remove)&&Array.isArray(x.add)&&x.remove.length<=s.notes.length&&
      x.add.length<=1408&&x.remove.length+x.add.length>0&&new Set(x.remove).size===x.remove.length&&x.remove.every(id=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(id)),
      '需要有效的增删列表')
    const add=x.add.map(n=>{
      keys(n,['at','row','len','vol'])
      check(integer(n.at,0,127)&&integer(n.row,0,10)&&integer(n.len,1,16)&&integer(n.vol,1,100),
        '新增音符参数无效')
      check(n.at>=r.a&&n.at+n.len<=r.b&&matches(n,r),'音符超出指定的范围或声部')
      return {...n,id:crypto.randomUUID()}
    })
    const proposal=M.proposal(s,x.remove,add)
    editor.apply(proposal,r,'model')
    return {added:add,removed:x.remove}
  }
  async function audition(){
    const token=epoch+1, pending=play()
    let timer
    try{
      const started=await Promise.race([pending,new Promise(resolve=>{
        timer=setTimeout(()=>resolve(false),3500)
      })])
      check(started!==null,'播放失败，请检查音频权限并重读现场','playbackFailed')
      check(epoch===token,'试听已中断，请重读现场','interrupted')
      if(!started||!source){
        stop()
        check(false,'未能开始试听，请检查音频权限并重读现场','startTimeout')
      }
    }finally{clearTimeout(timer)}
  }
  async function run(x,s){
    check(x.version===s.version&&x.selectionRevision===s.selectionRevision,'版本或选区已变，请重读曲谱','stale')
    check(!gesture&&!(document.activeElement===$('vol')&&+$('vol').value!==find(s,selected)?.vol)&&
      !(document.activeElement===$('tempo')&&+$('tempo').value!==s.bpm),'正在手动编辑，请稍后重读','editing')
    const writing=['copy','patch','tempo','undo','adopt'].includes(x.op)
    if(writing&&x.op!=='adopt')check(!candidate,'请先采用试听版或返回原版','previewActive')
    let evidence={}
    switch(x.op){
      case 'select':{
        const r=range(x.a,x.b,x.track)
        reset();move(r);draw()
        break
      }
      case 'listen':
      case 'variant':{
        if(x.op==='variant'){
          check(['original','A','B'].includes(x.mode),'试听版本无效')
          chooseVariant(x.mode==='original'?'':x.mode)
        }
        const expected=epoch+1
        await audition()
        check(epoch===expected&&source,'试听已中断，请重读现场','interrupted')
        break
      }
      case 'loop':
        check(typeof x.enabled==='boolean','参数无效')
        looping=x.enabled
        $('loop').setAttribute('aria-pressed',looping)
        if(source)source.loop=looping
        break
      case 'export':
        check(['json','wav','zip'].includes(x.format),'参数无效')
        evidence.filename=saveAs(x.format)
        break
      case 'stop':userStop();break
      case 'copy':{
        check(bar(x.from)&&bar(x.to)&&x.from!==x.to&&x.track==='drums','只支持完整鼓轨小节')
        const r=range((x.to-1)*16,x.to*16,'drums')
        const p=M.copyBar(s,(x.from-1)*16,r.a)
        editor.apply(p,r,'model')
        evidence={from:x.from,to:x.to,added:p.add,removed:p.remove}
        move(r)
        break
      }
      case 'patch':evidence=makePatch(s,x);break
      case 'tempo':
        check(integer(x.bpm,60,180),'速度必须为 60 到 180 的整数')
        editor.tempo(x.bpm,'model')
        break
      case 'undo':
        check(editor.canUndo(),'没有可以撤销的修改','nothingToUndo')
        editor.undo('model')
        break
      case 'adopt':
        evidence=adoptVariant('model')
        break
      default:throw Error('操作未开放')
    }
    if(writing){
      dirty=true;reset();draw();say(updateMessage(evidence))
    }
    return {...state(editor.read()),...evidence}
  }
  function failure(e,x){
    const reason=e?.reason??'unconfirmed'
    const error=['playbackFailed','startTimeout'].includes(reason)?'播放失败，请检查音频权限并重读现场':'请求无效或编辑器暂不可用'
    if(!x)return {ok:false,error,reason}
    const now=editor.read()
    if(now.instance!==x.instance)return {ok:false,error,reason:'reopened'}
    return {...state(now),ok:false,error,reason}
  }
  return async input=>{
    try{
      const x=structuredClone(input)
      check(object(x)&&typeof x.op==='string','需要操作对象')
      const s=editor.read()
      if(x.op==='read')return read(x,s)
      check(Object.hasOwn(shapes,x.op),'操作未开放')
      const fields=base.concat(shapes[x.op])
      keys(x,fields)
      check(x.instance===s.instance,'作品已切换，请重新读取','reopened')
      check(typeof x.request==='string'&&x.request.trim().length&&x.request.length<=160&&
        Number.isSafeInteger(x.version)&&Number.isSafeInteger(x.selectionRevision),'请求标识或版本无效')
      if(!receipts.has(editor))receipts.set(editor,new Map())
      const log=receipts.get(editor)
      const signature=JSON.stringify(fields.map(k=>x[k]))
      if(log.has(x.request)){
        const prior=log.get(x.request)
        check(prior.signature===signature,'请求编号冲突')
        return structuredClone(await prior.promise)
      }
      const promise=run(x,s).catch(e=>failure(e,x))
      log.set(x.request,{signature,promise})
      return structuredClone(await promise)
    }catch(e){return failure(e)}
  }
})()
