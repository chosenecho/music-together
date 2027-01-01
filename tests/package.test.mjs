import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'
import {execFileSync} from 'node:child_process'
import {languages,dictionary} from '../messages.mjs'

const read=file=>readFileSync(file,'utf8').replaceAll('\r\n','\n')
const pkg=JSON.parse(read('package.json'))
test('L0 身份、八语字段、占位符和安装入口',()=>{
  assert.equal(pkg.name,'dsh-music-together')
  assert.equal(pkg.engines.dsh,'0.4.0-rc.2')
  assert.equal(pkg.repository,'https://github.com/ChosenEcho/music-together')
  assert.equal(pkg.icon,'./icons/icon.png')
  assert.equal(readFileSync('icons/icon.png').readUInt32BE(16),360)
  assert.ok(read(pkg.dsh.bundle.patch).includes(pkg.name))
  assert.ok(read('README.md').includes('https://github.com/ChosenEcho/try-together/blob/main/document/install-ai.md'))
  assert.deepEqual(languages,['zh','en','ja','es','fr','de','ru','pt'])
  for(const lang of languages){
    const t=dictionary(lang),meta=JSON.parse(read('locale/'+lang+'.json'))
    assert.deepEqual(meta,{meta:{title:t.title,description:t.description},tool:t.tool})
    for(const [key,value] of Object.entries(dictionary('en'))){
      assert.ok(t[key]?.trim(),key)
      assert.deepEqual(t[key].match(/\{\w+\}/g)?.sort(),value.match(/\{\w+\}/g)?.sort())
    }
    for(const [,key] of read('editor/index.html').matchAll(/data-(?:label|i)="(\w+)"/g))assert.ok(t[key])
  }
})
test('L2 安装包清单和实际客户端入口',()=>{
  const npm=process.env.npm_execpath
  const [pack]=JSON.parse(execFileSync(npm?process.execPath:'npm',[...(npm?[npm]:[]),'pack','--ignore-scripts','--dry-run','--json','--cache','.scratch/npm'],{encoding:'utf8'}))
  const files=pack.files.map(f=>f.path)
  for(const file of [...pkg.files.filter(f=>f!=='locale'),...languages.map(l=>'locale/'+l+'.json')])assert.ok(files.includes(file),file)
  assert.ok(files.every(f=>!f.startsWith('.')&&!f.includes('tests/')))
  assert.ok(files.includes('THIRD_PARTY_NOTICES.md'))
  const notices=read('THIRD_PARTY_NOTICES.md')
  for(const name of ['@deepseek-ai/dsh-typert-protocol','zod'])assert.ok(notices.includes('## '+name+' '))
  const bundle=read('bundle.js')
  assert.doesNotMatch(bundle,/LAB_DRUMS|globalThis\.musicDesk|[A-Z]:\\\\Users|together-studio/)
  let client
  new Script(bundle).runInNewContext({window:{__ModuleLoader__:{load:v=>client=v}},TextEncoder,TextDecoder,URL,AbortController,structuredClone,crypto})
  assert.equal(client.id,pkg.name)
  const plugin=client.factory(name=>{assert.equal(name,'react');return {}})
  assert.ok(plugin.inject.includes('sidebarRight'))
  const html=JSON.parse(bundle.slice(bundle.lastIndexOf('require,"<!doctype')+8,bundle.lastIndexOf(')\n}})')))
  assert.ok(html.includes('Content-Security-Policy'))
  assert.doesNotMatch(html,/<[^>]+\sautofocus\b/i)
  for(const file of ['engine.js','app.js','desk.js','frame.js','style.css'])assert.ok(html.includes(read('editor/'+file)))
  new Script(html.match(/<script>([\s\S]+)<\/script>/)[1])
})
import {servePanel} from '../controls.mjs'
import {MusicHub} from '../hub.mjs'
test('L2 侧栏仅复用当前会话音乐页，收起时保留其他标签',async()=>{
  const hub=new MusicHub(),events=new EventTarget()
  globalThis.document=events
  let expanded=false,active,stops=0
  const tabs=[{id:'book',kind:'other'}]
  const observable=value=>({subscribe:()=>()=>{},getSnapshot:()=>value})
  const side={
    retain:async()=>()=>{},mounted:observable('current'),tabsIn:()=>tabs,active:()=>active,
    openTabIn(session,kind){assert.equal(session,'current');active={id:'music',kind};tabs.push(active);expanded=true},
    selectIn(session,id){active=tabs.find(t=>t.id===id)},
    hide(){expanded=false},isShowingIn:(session,id)=>expanded&&active?.id===id,
    isExpanded:()=>expanded,toggleExpanded:()=>{expanded=!expanded}
  }
  const sessions=new Map([['current',{receiver:{online:()=>expanded,hide:()=>stops++}}]])
  const dispose=servePanel({locale:observable('zh'),sidebarRight:side,connection:{state:observable('connected')}},m=>hub.exchange(m),sessions,'music-together')
  async function perform(op){
    await new Promise(resolve=>setImmediate(resolve))
    const result=await hub.execute('current',{op})
    assert.equal(result.visible,op==='open')
  }
  try{
    await perform('open')
    await perform('close')
    assert.equal(stops,1)
    await perform('open')
    assert.equal(tabs.length,2)
    active=tabs[0]
    await perform('close')
    assert.equal(expanded,true)
    assert.equal(active.id,'book')
  }finally{dispose();hub.dispose();delete globalThis.document}
})
test('L2 首次打开先于监听，侧栏延迟挂载，换会话后不得补开',async()=>{
  globalThis.document=new EventTarget()
  const hub=new MusicHub()
  let session='first',locale='zh',onSwitch,onLocale,ready,opened=[]
  const side={
    mounted:{subscribe:fn=>{onSwitch=fn;return ()=>{}},getSnapshot:()=>session},
    retain:(id,signal)=>new Promise(resolve=>{
      ready=()=>resolve(()=>{})
      signal.addEventListener('abort',ready,{once:true})
    }),
    tabsIn:()=>[],openTabIn:id=>opened.push(id)
  }
  const ctx={sidebarRight:side,connection:{state:{getSnapshot:()=>'connected',subscribe:()=>()=>{}}},
    locale:{subscribe:fn=>{onLocale=fn;return ()=>{}}}}
  const sessions=new Map([['first',{receiver:{online:()=>true}}]])
  const first=hub.execute('first',{op:'open'})
  const dispose=servePanel(ctx,m=>hub.exchange({...m,locale}),sessions,'music-together')
  const tick=()=>new Promise(resolve=>setImmediate(resolve))
  try{
    await tick()
    assert.equal(hub.panels.language('first'),'zh')
    assert.deepEqual(opened,[])
    ready()
    assert.equal((await first).visible,true)
    await tick()
    locale='ja';onLocale()
    assert.equal(hub.panels.language('first'),'ja')
    const late=hub.execute('first',{op:'open'})
    await tick()
    session='second';onSwitch()
    assert.equal((await late).ok,false)
    session='first';onSwitch()
    await tick()
    assert.deepEqual(opened,['first'])
  }finally{dispose();hub.dispose();delete globalThis.document}
})
test('L2 监听空隙只交给原窗口，超时和取消不得延后打开',async()=>{
  const hub=new MusicHub()
  const send=(kind,fields={})=>hub.exchange({session:'s',owner:'a',kind,...fields})
  const foreign=hub.execute('another',{op:'open'})
  const poll=send('panelPoll')
  assert.equal((await foreign).ok,false)
  const result=hub.execute('s',{op:'open'})
  const {id}=await poll
  await send('panelClaim',{id})
  await send('panelAnswer',{id,ok:true})
  assert.ok((await result).ok)
  const next=hub.execute('s',{op:'open'})
  assert.ok((await send('panelPoll',{owner:'b'})).busy)
  const cmd=await send('panelPoll')
  assert.ok(cmd.id)
  await send('panelLeave')
  assert.equal((await next).ok,false)
  hub.panels.waitMs=20
  assert.equal((await hub.execute('s',{op:'open'})).ok,false)
  const controller=new AbortController()
  const pending=hub.execute('s',{op:'open'},{signal:controller.signal})
  controller.abort()
  assert.equal((await pending).ok,false)
  const final=send('panelPoll')
  await send('panelLeave')
  assert.equal((await final).id,undefined)
  hub.dispose()
})
