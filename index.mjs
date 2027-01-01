import {Service} from '@deepseek-ai/cordis'
import {TypertRemoteService,Remote,principalOf} from '@deepseek-ai/dsh-typert-protocol'
import {defineTool} from '@deepseek-ai/dsh-tools'
import {dictionary,languages} from './messages.mjs'
import {MusicHub} from './hub.mjs'

const number={type:'number'},requiredNumber={...number,required:true}
export default class MusicTogether extends TypertRemoteService {
  static inject=['tools']
  constructor(ctx){
    super(ctx,'musicTogether')
    this.hub=new MusicHub()
    Remote('exchange')(this.exchange,{kind:'method',name:'exchange',addInitializer:fn=>fn.call(this)})
  }
  async [Service.init](){
    const ctx=this.ctx
    ctx.effect(()=>()=>{
      this.hub.dispose()
    })
    ctx.effect(()=>ctx.tools.register(defineTool({
      name:'music_score',host:'independent',
      description:languages.map(lang=>dictionary(lang).tool).join(' ') +' read: recent=true for scoped note deltas by version and origin since opening (truncated or priorUnavailable means incomplete). Failure state is an observation, mode is the selected preview, playing indicates playback. Re-read before retry. copy: drums from/to 1..8. select/patch: [a,b) steps 0..128 + track. tempo: bpm 60..180. loop: enabled. export: format. variant: mode. Read after changes. studioRead alone (no other arguments): read-only studio summary, 1-based active track and optional local measurements (linear peak and RMS, stereo correlation). No studio writes. Other score operations apply to the legacy score only. Never claim to have heard audio.',
      parameters:{
        op:{type:'string',required:true,enum:['open','close','loop','export','read','studioRead','copy','tempo','undo','select','listen','stop','variant','adopt','patch']},
        recent:{type:'boolean'},enabled:{type:'boolean'},format:{type:'string',enum:['json','wav','zip']},
        view:{type:'string'},
        from:{...number},
        to:{...number},
        track:{type:'string',enum:['all','drums','melody']},
        bpm:{...number},
        a:{...number},
        b:{...number},
        mode:{type:'string',enum:['A','B','original']},
        remove:{type:'array',items:{type:'string'}},
        add:{type:'array',description:'patch: at 0..127, row 0..10 = C5 A4 G4 E4 D4 C4 A3 G3 HH SD BD, len 1..16, vol 1..100. Send both remove and add arrays.',items:{type:'object',additionalProperties:false,properties:{at:requiredNumber,row:requiredNumber,len:requiredNumber,vol:requiredNumber}}}
      },
      output:{schema:{type:'string'},render:(_,text)=>[{type:'text',text}]},
      execute:async(args,exec)=>{
        const session=exec.agent?.session?.id
        const lang=this.hub.panels.language(session)
        const result=await this.hub.execute(session,args,{signal:exec.signal,request:exec.callId??exec.toolCallId})
        const t=dictionary(this.hub.panels.language(session)??lang)
        if(!result.ok){
          const reason=result.reason??(result.error==='expired'?'stale':'offline')
          const message=['playbackFailed','startTimeout'].includes(reason)?t.audioError:
            reason==='offline'?t.offline:reason==='editing'?t.busy:
            ['stale','reopened','interrupted','cancelled'].includes(reason)?t.stale:
            ['pending','unconfirmed'].includes(reason)?t.check:t.invalid
          return JSON.stringify({ok:false,reason,error:message,state:result.state})
        }
        if(args.op==='studioRead')return JSON.stringify(result)
        return JSON.stringify({...result,action:t[args.op],...(args.op==='export'?{notice:t.download}:{})})
      }
    })))
  }
  async exchange(body){
    if(principalOf(this.ctx.invocation))throw Error('仅支持本地用户')
    if(typeof body!=='string'||body.length>400000)throw Error('无效的编辑器请求')
    return JSON.stringify(await this.hub.exchange(JSON.parse(body)))
  }
}
