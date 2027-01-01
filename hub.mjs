import {PanelQueue} from './panel.mjs'
import {randomUUID} from 'node:crypto'
import {project,projectStudio,projectFailure,covers} from './projection.mjs'

const fail=(error,reason='invalid')=>({ok:false,error,reason})
const sidOk=id=>typeof id==='string' && id.trim().length>0 && id.length<192
const fields={open:[],close:[],studioRead:[],read:['from','to','track','recent'],copy:['from','to','track'],tempo:['bpm'],undo:[],select:['a','b','track'],
  loop:['enabled'],export:['format'],listen:[],stop:[],variant:['mode'],adopt:[],patch:['a','b','track','remove','add']}
const needsView=op=>!['open','close','studioRead','read'].includes(op)
export const operations=Object.keys(fields)
export const signatures=operations.map(op=>{
  const names=fields[op].map(k=>op==='read'?k+'?':k)
  if(needsView(op))names.unshift('view')
  return op+'('+names.join(',')+')'
}).join(' ')

function fieldError(args){
  const {op}=args
  const allowed=['op',...(needsView(op)?['view']:[]),...fields[op]]
  const missing=op==='read'?[]:allowed.filter(k=>!Object.hasOwn(args,k)||args[k]===undefined||
    (k==='view'&&(typeof args.view!=='string'||!args.view.trim())))
  const unexpected=Object.keys(args).some(k=>args[k]!==undefined&&!allowed.includes(k))
  if(missing.length||unexpected)return {...fail('操作字段不符合要求'),allowed,missing,unexpected}
}
const closed='当前会话没有连接音乐编辑器，请先打开右侧「一起音乐」。'
const delay='操作未确认，请重新读取当前版本并核对，不要重复写入。'

