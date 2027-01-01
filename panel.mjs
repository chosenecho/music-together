import {randomUUID} from 'node:crypto'

// A first open can precede the first foreground poll, or land between polls.
// Bind the wait to the exact session and, once known, the foreground owner.
export class PanelQueue {
  constructor(clock,waitMs=2200){
    this.clock=clock
    this.waitMs=waitMs
    this.listeners=new Map()
    this.pending=new Map()
    this.foreground=new Map()
  }
  language(session){return this.foreground.get(session)?.locale}
  dispose(){
    for(const poll of this.listeners.values())poll.done({})
    for(const request of this.pending.values())request.finish({ok:false,error:'closed'})
    this.foreground.clear()
  }
  deliver(session){
    const listener=this.listeners.get(session),job=this.pending.get(session)
    if(!listener||!job||job.sent||job.owner&&listener.owner!==job.owner)return
    if(this.clock()>=job.waitUntil){job.finish({ok:false,error:'offline'});return}
    clearTimeout(job.waitTimer)
    job.sent=true
    job.owner=listener.owner
    listener.done({id:job.id,expires:job.expires})
  }
  request(session,op,signal){
    if(signal?.aborted||this.pending.has(session)||(!this.listeners.has(session)&&op!=='open'))
      return {ok:false,error:'offline'}
    const now=this.clock()
    return new Promise(resolve=>{
      const finish=result=>{
        clearTimeout(timer)
        clearTimeout(job.waitTimer)
        signal?.removeEventListener('abort',abort)
        this.pending.delete(session)
        resolve(result)
      }
      const abort=()=>finish({ok:false,error:'expired'})
      const timer=setTimeout(abort,8500)
      const job={id:randomUUID(),owner:this.foreground.get(session)?.owner,finish,op,
        expires:now+8500,waitUntil:now+this.waitMs,
        waitTimer:setTimeout(()=>finish({ok:false,error:'offline'}),this.waitMs)}
      signal?.addEventListener('abort',abort,{once:true})
      this.pending.set(session,job)
      this.deliver(session)
    })
  }
  exchange({kind,session,owner,id,ok,locale}){
    const listener=this.listeners.get(session),job=this.pending.get(session)
    const active=this.foreground.get(session)
    if(kind==='panelLeave'){
      if(listener?.owner===owner)listener.done({})
      if(active?.owner===owner)this.foreground.delete(session)
      if(job&&(!job.owner||job.owner===owner))job.finish({ok:false,error:'closed'})
      return {}
    }
    if(active?.owner===owner&&locale)active.locale=locale
    if(kind==='panelPoll'){
      if(listener||job?.owner&&job.owner!==owner)return {busy:true}
      // A newly observed foreground may not inherit any first-open waits
      // issued before the application had published a session.
      for(const [other,request] of this.pending){
        if(other!==session&&!request.owner)request.finish({ok:false,error:'closed'})
      }
      this.foreground.set(session,{owner,locale})
      return new Promise(resolve=>{
        const timer=setTimeout(()=>done({}),4000)
        const done=value=>{
          clearTimeout(timer)
          this.listeners.delete(session)
          resolve(value)
        }
        this.listeners.set(session,{owner,done})
        this.deliver(session)
      })
    }
    if(!job?.sent||job.owner!==owner||job.id!==id||job.expires<=this.clock())return {}
    if(kind==='panelDecline'){
      job.finish({ok:false,error:'offline'})
      return {}
    }
    if(kind==='panelClaim'&&!job.claimed){
      job.claimed=true
      return {op:job.op}
    }
    if(kind==='panelAnswer'&&job.claimed){
      job.finish(ok===true?{ok:true,visible:job.op==='open'}:{ok:false,error:'offline'})
      return {ok:true}
    }
    return {}
  }
}
