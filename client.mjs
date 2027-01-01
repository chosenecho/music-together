import {servePanel} from './controls.mjs'
import {dictionary} from './messages.mjs'
import {remote} from './wire.mjs'

const workspace={
  zh:['展开工作区','退出全屏，返回对话','工作站草稿未更新，请保存工程'],
  en:['Expand workspace','Exit fullscreen and return to chat','Studio draft not updated. Save the project.'],
  ja:['ワークスペースを広げる','全画面を終了して会話に戻る','下書きが更新されませんでした。プロジェクトを保存してください。'],
  es:['Ampliar espacio de trabajo','Salir de pantalla completa y volver al chat','Borrador sin actualizar. Guarda el proyecto.'],
  fr:['Agrandir l’espace de travail','Quitter le plein écran et revenir à la discussion','Brouillon non mis à jour. Enregistrez le projet.'],
  de:['Arbeitsbereich vergrößern','Vollbild beenden und zurück zum Chat','Entwurf nicht aktualisiert. Projekt speichern.'],
  ru:['Развернуть рабочую область','Выйти из полноэкранного режима и вернуться в чат','Черновик не обновлён. Сохраните проект.'],
  pt:['Expandir área de trabalho','Sair da tela cheia e voltar à conversa','Rascunho não atualizado. Salve o projeto.']
}

// Keep only bounded JSON, never a structured clone with uncounted binary buffers.
// Project validation belongs to the editor on restore.
function cacheStudio(slot,value){
  try{
    if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype)return false
    const json=JSON.stringify(value,(_,item)=>{
      if(item&&typeof item==='object'&&!Array.isArray(item)&&Object.getPrototypeOf(item)!==Object.prototype)
        throw Error('studioDraft')
      if(typeof item==='undefined'||(typeof item==='number'&&!Number.isFinite(item)))throw Error('studioDraft')
      return item
    })
    const limit=8*1024*1024
    if(json.length>limit||new TextEncoder().encode(json).length>limit)return false
    slot.studioJSON=json
    return true
  }catch{return false}
}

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
    function Panel({sessionId,useTabInfo}){
      const {sidebar,panel,tab}=useTabInfo()
      return sessionId?h(Editor,{sessionId,key:sessionId,sidebar,panel,tab}):null
    }
    function Editor({sessionId,sidebar,panel,tab}){
      const iframe=useRef(null)
      const toggleButton=useRef(null)
      useEffect(()=>{
        // A viewport resize can cover the live RC.2 composer without blurring it.
        if(tab.visible&&sidebar.fullscreen&&!panel.isFloating&&document.activeElement?.matches('[data-composer-input]'))
          toggleButton.current?.focus({preventScroll:true})
      },[tab.visible,sidebar.fullscreen,panel.isFloating])
      function toggle(){
        const side=ctx.sidebarRight
        const current=()=>!disposed&&!tab.signal.aborted&&side.mounted.getSnapshot()===sessionId
        if(!current()||!side.isShowingIn(sessionId,tab.id)||panel.isFloating)return
        if(!side.isFullscreen()){side.enterFullscreen();return}
        const binding=ctx.get('sessions')?.binding(sessionId)
        side.exitFullscreen()
        // Let the host finish the layout commit before restoring its own caret.
        requestAnimationFrame(()=>{
          if(current()&&!side.isFullscreen()&&binding&&ctx.get('sessions')?.binding(sessionId)===binding)
            ctx.get('conversation')?.input.for(binding.ctx).focus()
        })
      }
      const [label,setLabel]=useState('connecting')
      const [lang,setLang]=useState(language)
      useEffect(()=>ctx.locale.subscribe(()=>setLang(language())),[])
      const text=dictionary(lang)
      const actions=workspace[lang]??workspace.en
      const [draftError,setDraftError]=useState(false)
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
        setDraftError(!!slot.studioError)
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
          if(slot.receiver!==receiver||!data||typeof data!=='object')return
          if(data.draft)slot.draft=data.draft
          if(Object.hasOwn(data,'studioDraft')){
            slot.studioError=!cacheStudio(slot,data.studioDraft)
            if(!closed)setDraftError(slot.studioError)
          }
          if(data.final){finish(!!data.draft);return}
          if(closed||data.draft||Object.hasOwn(data,'studioDraft')||!iframe.current)return
          if(ready){
            if(data.id&&awaiting?.id===data.id)awaiting.done(data.result)
            return
          }
          if(!data.ready){setLabel('check');return}
          ready=true;sync()
          iframe.current.inert=false
          watch()
        }
        const studioDraft=slot.studioJSON?JSON.parse(slot.studioJSON):undefined
        iframe.current.contentWindow.postMessage({kind:'music-together-port',draft:slot.draft,studioDraft},'*',[port2])
        return ()=>{
          closed=true;unsubscribe()
          receiver.closing=true
          if(slot.receiver===receiver)timer=setTimeout(()=>finish(false),750)
          retire()
        }
      }
      return h('div',{'data-music-together':'',style:{height:'100%',display:'flex',flexDirection:'column',minWidth:0}},
        h('div',{style:{display:'flex',alignItems:'center',flexWrap:'wrap',gap:6,padding:'4px 8px',fontSize:12,overflowWrap:'anywhere'}},
          h('div',{role:'status',style:{flex:'1 1 150px',minWidth:0,opacity:.85}},draftError?actions[2]:text[label],retry&&h('button',{type:'button',onClick:retry},text.retry)),
          !panel.isFloating&&h('button',{ref:toggleButton,type:'button',onClick:toggle,'aria-expanded':sidebar.fullscreen,
            style:{font:'inherit',color:'inherit',background:'transparent',border:'1px solid currentColor',borderRadius:6,
              padding:'5px 9px',cursor:'pointer',maxWidth:'100%',whiteSpace:'normal',overflowWrap:'anywhere'}},actions[sidebar.fullscreen?1:0])),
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
