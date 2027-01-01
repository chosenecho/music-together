export function servePanel(ctx,exchange,sessions,kind){
  const side=ctx.sidebarRight
  let cancel,watching,refresh
  function watch(){
    const session=!document.hidden&&ctx.connection.state.getSnapshot()==='connected'?side.mounted.getSnapshot():undefined
    if(session===watching)return
    cancel?.()
    watching=session
    cancel=refresh=undefined
    if(!session)return
    const owner=crypto.randomUUID()
    const send=(kind,fields)=>exchange({kind,session,owner,...fields})
    const controller=new AbortController()
    refresh=()=>void send('panelLocale').catch(()=>{})
    let stopped=false
    const current=()=>!stopped&&!document.hidden&&side.mounted.getSnapshot()===session
    cancel=()=>{stopped=true;controller.abort();void send('panelLeave').catch(()=>{})}
    const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
    async function run(){
      while(current()){
        try{
          const {id,expires,busy}=await send('panelPoll')
          if(busy){await pause(600);continue}
          if(!id||!current())continue
          // DSH publishes the foreground session before React adopts its sidebar store.
          // Wait for that store, then claim again on the host before touching a tab.
          let release
          try{
            const timeout=AbortSignal.timeout(Math.max(1,Math.min(2000,expires-Date.now())))
            release=await side.retain(session,AbortSignal.any([controller.signal,timeout]))
            if(!current()||Date.now()>=expires)continue
            const {op}=await send('panelClaim',{id})
            if(!op||!current()||Date.now()>=expires)continue
            let ok=false
            const tab=side.tabsIn(session).find(t=>t.kind===kind)
            if(op==='open'){
              if(tab){
                side.selectIn(session,tab.id)
                if(!side.isShowingIn(session,tab.id)&&!side.isExpanded())side.toggleExpanded()
              }else side.openTabIn(session,kind,{key:kind})
              // Wait for join so a following read can actually reach the frame.
              for(let i=0;i<100&&current()&&Date.now()<expires;i++){
                if(sessions.get(session)?.receiver?.online()){ok=true;break}
                await pause(50)
              }
            }else if(op==='close'){
              if(!tab||!side.isShowingIn(session,tab.id))ok=true
              else if(side.active()?.id===tab.id){
                sessions.get(session)?.receiver?.hide()
                side.hide(tab.id)
                ok=!side.isShowingIn(session,tab.id)
              }
            }
            if(current())await send('panelAnswer',{id,ok})
          }catch{
            if(current())await send('panelDecline',{id})
          }finally{release?.()}
        }catch{await pause(800)}
      }
    }
    void run()
  }
  const a=side.mounted.subscribe(watch),b=ctx.connection.state.subscribe(watch)
  const unsubscribe=ctx.locale.subscribe(()=>refresh?.())
  document.addEventListener('visibilitychange',watch)
  watch()
  return ()=>{a();b();unsubscribe();cancel?.();document.removeEventListener('visibilitychange',watch)}
}
