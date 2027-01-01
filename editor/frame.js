// The editor and its bounded local checkpoint stay in the same browser tab.
;(()=>{
  function connect(event){
    if(event.source!==parent||event.data?.kind!=='music-together-port'||event.ports.length!==1)return
    window.removeEventListener('message',connect)
    const port=event.ports[0]
    const saved=event.data.draft
    const studio=typeof StudioUI==='undefined'?null:StudioUI
    studio?.connect(event.data.studioDraft,studioDraft=>port.postMessage({studioDraft}))
    try{
      if(saved){
        editor=M.resume(saved)
        Object.assign(scope,saved.selection)
        selected=null;lastTap=null;dirty=saved.song.version>1
        page=Math.floor(scope.a/32)*32
        draw();pan(Math.floor((scope.a-page)/8))
        say(t.connected)
      }
    }catch{
      port.postMessage({ready:false})
      return
    }
    let previous='',staged=null
    function checkpoint(){
      if(gesture)return
      const s=editor.read(),next=JSON.stringify([s.instance,s.version,s.selection])
      if(next===previous)return
      previous=next
      port.postMessage({draft:editor.checkpoint()})
    }
    // Post committed field changes before a subsequent task can close the tab.
    document.addEventListener('change',checkpoint)
    const observer=new MutationObserver(checkpoint)
    for(const id of ['range','version'])observer.observe($(id),{childList:true})
    window.addEventListener('pagehide',()=>{
      observer.disconnect();studio?.stop()
      try{port.postMessage({final:true,draft:editor.checkpoint()})}
      catch{port.postMessage({final:true})}
    },{once:true})
    port.onmessage=async({data:{kind,id,input,expires,locale}})=>{
      if(kind==='locale'){translate(locale);studio?.locale(locale);return}
      if(kind==='hide'){cancelGesture();userStop();studio?.stop();staged=null;return}
      let result
      try{
        if(Date.now()>=expires)throw Error('Expired')
        if(kind==='prepare'){
          staged=id
          port.postMessage({id,result:{ok:true}})
          return
        }
        if(kind!=='run'||staged!==id)throw Error('Not prepared')
        staged=null
        if(input?.op==='studioRead')result=studio?studio.inspect():{ok:false,reason:'studioUnavailable'}
        else if(studio?.active())result={ok:false,reason:'studioActive'}
        else result=await musicDesk(input)
        checkpoint()
      }catch{result={ok:false,error:'编辑器未确认本次操作，请重新读取。'}}
      port.postMessage({id,result})
    }
    port.postMessage({ready:typeof musicDesk==='function'})
    checkpoint()
  }
  window.addEventListener('message',connect)
})()