// A distinct session and browser mount own each mailbox. Only a read acknowledgement
// from this same mount may supply a write token. Never proxy file or shell operations.
export class MusicHub {
  constructor({pollMs=5000,leaseMs=18000,timeoutMs=8500,clock=Date.now}={}){
    this.panels=new PanelQueue(clock)
    this.entries=new Map()
    this.pollMs=pollMs;this.leaseMs=leaseMs;this.timeoutMs=timeoutMs;this.clock=clock
  }
  drop(id,box){
    if(this.entries.get(id)!==box)return
    this.entries.delete(id)
    box.waiter?.({closed:true})
    box.pending?.finish(fail(delay,'unconfirmed'))
    box.views.clear()
  }
  sweep(){
    for(const [id,box] of this.entries)
      if(box.seen+this.leaseMs<=this.clock())this.drop(id,box)
  }
  dispose(){
    this.panels.dispose()
    for(const [id,box] of this.entries)this.drop(id,box)
  }
  async exchange(msg){
    const {session,owner,kind}=msg??{}
    if(!sidOk(session)||!sidOk(owner))return fail('无法确认会话或窗口')
    if(typeof kind==='string'&&kind.startsWith("panel"))return this.panels.exchange(msg)
    this.sweep()
    let box=this.entries.get(session)
    if(kind==='join'){
      if(box && box.owner!==owner)return fail('此会话已在另一窗口连接，当前窗口仅可本地编辑。')
      if(!box)this.entries.set(session,box={owner,views:new Map(),seen:this.clock()})
      return {ok:true}
    }
    if(!box||box.owner!==owner)return {closed:true}
    box.seen=this.clock()
    if(kind==='leave'){this.drop(session,box);return {closed:true}}
    if(kind==='poll'){
      if(box.waiter)return fail('重复监听')
      return new Promise(resolve=>{
        const timer=setTimeout(()=>done({idle:true}),this.pollMs)
        const done=value=>{clearTimeout(timer);if(box.waiter===done)box.waiter=null;resolve(value)}
        box.waiter=done
        this.deliver(box)
      })
    }
    const p=box.pending
    if(!p||p.id!==msg.id||this.clock()>=p.end)return fail('指令已失效')
    if(kind==='claim'&&p.phase==='sent'){
      p.phase='claimed'
      return {ok:true,expires:p.end}
    }
    // Only release arguments once the panel is ready. Cancellation before
    // this point always wins. After dispatch the outcome must be confirmed.
    if(kind==='decline'&&p.phase==='claimed'){
      p.finish(fail('当前会话的编辑器未就绪，未执行操作。','offline'))
      return {ok:true}
    }
    if(kind==='dispatch'&&p.phase==='claimed'){
      p.phase='issued'
      return {ok:true,input:structuredClone(p.input),expires:Math.min(this.clock()+1200,p.end)}
    }
    if(kind!=='answer'||p.phase!=='issued')return fail('没有可提交的指令')
    const result=msg.result
    if(p.input.op==='studioRead'){
      if(result?.ok===false&&['scoreActive','studioUnavailable'].includes(result.reason)&&
          Object.keys(result).length===2){
        p.finish({ok:false,reason:result.reason})
        return {ok:true}
      }
      try{p.finish(projectStudio(result))}catch{
        p.finish(fail('工作站未确认有效读数','unconfirmed'));return {ok:false}
      }
      return {ok:true}
    }
    if(!result||result.ok!==true){
      try{p.finish(projectFailure(p.input,result,p.before,fields[p.input.op]))}
      catch{p.finish(fail(delay,'unconfirmed'));return {ok:false}}
      return {ok:true}
    }
    if(!sidOk(result.instance)||!Number.isSafeInteger(result.version)||result.version<1||
        !Number.isSafeInteger(result.selectionRevision)||result.selectionRevision<0){
      p.finish(fail('读数缺少版本或选区','unconfirmed'));return {ok:false}
    }
    if(p.input.op==='read'){
      let safe
      try{safe=project(p.input,result,null)}catch{
        p.finish(fail('读取回执超出范围或内容不完整','unconfirmed'));return {ok:false}
      }
      const {version,selectionRevision,instance}=result
      const view=randomUUID().replaceAll('-','').slice(0,18)
      box.views.set(view,{version,selectionRevision,instance,before:structuredClone(safe)})
      if(box.views.size>16)box.views.delete(box.views.keys().next().value)
      p.finish({...safe,view})
    }else{
      if(result.instance!==p.input.instance||result.version<p.input.version||
          result.selectionRevision<p.input.selectionRevision){
        p.finish(fail('回执与打开的曲谱不一致，请重新核对','unconfirmed'));return {ok:false}
      }
      try{p.finish(project(p.input,result,p.before))}catch{p.finish(fail(delay,'unconfirmed'));return {ok:false}}
    }
    return {ok:true}
  }
  deliver(box){
    const p=box.pending
    if(!box.waiter||!p||p.phase!=='queued')return
    p.phase='sent'
    box.waiter({id:p.id})
  }
  async execute(session,args,{signal,request}={}){
    if(!sidOk(session))return fail(closed,'offline')
    if(typeof args?.op!=='string'||!Object.hasOwn(fields,args.op))return fail('缺少或不支持此操作')
    const invalid=fieldError(args)
    if(invalid)return invalid
    if(args.op==='open'||args.op==='close')return this.panels.request(session,args.op,signal)
    this.sweep()
    const box=this.entries.get(session)
    if(!box)return fail(closed,'offline')
    if(box.pending)return fail('有操作仍在进行，请稍后重新读取','pending')
    if(signal?.aborted)return fail('已停止','cancelled')
    const {op,view,...parameters}=structuredClone(args)
    const id=randomUUID()
    let input,before
    if(op==='studioRead'){
      input={op}
    }else if(op==='read'){
      if(parameters.recent!==undefined&&typeof parameters.recent!=='boolean')return fail('参数无效')
      input={op}
      for(const k of fields[op])if(parameters[k]!==undefined)input[k]=parameters[k]
    }else{
      const evidence=box.views.get(view)
      if(!evidence)return fail('读数已失效，请在当前会话重新读取曲谱','stale')
      const {before:snapshot,...base}=evidence
      if(op==='adopt'&&(!snapshot.previewNotes||!covers(snapshot.range,snapshot.selection)))
        return fail('view 未覆盖完整变奏，请重读当前选段及全部相关声部')
      before=snapshot
      input={op,...base,request:request||id}
      for(const k of fields[op])if(parameters[k]!==undefined)input[k]=parameters[k]
    }
    return new Promise(resolve=>{
      const finish=result=>{
        if(box.pending?.id!==id)return
        box.pending=null
        clearTimeout(timer)
        signal?.removeEventListener('abort',abort)
        resolve(result)
      }
      const abort=()=>finish(fail(delay,'unconfirmed'))
      const timer=setTimeout(abort,this.timeoutMs)
      box.pending={input,before,id,phase:'queued',end:this.clock()+this.timeoutMs,finish}
      signal?.addEventListener('abort',abort,{once:true})
      this.deliver(box)
    })
  }
}
