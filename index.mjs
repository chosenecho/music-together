import {Service} from '@deepseek-ai/cordis'
import {TypertRemoteService,Remote,principalOf} from '@deepseek-ai/dsh-typert-protocol'
import {defineTool} from '@deepseek-ai/dsh-tools'
import {dictionary,languages} from './messages.mjs'
import {MusicHub,operations,signatures} from './hub.mjs'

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
      description:languages.map(lang=>dictionary(lang).tool).join(' ')+
        ' Exact fields after op (? optional, no extras): '+signatures+
        '. read never takes view. Use its returned view for every score action including tempo. Re-read the score after changes or uncertain score writes, never replay blindly.'+
        ' read defaults to selection. from/to inclusive bars 1..8 (one means that bar), track defaults to selected track. counts for committed notes intersecting range [a,b) on range.track only: total=melody+drums=onsets+carriedIn. crossing lists boundary IDs.'+
        ' recent=true: scoped note deltas by version and origin since opening (truncated or priorUnavailable means incomplete). Failure state is an observation. mode selects preview, playing indicates playback.'+
        ' copy: drums only, distinct bars 1..8. select/patch: integer steps 0<=a<b<=128, preserve crossing notes. tempo: integer bpm 60..180. adopt requires view covering preview selection.'+
        ' studioRead: only for an open multitrack studio. scoreActive means the short score is open (read for score data). Do not repeat studioRead while unavailable. Read-only studio summary, 1-based active track and optional local measurements (linear peak and RMS, stereo correlation). No studio writes. Never claim to have heard audio.',
      parameters:{
        op:{type:'string',required:true,enum:operations},
        recent:{type:'boolean'},enabled:{type:'boolean'},format:{type:'string',enum:['json','wav','zip']},
        view:{type:'string',description:'Required from read for tempo and all other score actions. Omit for open, close, read and studioRead.'},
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
          const message=['scoreActive','studioUnavailable'].includes(reason)?t[reason]:
            args.op==='studioRead'&&['unconfirmed','pending','cancelled'].includes(reason)?t.studioUnconfirmed:
            ['playbackFailed','startTimeout'].includes(reason)?t.audioError:
            reason==='offline'?t.offline:reason==='editing'?t.busy:
            ['stale','reopened','interrupted','cancelled'].includes(reason)?t.stale:
            ['pending','unconfirmed'].includes(reason)?t.check:t.invalid
          const {allowed,missing,unexpected}=result
          return JSON.stringify({ok:false,reason,error:message,state:result.state,allowed,missing,unexpected})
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
