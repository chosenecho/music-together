import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {languages} from '../messages.mjs'

// Exercise the real panel without installing the host's Typert transport.
const hooks=registerHooks({load(url,context,next){
  if(url===new URL('../wire.mjs',import.meta.url).href)
    return {format:'module',source:'export const remote={}',shortCircuit:true}
  return next(url,context)
}})
const {start}=await import('../client.mjs').finally(()=>hooks.deregister())

function host(t){
  const observable=value=>({getSnapshot:()=>value,subscribe:()=>()=>{}})
  const events=[],frames=[],cleanups=[]
  const binding={ctx:{}}
  let Panel,session='A',full=false,lang='zh',current
  const side={
    mounted:{...observable(),getSnapshot:()=>session},
    isShowingIn:id=>session===id,isFullscreen:()=>full,
    enterFullscreen(){full=true;events.push('enter')},
    exitFullscreen(){full=false;events.push('exit')}
  }
  const ctx={
    sidebarRight:side,locale:{...observable(),getSnapshot:()=>({active:lang})},
    connection:{state:observable('offline')},
    remote:{$mount:async()=>()=>{}},inject:(_,fn)=>fn({remote:{}}),
    slots:{inject:(_,fn)=>fn(),register:(_,component)=>{Panel=component}},
    sidebarRightTabs:{register:()=>{}},
    effect(fn){cleanups.push(fn())},
    get:key=>key==='sessions'?{binding:()=>binding}:{input:{for(scope){
      assert.equal(scope,binding.ctx)
      return {focus:()=>events.push('focus')}
    }}}
  }
  const react={
    createElement:(type,props,...children)=>({type,props,children}),
    useRef:()=>({current:current.frame}),
    useState:init=>[typeof init==='function'?init():init===0?1:init,()=>{}],
    useEffect(fn){current.effects.push(fn())}
  }
  const doc=new EventTarget()
  Object.defineProperty(globalThis,'document',{configurable:true,value:doc})
  globalThis.requestAnimationFrame=fn=>frames.push(fn)
  start(()=>react,'').apply(ctx)
  t.after(async()=>{
    for(const cleanup of cleanups.reverse())await cleanup?.()
    delete globalThis.requestAnimationFrame
    delete globalThis.document
  })
  function mount(id,locale='zh',floating=false){
    session=id
    lang=locale
    const page=current={effects:[],frame:{contentWindow:{postMessage(data,origin,[port]){
      page.initial=data
      page.port=port
      cleanups.push(()=>port.close())
    }}},close(){for(const fn of page.effects)fn?.()}}
    const info={sidebar:{fullscreen:full},panel:{isFloating:floating},tab:{id:'music',visible:true,signal:new AbortController().signal}}
    const component=Panel({sessionId:id,useTabInfo:()=>info})
    const tree=component.type(component.props)
    page.button=tree.children[0].children[1]
    cleanups.push(page.close)
    return page
  }
  return {mount,events,flush:()=>frames.splice(0).forEach(fn=>fn()),switchTo:id=>{session=id}}
}

test('L2 工作区八语、原生全屏与延迟焦点只属于前台会话',t=>{
  const h=host(t),labels=new Set()
  for(const lang of languages){
    const page=h.mount(lang,lang)
    labels.add(page.button.children[0])
    assert.equal(page.button.props['aria-expanded'],false)
    page.button.props.onClick()
    const expanded=h.mount(lang,lang)
    labels.add(expanded.button.children[0])
    assert.equal(expanded.button.props['aria-expanded'],true)
    expanded.button.props.onClick()
    h.flush()
    assert.deepEqual(h.events.splice(0),['enter','exit','focus'])
  }
  assert.equal(labels.size,16)
  const page=h.mount('A')
  page.button.props.onClick()
  page.button.props.onClick()
  h.switchTo('B')
  page.button.props.onClick()
  h.flush()
  assert.deepEqual(h.events,['enter','exit'])
  assert.equal(h.mount('B','zh',true).button,false)
})

async function handoff(h,page,final){
  page.close()
  const next=h.mount('A')
  assert.equal(next.initial,undefined)
  page.port.postMessage({final:true,...final})
  for(let i=0;i<100&&!next.initial;i++)await new Promise(r=>setTimeout(r,5))
  assert.ok(next.initial)
  return next
}

test('L2 工作区草稿与旧谱独立，等待 pagehide 并隔离会话和过期端口',async t=>{
  const h=host(t),a=h.mount('A')
  a.port.postMessage({studioDraft:{version:1}})
  const b=h.mount('B')
  assert.equal(b.initial.studioDraft,undefined)
  b.port.postMessage({studioDraft:{version:7}})
  const next=await handoff(h,a,{draft:{song:1},studioDraft:{version:2}})
  assert.deepEqual(next.initial,{kind:'music-together-port',draft:{song:1},studioDraft:{version:2}})
  a.port.postMessage({studioDraft:{version:3}})
  next.port.postMessage({studioDraft:{version:4}})
  const last=await handoff(h,next,{draft:{song:2}})
  assert.deepEqual(last.initial.studioDraft,{version:4})
  assert.deepEqual(last.initial.draft,{song:2})
})

test('L2 工作区按 UTF-8 限制 8 MiB，拒绝越界与非 JSON 且保留上次草稿',async t=>{
  const h=host(t),page=h.mount('A')
  const limit=8*1024*1024
  const data='音'.repeat(Math.floor((limit-8)/3))
  const draft={x:data}
  assert.equal(Buffer.byteLength(JSON.stringify(draft)),limit)
  page.port.postMessage({studioDraft:draft})
  const cycle={}
  cycle.self=cycle
  for(const value of [{x:data+'a'},null,[],cycle,{x:new ArrayBuffer(8)},{x:Infinity}]){
    page.port.postMessage({studioDraft:value})
  }
  const next=await handoff(h,page,{draft:{song:3},studioDraft:42})
  assert.equal(next.initial.studioDraft.x.length,data.length)
  assert.equal(next.initial.draft.song,3)
})
