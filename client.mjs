import {servePanel} from './controls.mjs'
import {dictionary} from './messages.mjs'
import {remote} from './wire.mjs'

export function start(require,srcDoc){
  const {createElement:h,useRef,useEffect,useState}=require('react')
  const key='dsh-music-together',kind='music-together'
  return {inject:['connection','slots','sidebarRightTabs','sidebarRight','remote','locale'],apply(ctx){
    const sessions=new Map()
    let unmount,api,disposed=false
    const service=(async()=>{
      unmount=await ctx.remote.$mount(remote)
      if(disposed){await unmount();throw Error('disposed')}
      return new Promise(resolve=>ctx.inject(['remote:musicTogether'],child=>{api=child.remote;resolve()}))
    })()
    ctx.effect(()=>async()=>{
      disposed=true
      for(const slot of sessions.values())slot.receiver?.finish(false)
      sessions.clear()
      await unmount?.()
    })
    const language=()=>ctx.locale.getSnapshot().active
    const words=()=>dictionary(language())
    ctx.effect(()=>servePanel(ctx,async body=>{
      await service
      const reply=await api.musicTogether.exchange(JSON.stringify({...body,locale:language()}))
      if(!reply.ok)throw Error('exchange')
      return JSON.parse(reply.value)
    },sessions,kind))
    function Panel({sessionId}){
      return sessionId?h(Editor,{sessionId,key:sessionId}):null
    }
    function Editor({sessionId}){
      const iframe=useRef(null)
      const [label,setLabel]=useState('connecting')
      const [lang,setLang]=useState(language)
      useEffect(()=>ctx.locale.subscribe(()=>setLang(language())),[])
      const text=dictionary(lang)
      const [retry,setRetry]=useState(null)
      const [epoch,setEpoch]=useState(0)
      useEffect(()=>{
        if(!epoch||!iframe.current||!sessionId)return
        const slot=sessions.get(sessionId)??{}
        sessions.set(sessionId,slot)
        let cancelled=false,cleanup
        async function open(){
          if(slot.receiver?.closing){
            setLabel('connecting')
            await slot.receiver.drained
          }
          if(cancelled||disposed||!iframe.current)return
          if(slot.receiver){
            setLabel('occupied')
            return
          }
          cleanup=connect(slot)
        }
        void open()
        return ()=>{cancelled=true;cleanup?.()}
      },[epoch,sessionId])
      function connect(slot){
        const warn=slot.uncertain
        const status=text=>setLabel(warn?"check":text)
        let closed=false,active=null,awaiting=null,ready=false,timeout
        const connection=ctx.connection.state
        const online=()=>connection.getSnapshot()==='connected'
        const visible=()=>!closed&&online()&&!document.hidden&&ctx.sidebarRight.mounted.getSnapshot()===sessionId&&
          ctx.sidebarRight.tabsIn(sessionId).some(tab=>tab.kind===kind&&ctx.sidebarRight.isShowingIn(sessionId,tab.id))&&
          iframe.current?.checkVisibility({visibilityProperty:true})
        const {port1,port2}=new MessageChannel()
        const exchange=async(owner,kind,fields={})=>{
          await service
          const reply=await api.musicTogether.exchange(JSON.stringify({session:sessionId,owner,kind,...fields}))
          if(!reply.ok)throw Error(reply.error?.message||'exchange failed')
          return JSON.parse(reply.value)
        }
        // Repeat a possibly lost leave on recovery, scoped to our own old binding.
        const leave=owner=>exchange(owner,'leave').catch(()=>{})
        function retire(){
          if(!active)return
          clearTimeout(timeout)
          const owner=active
          slot.previous??=owner
          joined=false;active=null
          awaiting?.done({ok:false})
          if(online())void leave(owner)
        }
        function watch(){
          if(closed||!ready||slot.receiver!==receiver)return
          if(!online()){
            retire()
            setRetry(null)
            status('offline')
            return
          }
          if(active)return
          setRetry(null)
          status('connecting')
          active=crypto.randomUUID()
          void run(active)
        }
        const askFrame=message=>new Promise(resolve=>{
          const timer=setTimeout(()=>done({ok:false,error:'编辑器未响应，请核对当前曲谱。'}),Math.max(1,message.until-Date.now()))
          const done=value=>{clearTimeout(timer);awaiting=null;resolve(value)}
          awaiting={id:message.id,done}
          port1.postMessage(message)
        })
        async function run(owner){
          const current=()=>active===owner&&!closed&&online()&&slot.receiver===receiver
          function failed(reason){
            if(!current())return
            retire()
            status('offline')
            setRetry(()=>watch)
          }
          async function send(kind,fields,target=owner){
            const timer=setTimeout(()=>failed(),12000)
            timeout=timer
            try{return await exchange(target,kind,fields)}
            finally{clearTimeout(timer)}
          }
          try{
            if(slot.previous){
              await send('leave',{},slot.previous)
              if(!current())return
              delete slot.previous
            }
            const hello=await send('join')
            if(!current()){if(hello.ok)void leave(owner);return}
            if(!hello.ok){failed(hello.error);return}
            joined=true;status('connected')
            while(current()){
              const msg=await send('poll')
              if(!current())break
              if(msg.idle)continue
              if(!msg.id)throw Error('connection')
              const {id}=msg
              const claim=await send('claim',{id})
              if(!current())break
              if(!claim.ok)continue
              const staged=visible()&&await askFrame({kind:'prepare',id,expires:claim.expires,until:claim.expires})
              if(!current())break
              if(!staged?.ok||!visible()){
                await send('decline',{id})
                continue
              }
              const command=await send('dispatch',{id})
              if(!current())break
              if(!command.ok)continue
              const result=visible()?await askFrame({kind:'run',id,...command,until:claim.expires}):
                {ok:false,error:'编辑器未显示，未执行本次操作。'}
              if(current())await send('answer',{id,result})
            }
          }catch{failed()}
        }
        // A pagehide checkpoint follows queued edits on the same FIFO port.
        // Retire command handling immediately, but drain drafts until that marker.
        let resolveDrain,timer
        const drained=new Promise(resolve=>{resolveDrain=resolve})
        let joined=false
        const hide=()=>{port1.postMessage({kind:'hide'})}
        const receiver={drained,closing:false,finish,online:()=>joined&&visible(),hide}
        const onSwitch=()=>{if(ctx.sidebarRight.mounted.getSnapshot()!==sessionId)hide()}
        const unsubscribeSession=ctx.sidebarRight.mounted.subscribe(onSwitch)
        let shown=false
        const monitor=setInterval(()=>{
          const now=visible()
          if(shown&&!now)hide()
          shown=now
        },180)
        const sync=()=>port1.postMessage({kind:'locale',locale:language()})
        const unsubscribeLanguage=ctx.locale.subscribe(sync)
        slot.receiver=receiver
        const unsubscribe=connection.subscribe(watch)
        function finish(confirmed){
          if(slot.receiver!==receiver)return
          retire()
          clearTimeout(timer)
          clearInterval(monitor);unsubscribeLanguage();unsubscribeSession()
          port1.close()
          slot.receiver=null
          slot.uncertain=!confirmed
          resolveDrain()
        }
        port1.onmessage=({data,ports})=>{
          if(slot.receiver!==receiver)return
          if(data.draft)slot.draft=data.draft
          if(data.final){finish(!!data.draft);return}
          if(closed||data.draft||!iframe.current)return
          if(ready){
            if(data.id&&awaiting?.id===data.id)awaiting.done(data.result)
            return
          }
          if(!data.ready){setLabel('check');return}
          ready=true;sync()
          iframe.current.inert=false
          watch()
        }
        iframe.current.contentWindow.postMessage({kind:'music-together-port',draft:slot.draft},'*',[port2])
        return ()=>{
          closed=true;unsubscribe()
          receiver.closing=true
          if(slot.receiver===receiver)timer=setTimeout(()=>finish(false),750)
          retire()
        }
      }
      return h('div',{'data-music-together':'',style:{height:'100%',display:'flex',flexDirection:'column',minWidth:0}},
        h('div',{role:'status',style:{padding:'5px 12px',fontSize:12,opacity:.8}},text[label],retry&&h('button',{type:'button',onClick:retry},text.retry)),
        h('iframe',{ref:iframe,title:text.title,sandbox:'allow-scripts allow-downloads',allow:'autoplay',srcDoc,
          onLoad:e=>{e.currentTarget.inert=true;setEpoch(n=>n+1)},style:{border:0,width:'100%',minHeight:0,flex:'1 1 auto'}}))
    }
    const icon=()=>h('svg',{width:20,height:20,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinecap:'round'},h('path',{d:'M3 10v4m5-9v14m5-16v18m5-14v10m4-6v2'}))
    ctx.effect(()=>ctx.sidebarRightTabs.register({id:key,kind,title:()=>words().title,keepMounted:true,
      guide:[{id:kind,order:32,title:()=>words().title,description:()=>words().description,icon}]}))
    const slot='sidebar.right.pane.tab'
    ctx.effect(()=>ctx.slots.inject(slot,()=>ctx.slots.register({name:slot,key},Panel)))
  }}
}
