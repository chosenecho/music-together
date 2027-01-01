import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Script} from 'node:vm'
import M from '../editor/engine.js'
const all={a:0,b:128,track:'all'}
const sixth={a:80,b:96,track:'drums'}
const atBar=(s,a)=>s.notes.filter(n=>n.row>=8&&n.at>=a&&n.at<a+16)
const pattern=(s,a)=>atBar(s,a).map(({at,row,len,vol})=>[at-a,row,len,vol]).sort()
test('M04 手改、以最新快照接续、原请求重试与单步撤销',()=>{
  const ed=M.editor(M.demo()), initial=ed.read(), stale=M.copyBar(initial)
  const [a,b,...rest]=atBar(initial,112).filter(n=>n.row===8)
  const last=rest.at(-1)
  ed.apply(M.proposal(initial,[a.id,b.id,last.id],[{...last,at:127,vol:52}]),all)
  const manual=ed.read()
  assert.throws(()=>ed.apply(stale,sixth),/版本/)
  const copy=M.copyBar(manual)
  assert.equal(ed.apply(copy,sixth),3)
  assert.equal(ed.apply(copy,sixth),3)
  const result=ed.read()
  assert.deepEqual(pattern(result,80),pattern(manual,112))
  assert.notDeepEqual(pattern(initial,80),pattern(result,80))
  const untouched=s=>s.notes.filter(n=>n.row<8||n.at<80||n.at>=96)
  assert.deepEqual(untouched(result),untouched(manual))
  for(const n of atBar(result,80))assert.ok(!manual.notes.some(x=>x.id===n.id))
  ed.undo()
  assert.deepEqual(ed.read().notes,manual.notes)
  assert.equal(ed.read().version,4)
})
test('M04 跨界、不等长、越权和旧实例全部拒绝',()=>{
  const s=M.demo()
  s.notes.push({id:'cross',at:95,len:2,row:9,vol:45})
  assert.throws(()=>M.copyBar(s),/跨小节/)
  assert.throws(()=>M.copyBar(s,112,80,15),/完整/)
  const ed=M.editor(M.demo()), base=ed.read(), p=M.copyBar(base)
  assert.throws(()=>M.editor(base).apply(p,sixth),/切换/)
  p.add.push({...base.notes[0],id:'bad'})
  assert.throws(()=>ed.apply(p,sixth),/越界/)
  assert.deepEqual(ed.read(),base)
})
test('M02 单轨裁剪包含延音，终点不包含下一格',()=>{
  const s=M.demo()
  const track=M.render(s,0,128,'melody')
  assert.deepEqual(M.render(s,1,9,'melody'),track.slice(M.frame(s,1),M.frame(s,9)))
  assert.notDeepEqual(M.render(s,1,9,'drums'),M.render(s,1,9,'melody'))
})
test('M03 候选与采用分开，撤销恢复原始波形',()=>{
  const ed=M.editor(M.demo()), s=ed.read()
  const a=M.variant(s,sixth,'A'), b=M.variant(s,sixth,'B')
  assert.deepEqual(ed.read(),s)
  const audio=()=>M.render(ed.read(),80,96)
  const before=audio()
  ed.apply(b,sixth)
  assert.notDeepEqual(audio(),before)
  assert.throws(()=>ed.apply(a,sixth),/版本/)
  ed.undo()
  assert.deepEqual(audio(),before)
})
test('M05/M06 WAV 回读与 PCM 同源，单击声拖后一格恰好晚 6000 帧',()=>{
  const s=M.demo();s.bpm=120;s.notes=[{id:'hit',at:10,row:9,len:1,vol:85}]
  function onset(){
    const bytes=M.wav(s), v=new DataView(bytes.buffer)
    assert.equal(new TextDecoder().decode(bytes.slice(0,4)),'RIFF')
    assert.equal(v.getUint32(24,true),48000)
    assert.equal(v.getUint32(40,true),768000*2)
    const pcm=new Int16Array(bytes.buffer,44)
    const raw=M.render(s)
    assert.ok(raw.every((x,i)=>Math.round(x*32767)===pcm[i]))
    return pcm.findIndex(x=>x!==0)
  }
  const first=onset()
  assert.ok(first>=60000&&first<60010)
  s.notes[0].at++
  assert.equal(onset()-first,6000)
})
test('M06 曲谱数据重开，拒绝非法音符和重复编号',()=>{
  const s=M.demo()
  assert.deepEqual(M.parse(JSON.parse(JSON.stringify(s))),s)
  assert.throws(()=>M.parse({...s,notes:[...s.notes,s.notes[0]]}))
  assert.throws(()=>M.parse({...s,notes:[{...s.notes[0],row:-1}]}))
})
test('320、360、390 像素下半小节定位后每格完整可见，包括每小节首末格',()=>{
  const css=readFileSync('editor/'+'style.css','utf8')
  const width=Number(css.match(/\.roll #grid\{min-width:(\d+)px/)[1])
  assert.doesNotMatch(css,/(?:^|\n)#(?:grid|notes)\{[^}]*touch-action:none/)
  for(const viewport of [320,360,390]){
    const visible=viewport-16-46-2
    for(let i=0;i<128;i++){
      const cell=i%32, offset=M.halfBarOffset(Math.floor(cell/8),width,visible)
      const left=cell*width/32-offset
      assert.ok(left>=0&&left+width/32<=visible,viewport+'px 第 '+i+' 格')
    }
  }
})
test('选区或声部切走再返回，原快照提案不能写回，重读后可以采用',()=>{
  for(const away of [{...sixth,a:81},{...sixth,b:93},{...sixth,track:'all'}]){
    const ed=M.editor(M.demo())
    ed.select(sixth)
    const original=ed.read(), p=M.variant(original,sixth,'A')
    ed.select(away)
    ed.select(sixth)
    const current=ed.read()
    assert.deepEqual(current.selection,original.selection)
    assert.equal(current.selectionRevision,original.selectionRevision+2)
    assert.equal(current.version,original.version)
    assert.throws(()=>ed.apply(p,sixth),/选区已变/)
    assert.throws(()=>ed.apply(M.copyBar(original),sixth),/选区已变/)
    assert.deepEqual(ed.read(),current)
    ed.select({...sixth})
    assert.equal(ed.apply(M.variant(current,sixth,'B'),sixth),current.version+1)
  }
})
test('离线脚本可解析，控件引用存在',()=>{
  const html=readFileSync('editor/'+'index.html','utf8'), js=readFileSync('editor/'+'app.js','utf8')
  new Script(js)
  for(const [,id] of js.matchAll(/\$\('([^']+)'\)/g))assert.ok(html.includes('id="'+id+'"'),id)
})

// Run the three trusted scripts with local controls and a simulated audio clock.
// Browser permissions, speaker output and DSH transport are outside this harness.
import {createContext} from 'node:vm'
function deskHarness(){
  const nodes=new Map()
  const element=()=>({
    children:[],dataset:{},style:{},classList:{toggle(){},remove(){}},
    setAttribute(){},focus(){},append(n){this.children.push(n)},add(){},replaceChildren(){this.children=[]},
    clientWidth:896
  })
  const node=id=>{
    if(!nodes.has(id))nodes.set(id,element())
    return nodes.get(id)
  }
  const groups={}
  for(const [key,values] of Object.entries({mode:['','A','B'],track:['all','melody','drums']})){
    groups['[data-'+key+']']=values.map(value=>{
      const button=node(key+value)
      button.dataset[key]=value
      return button
    })
  }
  const document={getElementById:node,querySelector:node,querySelectorAll:q=>groups[q]||[],createElement:element}
  const listeners=new Map()
  class AudioContext {
    state='running'
    currentTime=0
    async resume(){}
    createBuffer(_,length,rate){return {duration:length/rate,copyToChannel(){}}}
    createBufferSource(){return {connect(){},start(){},stop(){}}}
  }
  const ctx=createContext({document,crypto,structuredClone,setTimeout,clearTimeout,performance:{now:()=>100},
    addEventListener:(type,fn)=>listeners.set(type,fn),
    AudioContext,Option:class {},requestAnimationFrame(){}})
  const run=code=>new Script(code).runInContext(ctx)
  run(readFileSync('messages.mjs','utf8').replaceAll('export ',''))
  for(const file of ['engine.js','app.js','desk.js'])run(readFileSync('editor/'+file,'utf8'))
  run("t=dictionary('zh')")
  const call=async x=>structuredClone(await run('musicDesk')(x))
  let requests=0
  const cmd=({instance,version,selectionRevision},op,args={})=>({
    op,instance,version,selectionRevision,request:'req-'+(++requests),...args
  })
  const read=(opts={})=>call({op:'read',...opts})
  const send=async(op,args={})=>call(cmd(await read(),op,args))
  return {run,call,cmd,read,send,node,blur:()=>listeners.get('blur')()}
}
function gridHarness(){
  const h=deskHarness(), {node}=h, grid=node('grid')
  let captured
  grid.setPointerCapture=id=>{captured=id}
  grid.hasPointerCapture=id=>id===captured
  grid.releasePointerCapture=()=>{captured=null}
  node('ruler').contains=target=>target.ruler
  node('notes').getBoundingClientRect=()=>({left:0,top:0,width:320,height:110})
  const point=(x,target=null,pointerId=1)=>({
    button:0,pointerId,clientX:x*10+1,clientY:1,pointerType:'touch',
    target:{ruler:target==='ruler',closest:()=>target==='ruler'?null:target}
  })
  return {...h,grid,point}
}
test('EDIT33 拖尺中途拒绝变奏和重播，松开后可停止并采用两节',async()=>{
  const {grid,point,node,read,send}=gridHarness()
  node('overview').children[6].onclick()
  grid.onpointerdown(point(0,'ruler'))
  grid.onpointermove(point(15))
  const half=await read()
  assert.deepEqual(half.selection,{a:96,b:112,track:'all'})
  for(const id of ['modeA','modeB','mode','take','play','loop','full','trackdrums','copy','open']){
    node(id).onclick({target:node(id)})
    assert.deepEqual(await read(),half,id)
  }
  assert.equal((await send('variant',{mode:'A'})).ok,false)
  grid.onpointermove(point(31))
  grid.onpointerup(point(31))
  await send('stop')
  assert.equal((await send('adopt')).ok,false)
  const full=await read()
  assert.deepEqual(full.selection,{a:96,b:128,track:'all'})
  assert.equal(full.version,half.version)
  node('modeA').onclick()
  const preview=await read()
  assert.equal(preview.mode,'A')
  node('play').onclick()
  node('take').onclick()
  const result=await read()
  assert.equal(result.version,full.version+1)
  const byId=notes=>Object.fromEntries(notes.map(n=>[n.id,n]))
  const original=byId(full.notes)
  assert.deepEqual(byId(result.notes),byId(preview.previewNotes))
  for(const start of [96,112])assert.ok(result.notes.some(n=>n.at>=start&&n.at<start+16&&
    n.vol!==original[n.id].vol))
})
test('EDIT33 停止不能重新授权已过期的候选',async()=>{
  const {send,run,read,node}=deskHarness()
  await send('select',sixth)
  const a=await send('variant',{mode:'A'})
  // Inject a stale revision independently of the UI gate.
  run('editor.previewChanged()')
  node('play').onclick()
  assert.equal((await read()).mode,'original')
  assert.equal((await send('adopt')).ok,false)
  assert.equal((await read()).version,a.version)
})
test('EDIT33 音符拖动中拒绝其他指针、键盘、视图和写入，取消后迟到抬手无效',async()=>{
  for(const end of ['onpointercancel','onlostpointercapture','blur']){
    const {grid,point,node,read,send,blur}=gridHarness()
    await send('tempo',{bpm:108})
    const first=()=>node('notes').children[0]
    const tap=()=>{grid.onpointerdown(point(0,first()));grid.onpointerup(point(0))}
    tap()
    const before=await read()
    assert.ok(before.selected)
    grid.onpointerdown(point(0,first()))
    grid.onpointermove(point(2))
    grid.onpointerdown(point(4,'ruler',2))
    grid.onlostpointercapture(point(4,null,2))
    grid.onpointerup(point(4,null,2))
    node('notes').children[1].onkeydown({key:'Delete',preventDefault(){}})
    node('overview').children[7].onclick()
    node('pan').children[2].onclick()
    for(const id of ['del','undo','modeA','play'])node(id).onclick()
    for(const [id,value] of Object.entries({tempo:95,len:2,vol:55})){
      node(id).value=value
      node(id).onchange({target:node(id)})
    }
    assert.equal(node('tempo').value,108)
    assert.equal(node('.scroll').scrollLeft,undefined)
    assert.deepEqual(await read(),before)
    if(end==='blur')blur()
    else grid[end](point(2))
    grid.onpointerup(point(2))
    assert.deepEqual(await read(),before)
    tap()
    assert.deepEqual(await read(),before)
    node('undo').onclick()
    assert.equal((await read()).bpm,112)
  }
})
test('EDIT33 空白横滑不加音，单点加音，双击仍可删除',async()=>{
  const {grid,point,node,read}=gridHarness()
  const before=await read()
  grid.onpointerdown(point(0))
  grid.onpointerup(point(5))
  assert.deepEqual(await read(),before)
  const x=Array.from({length:32},(_,i)=>i).find(i=>!before.notes.some(n=>n.row===0&&n.at<=i&&i<n.at+n.len))
  grid.onpointerdown(point(x))
  grid.onpointerup(point(x))
  const added=await read()
  assert.equal(added.notes.length,before.notes.length+1)
  for(let i=0;i<2;i++){
    const btn=node('notes').children.find(b=>b.dataset.id===added.selected)
    grid.onpointerdown(point(x,btn))
    grid.onpointerup(point(x))
  }
  assert.deepEqual((await read()).notes,before.notes)
})
test('只有相邻的原地两次点击才能删除，往返拖移、长按和长音异处点击不算',async()=>{
  for(const kind of ['back','back-first','far','hold','coalesced','wiggle','expired']){
    const {grid,node,point,read,run}=gridHarness()
    const before=await read()
    const n=before.notes.find(n=>n.at===0&&n.len>=3)
    const button=()=>node('notes').children.find(b=>b.dataset.id===n.id)
    const press=(i,x=0)=>{
      grid.onpointerdown(point(x,button()))
      if(kind==='back'&&i===1||kind==='back-first'&&i===0){
        grid.onpointermove(point(x+1))
        grid.onpointermove(point(x))
      }
      if(i===1&&kind==='hold')run('performance.now=()=>500')
      if(i===1&&kind==='wiggle')grid.onpointermove({...point(x),clientX:9.5})
      if(i===1&&kind==='coalesced')grid.onpointermove({...point(x),getCoalescedEvents:()=>[point(x+1)]})
      grid.onpointerup(point(x))
    }
    press(0)
    if(kind==='expired')run('performance.now=()=>460')
    press(1,kind==='far'?2:0)
    assert.deepEqual((await read()).notes,before.notes,kind)
    assert.equal((await read()).version,before.version,kind)
  }
})
test('移动、改速、改变选区、适配层播放或切换指针后，单击不得删音',async()=>{
  for(const interpose of ['move','tempo','scope','pointer','listen']){
    const {grid,node,point,read,send}=gridHarness()
    const add=point(0)
    grid.onpointerdown(add)
    grid.onpointerup(add)
    const after=await read(), id=after.selected
    const button=()=>node('notes').children.find(b=>b.dataset.id===id)
    const tap=(x,type='touch')=>{
      grid.onpointerdown({...point(x,button()),pointerType:type})
      grid.onpointerup({...point(x),pointerType:type})
    }
    tap(0)
    if(interpose==='move')button().onkeydown({key:'ArrowRight',preventDefault(){}})
    if(interpose==='tempo')node('tempo').onchange({target:{value:117}})
    if(interpose==='scope')node('trackmelody').onclick()
    if(interpose==='listen')assert.equal((await send('listen')).playing,true)
    const before=await read()
    const x=interpose==='move'?1:0
    assert.equal(before.notes.find(n=>n.id===id).at,x)
    tap(x,interpose==='pointer'?'mouse':'touch')
    assert.deepEqual((await read()).notes,before.notes,interpose)
  }
})
test('DESK 选区定位、延音投影与输入边界',async()=>{
  const {read,send,call,run}=deskHarness()
  assert.equal(readFileSync('editor/'+'index.html','utf8').includes('desk.js'),false)
  const sel=await send('select',{a:113,b:114,track:'melody'})
  assert.equal(sel.ok,true)
  assert.equal(run('page'),96)
  const s=await read()
  assert.equal(s.notes.length,1)
  assert.deepEqual(s.crossing,{left:[s.notes[0].id],right:[s.notes[0].id]})
  const d=await read({from:6,to:8,track:'drums'})
  assert.ok(d.notes.length&&d.notes.every(n=>n.row>=8&&n.at>=80))
  for(const x of [null,{op:'save'},{op:'listen'},{op:'constructor'},{op:'read',path:'x'},
    {op:'read',from:0},{op:'read',to:null},{op:'read',track:'bass'}]){
    const r=await call(x)
    assert.equal(r.ok,false)
    assert.match(r.error,/[一-龥]/)
  }
  assert.deepEqual(await read(),s)
})
test('DESK 局部编辑原子性、拒绝手改并发、切换保护',async()=>{
  const {read,send,run,cmd,call}=deskHarness()
  const s=await read(), n=s.notes.find(n=>n.row===8&&n.at===126)
  const args={a:112,b:128,track:'drums',remove:[n.id],add:[{row:8,at:127,len:1,vol:72}]}
  for(const bad of [{...args,a:127},{...args,remove:[n.id,n.id]},
    {...args,add:[{...args.add[0],id:'fake'}]},{...args,add:[{...args.add[0],at:124}]},
    {...args,add:[{...args.add[0],row:6}]},{...args,add:[{...args.add[0],len:2}]}]){
    assert.equal((await send('patch',bad)).ok,false)
    assert.deepEqual(await read(),s)
  }
  run('gesture={pointer:1}')
  assert.equal((await send('patch',args)).ok,false)
  run('gesture=null')
  const result=await send('patch',args)
  assert.equal(result.version,s.version+1)
  assert.notEqual(result.added[0].id,n.id)
  assert.equal((await call(cmd(s,'undo'))).ok,false)
  const pending=cmd(result,'tempo',{bpm:108})
  run('editor=M.editor(editor.read())')
  assert.equal((await call(pending)).ok,false)
})
test('DESK 复制、重复回执、冲突及撤销只回退一步',async()=>{
  const {read,call,cmd,send,run}=deskHarness()
  await send('tempo',{bpm:100})
  run(`{
    const hits=editor.read().notes.filter(n=>n.row===8&&n.at>=112)
    const last=hits.at(-1)
    patch([hits[1].id,hits[4].id,last.id],[{...last,at:127}])
  }`)
  const initial=await read()
  assert.notDeepEqual(pattern(initial,80),pattern(initial,112))
  const copy=cmd(initial,'copy',{from:8,to:6,track:'drums'})
  const [a,b]=await Promise.all([call(copy),call(copy)])
  assert.equal(a.version,initial.version+1)
  assert.deepEqual(a,b)
  assert.equal((await call({...copy,to:5})).ok,false)
  assert.equal((await read()).range.a,80)
  const full=()=>read({from:1,to:8,track:'all'})
  assert.deepEqual(pattern(await full(),80),pattern(initial,112))
  assert.equal((await send('undo')).version,a.version+1)
  assert.deepEqual((await full()).notes,initial.notes)
  assert.deepEqual(await call(copy),a)
  assert.equal((await full()).version,a.version+1)
})
test('DESK 试听不写谱，切换 A/B 后迟到的采用失效',async()=>{
  const {send,read,cmd,call,run}=deskHarness()
  await send('select',sixth)
  const s=await read()
  const a=await send('variant',{mode:'A'})
  assert.equal(a.playing,true)
  assert.equal(a.version,s.version)
  const old=cmd(a,'adopt')
  run("chooseVariant('B')")
  assert.equal((await call(old)).ok,false)
  assert.equal((await send('tempo',{bpm:89})).ok,false)
  const b=await read()
  assert.deepEqual(b.notes,s.notes)
  assert.notDeepEqual(b.previewNotes,b.notes)
  assert.equal((await send('adopt')).adopted,'B')
  assert.deepEqual((await read()).notes,b.previewNotes)
  assert.equal((await send('listen')).playing,true)
  assert.equal((await send('stop')).playing,false)
  assert.equal((await send('variant',{mode:'original'})).mode,'original')
})
test('DESK 音频恢复期间手改，迟到的试听不得重新启动',async()=>{
  const {run,call,cmd,read}=deskHarness()
  run('audio=new AudioContext(); audio.resume=()=>new Promise(r=>globalThis.finish=r)')
  const playing=call(cmd(await read(),'listen'))
  run('change(()=>editor.tempo(97));finish()')
  assert.equal((await playing).ok,false)
  assert.equal((await read()).playing,false)
  assert.equal((await read()).bpm,97)
})
test('DESK 音频权限不足不会报告播放成功或采用候选',async()=>{
  const {run,read,send}=deskHarness()
  run("audio=new AudioContext();audio.state='suspended'")
  const s=await read()
  const result=await send('variant',{mode:'A'})
  assert.equal(result.ok,false)
  assert.match(result.error,/音频权限/)
  const current=await read()
  assert.equal(current.playing,false)
  assert.equal(current.mode,'A')
  assert.equal(current.version,s.version)
  assert.deepEqual(current.notes,s.notes)
})
test('M2 主动停止使旧试听与采用失效，重读仍可采用；自然结束不抢序号',async()=>{
  const {read,send,call,cmd,run,node}=deskHarness()
  await send('select',sixth)
  const a=await send('variant',{mode:'A'})
  const delayed=['listen','variant','adopt'].map(op=>cmd(a,op,op==='variant'?{mode:'B'}:{}))
  node('play').onclick()
  for(const p of delayed)assert.equal((await call(p)).ok,false)
  const s=await read()
  assert.equal(s.selectionRevision,a.selectionRevision+1)
  assert.equal(s.mode,'A')
  assert.equal((await send('adopt')).adopted,'A')
  const b=await send('variant',{mode:'B'})
  run('source.onended()')
  assert.equal((await read()).selectionRevision,b.selectionRevision)
  assert.equal((await call(cmd(b,'adopt'))).ok,true)
  const c=await send('listen')
  await send('stop')
  assert.equal((await call(cmd(c,'listen'))).ok,false)
})
test('M2 候选采用报告真实改动与两端保留音，界面同步',async()=>{
  const {send,read,node}=deskHarness()
  await send('select',{a:1,b:7,track:'melody'})
  const s=await read()
  await send('variant',{mode:'A'})
  const result=await send('adopt')
  assert.equal(result.changed.length,1)
  assert.equal(result.changed[0].before.at,3)
  const after=await read()
  assert.deepEqual(after.notes.find(n=>n.at===3),result.changed[0].after)
  assert.deepEqual(result.preserved,s.notes.filter(n=>n.at!==3))
  assert.ok(result.preserved.every(n=>after.notes.some(x=>JSON.stringify(n)===JSON.stringify(x))))
  assert.match(node('status').textContent,/修改 1 个音符，保留 2 个跨界音/)
})
test('M2 面板选择不随 Tab 或 Shift 偷换，拖尺期间候选立即消失',async()=>{
  const {read,run,node,send}=deskHarness()
  const key=key=>({key,preventDefault(){}})
  node('notes').children[0].onkeydown(key('Enter'))
  const selected=(await read()).selected
  for(const name of ['Tab','Shift'])node('notes').children[1].onkeydown(key(name))
  assert.equal((await read()).selected,selected)
  node('del').onclick()
  assert.ok(!(await read()).notes.some(n=>n.id===selected))
  await send('select',{a:0,b:16,track:'all'})
  await send('variant',{mode:'A'})
  node('grid').setPointerCapture=()=>{}
  node('ruler').contains=()=>true
  node('notes').getBoundingClientRect=()=>({top:0,left:0,width:320,height:110})
  node('grid').onpointerdown({button:0,pointerId:1,clientX:30,clientY:0,target:{closest:()=>null}})
  assert.equal((await read()).mode,'original')
  assert.equal(node('take').disabled,true)
  assert.equal(node('clock').value,'01 . 04')
  assert.equal(run('candidate'),null)
})
test('M2 迟到开谱不能覆盖换轨、试听、手势及后发打开',async()=>{
  const {node,send,run,read}=deskHarness()
  function pending(bpm){
    let finish
    const text=new Promise(resolve=>{finish=()=>resolve(JSON.stringify({...M.demo(),bpm}))})
    const done=node('file').onchange({target:{files:[{size:100,text:()=>text}]}})
    return async()=>{finish();await done}
  }
  const first=pending(71)
  await send('select',{a:0,b:16,track:'drums'})
  await first()
  assert.equal((await read()).selection.track,'drums')
  const second=pending(72)
  await send('listen')
  await second()
  assert.equal((await read()).playing,true)
  const third=pending(73)
  run('stop();gesture={pointer:1}')
  await third()
  run('gesture=null')
  assert.equal((await read()).bpm,112)
  const older=pending(74), newer=pending(75)
  await older()
  assert.equal((await read()).bpm,112)
  await newer()
  assert.equal((await read()).bpm,75)
})
test('M2 版本上限失败不损坏历史，撤销后仍能保存和重开',()=>{
  const ed=M.editor({...M.demo(),version:1e12-60})
  for(let i=0;i<60;i++)ed.tempo(90+i)
  const before=ed.read()
  assert.throws(()=>ed.tempo(99),/上限/)
  assert.deepEqual(ed.read(),before)
  for(let i=0;i<60;i++)ed.undo()
  const saved=M.parse(ed.read())
  assert.equal(saved.version,1e12+60)
  assert.equal(M.editor(saved).read().bpm,112)
  assert.equal(ed.canUndo(),false)
})
test('M2 两次选区调整和三次键盘改选后为 v4 和选区序号 5',async()=>{
  const {node,read,send,run}=deskHarness()
  node('overview').children[7].onclick()
  await send('select',{a:112,b:128,track:'drums'})
  for(const at of [114,120]){
    const note=(await read()).notes.find(n=>n.at===at&&n.row===8)
    node('notes').children.find(b=>b.dataset.id===note.id).onkeydown({key:'Delete',preventDefault(){}})
  }
  const last=(await read()).notes.find(n=>n.at===126&&n.row===8)
  node('notes').children.find(b=>b.dataset.id===last.id).onkeydown({key:'ArrowRight',preventDefault(){}})
  const s=await read()
  assert.deepEqual([s.version,s.selectionRevision],[4,5])
})

test('M3 手改后复制，重挂撤销只回退复制，旧实例请求和回执失效',()=>{
  const ed=M.editor(M.demo())
  ed.select(sixth)
  const s=ed.read(), hits=atBar(s,112).filter(n=>n.row===8), last=hits.at(-1)
  ed.apply(M.proposal(s,[hits[1].id,hits[4].id,last.id],[{...last,at:127}]),all)
  const manual=ed.read(), copy=M.copyBar(manual)
  ed.apply(copy,sixth)
  const saved=ed.checkpoint(), pending=M.copyBar(ed.read())
  const a=M.resume(structuredClone(saved)), b=M.resume(JSON.parse(JSON.stringify(saved)))
  assert.deepEqual(a.checkpoint(),saved)
  assert.deepEqual(b.checkpoint(),saved)
  assert.equal(new Set([ed,a,b].map(x=>x.read().instance)).size,3)
  for(const p of [copy,pending,M.copyBar(b.read())])assert.throws(()=>a.apply(p,sixth),/切换/)
  assert.deepEqual(a.checkpoint(),saved)
  a.undo()
  assert.deepEqual(a.read().notes,manual.notes)
  assert.equal(a.read().version,saved.song.version+1)
  assert.deepEqual(b.checkpoint(),saved)
  a.tempo(88)
  const next=M.resume(a.checkpoint())
  next.undo();next.undo()
  assert.deepEqual(next.read().notes,s.notes)
  assert.equal(next.canUndo(),false)
  saved.song.notes[0].vol=2
  saved.history[0].notes.length=0
  saved.selection.a=0
  assert.deepEqual(ed.checkpoint(),b.checkpoint())
})
test('M3 未采用试听及实例信息不进入快照，曲谱和 WAV 仍为正式版',async()=>{
  const {run,send}=deskHarness()
  await send('select',sixth)
  const saved=run('editor.checkpoint()')
  assert.equal((await send('variant',{mode:'B'})).ok,true)
  const active=run('editor.checkpoint()')
  assert.deepEqual(Object.keys(active).sort(),['history','selection','song'])
  assert.deepEqual(active,saved)
  const current=M.resume(active).read()
  assert.deepEqual(M.parse(current),saved.song)
  assert.deepEqual(M.wav(current),M.wav(saved.song))
})
test('M3 拒绝混入指令、错谱、越界选区、脏音符、历史逆序或缺项',()=>{
  const ed=M.editor(M.demo())
  ed.tempo(93);ed.tempo(105)
  const initial=ed.checkpoint()
  for(const alter of [
    c=>c.instance='old',c=>c.command='undo',c=>c.song.candidate={},
    c=>c.history[0].id='other',c=>c.history.reverse(),
    c=>c.history[1].version=c.song.version,c=>c.history[1].version=1,
    c=>c.history.length=61,c=>delete c.history[1],
    c=>c.selection.a=-1,c=>c.selection.b=129,c=>c.selection.track='hidden',
    c=>c.history[1].notes[0].len=0,c=>c.song.notes[1].id=c.song.notes[0].id,
    c=>c.song.notes[0].url='x',c=>delete c.song.notes[0],
    c=>c.song.version=1e12+60,c=>c.song.bpm=NaN
  ]){
    const saved=ed.checkpoint()
    alter(saved)
    assert.throws(()=>M.resume(saved),String(alter))
  }
  let invoked=false
  const data=ed.checkpoint()
  Object.defineProperty(data.history[0].notes[0],'id',{get(){invoked=true}})
  assert.throws(()=>M.resume(data))
  assert.equal(invoked,false)
  assert.deepEqual(ed.checkpoint(),initial)
})
test('M4 解析与编辑器拒绝首、中、末缺项及其 JSON 空值',()=>{
  const song=M.demo()
  for(const i of [0,Math.floor(song.notes.length/2),song.notes.length-1]){
    const sparse=structuredClone(song)
    delete sparse.notes[i]
    for(const input of [sparse,JSON.parse(JSON.stringify(sparse))]){
      assert.throws(()=>M.parse(input),/音符列表/)
      assert.throws(()=>M.editor(input),/音符列表/)
    }
  }
})
test('M4 正常样例与无音符曲谱通过导入、快照及恢复往返',()=>{
  const song=M.demo()
  for(const score of [song,{...song,notes:[]}]){
    const ed=M.editor(JSON.parse(JSON.stringify(score)))
    const saved=ed.checkpoint()
    assert.deepEqual(saved.song,score)
    assert.deepEqual(M.resume(saved).checkpoint(),saved)
  }
})
test('M3 最近六十步保留，临界版本连续重挂后仍可撤销和导出',()=>{
  const ed=M.editor({...M.demo(),version:1e12-62})
  for(let i=0;i<62;i++)ed.tempo(80+i)
  const saved=ed.checkpoint()
  assert.equal(saved.history.length,60)
  assert.equal(saved.history[0].bpm,81)
  const a=M.resume(saved)
  a.undo()
  const b=M.resume(a.checkpoint())
  while(b.canUndo())b.undo()
  assert.equal(b.read().version,1e12+60)
  assert.equal(M.parse(M.resume(b.checkpoint()).read()).bpm,81)
})

import {crc32} from 'node:zlib'
function checkZip(zip,base,files){
  const end=zip.length-22
  const word=p=>zip.readUInt16LE(p), long=p=>zip.readUInt32LE(p)
  assert.equal(long(end),0x06054b50)
  assert.equal(long(end+4),0)
  assert.equal(long(end+8),0x00020002)
  assert.equal(word(end+20),0)
  const start=long(end+16)
  assert.equal(start+long(end+12),end)
  let central=start, local=0
  for(const ext of ['json','wav']){
    const name=base+'.'+ext, data=files.get(name)
    assert.equal(long(central),0x02014b50)
    assert.equal(long(central+42),local)
    assert.equal(long(local),0x04034b50)
    assert.deepEqual(zip.subarray(local+4,local+30),zip.subarray(central+6,central+32))
    assert.equal(word(local+6),0x800)
    assert.equal(word(local+8),0)
    assert.equal(long(local+10),33<<16)
    assert.equal(long(local+14),crc32(data))
    assert.equal(long(local+18),data.length)
    assert.equal(long(local+22),data.length)
    const n=word(local+26)
    assert.equal(word(local+28),0)
    assert.equal(long(central+32),0)
    assert.equal(zip.toString('utf8',local+30,local+30+n),name)
    assert.equal(zip.toString('utf8',central+46,central+46+n),name)
    local+=30+n
    assert.deepEqual(zip.subarray(local,local+data.length),data)
    local+=data.length
    central+=46+n
  }
  assert.equal(central,end)
  assert.equal(local,start)
}
function exportHarness(){
  const h=deskHarness(), files=new Map()
  Object.assign(h.run('globalThis'),{TextEncoder,Blob,URL:{createObjectURL:blob=>blob},
    setTimeout:(fn,delay)=>delay===30000?undefined:setTimeout(fn,delay)})
  const doc=h.run('document'), create=doc.createElement
  doc.createElement=tag=>tag!=='a'?create(tag):({click(){
    assert.ok(!files.has(this.download))
    files.set(this.download,this.href)
  }})
  return {...h,files}
}
test('M06 打包只读一次正式谱，鼓轨循环试听 A 与采用后分别比对原下载',async()=>{
  const {node,send,read,run,files}=exportHarness()
  const initial=await read()
  const separate=()=>{node('save').onclick();node('wav').onclick()}
  separate()
  assert.equal((await send('select',{...sixth,b:88})).ok,true)
  node('loop').onclick({target:node('loop')})
  const result=await send('variant',{mode:'A'})
  assert.equal(result.playing,true,result.error)
  const active=run('source')
  const before=await read()
  assert.ok(before.previewNotes)
  run('let reads=0;const originalRead=editor.read;editor.read=()=>{reads++;return originalRead()}')
  node('bundle').onclick()
  assert.equal(run('reads'),1)
  assert.equal(run('source'),active)
  assert.equal(active.loop,true)
  assert.deepEqual(await read(),before)
  const verify=async version=>{
    for(const [name,file] of files){
      if(file instanceof Blob)files.set(name,Buffer.from(await file.arrayBuffer()))
    }
    const base='score-v'+version
    assert.equal(JSON.parse(files.get(base+'.json')).version,version)
    checkZip(files.get(base+'.zip'),base,files)
  }
  await verify(initial.version)
  assert.equal((await send('adopt')).ok,true)
  separate()
  node('bundle').onclick()
  await verify(initial.version+1)
  assert.equal(files.size,6)
})
test('M06 损坏曲谱不触发下载',()=>{
  const {node,run,files}=exportHarness()
  run('const bad=editor.read();bad.notes[0]=null;editor.read=()=>bad')
  node('bundle').onclick()
  assert.equal(files.size,0)
  assert.match(node('status').textContent,/音符/)
})
import {MusicHub} from '../hub.mjs'
test('L2 会话隔离、手改优先、循环、复制及下载回执',async()=>{
  const h=exportHarness(),hub=new MusicHub()
  const send=(kind,data={})=>hub.exchange({kind,session:'one',owner:'mine',...data})
  await send('join')
  await send('join',{session:'two'})
  assert.equal((await send('join',{owner:'other'})).ok,false)
  async function command(args){
    const reply=hub.execute('one',args)
    const {id}=await send('poll')
    assert.ok((await send('claim',{id})).ok)
    const {input}=await send('dispatch',{id})
    await send('answer',{id,result:await h.call(input)})
    return reply
  }
  const read=()=>command({op:'read',from:8,to:8,track:'drums'})
  const first=await read()
  assert.ok(first.view&&first.notes.every(n=>n.row>=8&&n.at>=112))
  const copy={op:'copy',view:first.view,from:8,to:6,track:'drums'}
  assert.equal((await hub.execute('two',copy)).ok,false)
  h.run('editor.tempo(123)')
  assert.equal((await command(copy)).ok,false)
  assert.equal((await command({...copy,view:(await read()).view})).version,3)
  assert.equal((await command({op:'loop',enabled:true,view:(await read()).view})).looping,true)
  const result=await command({op:'export',format:'json',view:(await read()).view})
  assert.ok(result.downloadRequested)
  assert.equal(JSON.parse(await h.files.get(result.filename).text()).bpm,123)
  await send('leave')
  assert.equal((await hub.execute('one',copy)).ok,false)
  hub.dispose()
})
test('L2 前台控制的会话、取消与过期检查',async()=>{
  let now=1
  const hub=new MusicHub({clock:()=>now})
  hub.panels.waitMs=25
  const send=(kind,data={})=>hub.exchange({session:'one',owner:'here',kind,...data})
  for(const op of ['open','close']){
    const listener=send('panelPoll')
    assert.equal((await hub.execute('two',{op})).ok,false)
    const result=hub.execute('one',{op}),{id}=await listener
    assert.deepEqual(await send('panelClaim',{id,owner:'wrong'}),{})
    assert.equal((await send('panelClaim',{id})).op,op)
    await send('panelAnswer',{id,ok:true})
    assert.equal((await result).visible,op==='open')
  }
  const controller=new AbortController(),listener=send('panelPoll')
  const result=hub.execute('one',{op:'open'},{signal:controller.signal})
  const {id}=await listener
  now+=9000
  assert.deepEqual(await send('panelClaim',{id}),{})
  controller.abort()
  assert.equal((await result).ok,false)
  hub.dispose()
})
test('L2 变奏采用前拒绝小节或声部覆盖不足的读数，完整重读可采用',async t=>{
  const h=deskHarness(),hub=new MusicHub({pollMs:10})
  t.after(()=>hub.dispose())
  const send=(kind,data={})=>hub.exchange({kind,session:'music',owner:'panel',...data})
  await send('join')
  async function command(args){
    const reply=hub.execute('music',args)
    const {id}=await send('poll')
    assert.ok(id)
    await send('claim',{id})
    const {input}=await send('dispatch',{id})
    await send('answer',{id,result:await h.call(input)})
    return reply
  }
  const initial=await command({op:'read'})
  assert.equal((await command({op:'variant',mode:'A',view:initial.view})).mode,'A')
  for(const filter of [{from:8,track:'drums'},{from:8,track:'all'},{track:'drums'}]){
    const partial=await command({op:'read',...filter})
    assert.ok(partial.view)
    const reply=hub.execute('music',{op:'adopt',view:partial.view})
    assert.deepEqual(await send('poll'),{idle:true})
    assert.equal((await reply).ok,false)
  }
  const current=await command({op:'read'})
  assert.equal(current.version,initial.version)
  assert.equal((await command({op:'adopt',view:current.view})).adopted,'A')
})
test('L2 指针和键盘改选音符后拒绝旧删除请求',async()=>{
  for(const keyboard of [false,true]){
    const {grid,point,node,read,cmd,call}=gridHarness()
    const pick=i=>{
      const button=node('notes').children[i]
      if(keyboard)button.onkeydown({key:'Enter',preventDefault(){}})
      else {grid.onpointerdown(point(i,button));grid.onpointerup(point(i))}
    }
    pick(0)
    const a=await read()
    assert.ok(a.selected)
    pick(1)
    const b=await read()
    assert.ok(b.selected&&b.selected!==a.selected)
    assert.equal(b.version,a.version)
    const patch={...all,remove:[a.selected],add:[]}
    assert.equal((await call(cmd(a,'patch',patch))).ok,false)
    assert.deepEqual(await read(),b)
    assert.equal((await call(cmd(b,'patch',patch))).ok,true)
  }
})
test('L2 手动循环使旧请求失效，继续播放并允许重读后采用',async()=>{
  const {node,send,read,call,cmd,run}=deskHarness()
  await send('variant',{mode:'B'})
  const before=await read(),active=run('source')
  node('loop').onclick()
  assert.equal(run('source'),active)
  assert.equal(active.loop,true)
  assert.equal((await call(cmd(before,'loop',{enabled:false}))).ok,false)
  node('loop').onclick()
  assert.equal(active.loop,false)
  assert.equal((await call(cmd(before,'adopt'))).ok,false)
  assert.equal((await send('adopt')).adopted,'B')
})

import {registerHooks} from 'node:module'
import {project as projectScore} from '../projection.mjs'
async function factsTool(t,frameCall){
  // Substitute only host registration. Execute the installed tool, mailbox and editor.
  const modules={
    '@deepseek-ai/cordis':"export const Service={init:'init'}",
    '@deepseek-ai/dsh-tools':'export const defineTool=x=>x',
    '@deepseek-ai/dsh-typert-protocol':'export class TypertRemoteService{constructor(ctx){this.ctx=ctx}};export const Remote=()=>()=>{},principalOf=()=>null'
  }
  const hooks=registerHooks({resolve(name,ctx,next){
    return Object.hasOwn(modules,name)?{url:'data:text/javascript,'+encodeURIComponent(modules[name]),shortCircuit:true}:next(name,ctx)
  }})
  const {default:Plugin}=await import('../index.mjs').finally(()=>hooks.deregister())
  let tool
  const plugin=new Plugin({effect:f=>f(),tools:{register:x=>{tool=x}}})
  await plugin.init()
  t.after(()=>plugin.hub.dispose())
  const send=async(kind,fields)=>JSON.parse(await plugin.exchange(JSON.stringify({session:'s',owner:'panel',kind,...fields})))
  await send('join')
  const h=deskHarness()
  async function ask(args,transform=x=>x){
    const answer=tool.execute(args,{agent:{session:{id:'s'}}})
    if(!plugin.hub.entries.get('s')?.pending)return JSON.parse(tool.output.render(null,await answer)[0].text)
    const {id}=await send('poll')
    await send('claim',{id})
    const {input}=await send('dispatch',{id})
    if(transform===null)await send('leave')
    else await send('answer',{id,result:transform(await (frameCall??h.call)(input))})
    return JSON.parse(tool.output.render(null,await answer)[0].text)
  }
  return {...h,ask,tool}
}
test('FACTS M1 两次擦除、拖移、模型撤销及越界过滤到工具文本',async t=>{
  const {run,ask,read}=await factsTool(t)
  const query={op:'read',from:1,track:'drums',recent:true}
  const [a,b,c]=atBar(await read(),0)
  run('for(const n of editor.read().notes.filter(n=>n.row===8).slice(0,2))patch([n.id],[])')
  run('const hit=editor.read().notes.find(n=>n.row===8);patch([hit.id],[{...hit,at:5}])')
  const r=await ask(query)
  assert.deepEqual(r.recent.edits.map(e=>[e.origin,e.version,e.removed[0].id,e.added[0]?.at]),
    [['manual',2,a.id,undefined],['manual',3,b.id,undefined],['manual',4,c.id,5]])
  assert.equal((await ask({op:'undo',view:r.view})).ok,true)
  const undo=(await ask(query)).recent.edits.at(-1)
  assert.equal(undo.origin,'model')
  assert.deepEqual(undo.added,[c])
  assert.equal(undo.removed[0].at,5)
  run('patch([hit.id],[{...hit,at:17}])')
  const partial=await ask(query)
  assert.deepEqual(partial.recent.edits.at(-1).added,[])
  assert.deepEqual((await ask({...query,track:'melody'})).recent.edits,[])
  assert.equal((await ask({op:'read'})).recent,undefined)
  const bad=await ask(query,x=>{x.recent.edits[0].removed[0].at=72;return x})
  assert.equal(bad.ok,false)
  run('editor=M.resume(editor.checkpoint())')
  assert.deepEqual((await ask(query)).recent,{sinceVersion:6,priorUnavailable:true,truncated:false,edits:[]})
  run('editor=M.editor(M.demo())')
  assert.deepEqual((await ask(query)).recent.edits,[])
})
test('FACTS M1 版本与音符预算、虚假来源和历史反推校验',async()=>{
  const {run,read}=deskHarness(),q={op:'read',recent:true}
  run('patch(editor.read().notes.map(n=>n.id),[])')
  const big=await read({recent:true})
  assert.equal(big.recent.truncated,true)
  assert.deepEqual(big.recent.edits,[])
  run('for(let i=0;i<18;i++)patch([],[{id:"n"+i,at:i,row:0,len:1,vol:70}])')
  const full=await read({recent:true})
  assert.equal(projectScore(q,full).recent.edits.length,16)
  assert.equal(full.recent.truncated,true)
  full.recent.edits[0].origin='other'
  assert.throws(()=>projectScore(q,full))
  full.recent.edits[0].origin='manual'
  full.recent.edits[0].added[0].vol=12
  assert.throws(()=>projectScore(q,full))
})
test('FACTS M2 失败现场、错误隔离、重开、未确认与工作站只读工具',async t=>{
  const {ask,run}=await factsTool(t)
  const first=await ask({op:'read'})
  run("audio=new AudioContext();audio.resume=()=>Promise.reject(Error('private'))")
  const failed=await ask({op:'variant',mode:'A',view:first.view},x=>({...x,error:'private',notes:['private'],view:'private'}))
  assert.equal(failed.ok,false)
  assert.equal(failed.reason,'playbackFailed')
  assert.equal(failed.state.mode,'A')
  assert.equal(failed.state.playing,false)
  assert.equal(failed.state.playhead,null)
  assert.equal(failed.state.selectionRevision,first.selectionRevision+1)
  assert.equal(failed.state.version,first.version)
  assert.doesNotMatch(JSON.stringify(failed),/private|instance|notes|view/)
  const next=await ask({op:'read'})
  const mismatch=await ask({op:'variant',mode:'B',view:next.view},x=>({...x,mode:'original'}))
  assert.equal(mismatch.reason,'unconfirmed')
  assert.equal(mismatch.state,undefined)
  const stale=await ask({op:'listen',view:first.view})
  assert.equal(stale.reason,'stale')
  assert.equal(stale.state.mode,'B')
  const forged=await ask({op:'listen',view:first.view},x=>({...x,reason:'private'}))
  assert.equal(forged.reason,'unconfirmed')
  assert.equal(forged.state,undefined)
  const before=await ask({op:'read'})
  run('audio.resume=async()=>{change(()=>editor.tempo(97))}')
  const interrupted=await ask({op:'listen',view:before.view})
  assert.equal(interrupted.reason,'interrupted')
  assert.equal(interrupted.state.bpm,97)
  assert.equal(interrupted.state.mode,'original')
  assert.equal(interrupted.state.playing,false)
  run('editor=M.editor(M.demo())')
  const reopened=await ask({op:'listen',view:first.view})
  assert.equal(reopened.reason,'reopened')
  assert.equal(reopened.state,undefined)
  const {default:A}=await import('../editor/analysis.js')
  const pcm=Float32Array.of(1,0)
  const summary=A.inspect({format:'studio-1',version:3,bpm:120,bars:1,tracks:[
    {voice:'pluck',notes:[],automation:[],mute:false,solo:false,id:'private'}]},'private',A.block(pcm,pcm,3,50))
  assert.deepEqual(await ask({op:'studioRead'},()=>({...summary,view:'private'})),summary)
  const lost=await ask({op:'read'},null)
  assert.equal(lost.reason,'unconfirmed')
  assert.equal(lost.state,undefined)
})

test('FACTS M2 同版矛盾与虚假过期不转发，独立播放变化保留',async t=>{
  const {ask,run}=await factsTool(t)
  const {view}=await ask({op:'read'})
  assert.ok((await ask({op:'listen',view})).ok)
  run('gesture={pointer:1}')
  const request={op:'listen',view}
  const busy=await ask(request)
  assert.equal(busy.reason,'editing')
  assert.equal(busy.state.playing,true)
  for(const change of [{version:2},{selectionRevision:1},{reason:'invalid'},{bpm:179},{mode:'B'},{canUndo:true},{selection:{a:0,b:1,track:'all'}},{reason:'stale'}]){
    const result=await ask(request,x=>({...x,...change}))
    assert.equal(result.reason,'unconfirmed',JSON.stringify(change))
    assert.ok(!('state' in result))
  }
  run('gesture=null;change(()=>editor.tempo(97))')
  const stale=await ask(request)
  assert.equal(stale.reason,'stale')
  assert.equal(stale.state.bpm,97)
})
test('FACTS M2 执行前明确拒绝与未知失败分开且不透传文本',async t=>{
  const {ask}=await factsTool(t)
  const {view}=await ask({op:'read'})
  const broken=await ask({op:'read',recent:true},x=>({...x,recent:null}))
  assert.equal(broken.reason,'unconfirmed')
  assert.ok(!('state' in broken))
  const lost=await ask({op:'tempo',view,bpm:98},({selectionRevision,...x})=>x)
  assert.equal(lost.reason,'unconfirmed')
  assert.ok(!('state' in lost))
  const current=await ask({op:'read'})
  assert.equal(current.bpm,98)
  assert.equal(current.version,2)
  for(const args of [{op:'read',from:9},{op:'variant',view:current.view},
    {op:'copy',view:current.view,track:'drums',from:1,to:1},
    ...[2,0].map(at=>({op:'patch',view:current.view,a:0,b:1,track:'all',remove:[],add:[{at,len:2,row:3,vol:70}]})),
    {op:'tempo',view:current.view,bpm:181},{op:'select',view:current.view,a:0,b:129,track:'all'}]){
    const result=await ask(args,x=>({...x,error:'private'}))
    assert.equal(result.reason,'invalid')
    assert.ok(!('state' in result))
    assert.doesNotMatch(JSON.stringify(result),/private/)
  }
  for(const args of [{op:'read'},{op:'variant',view:current.view,mode:'A'}]){
    const result=await ask(args,()=>({ok:false,reason:'invalid',error:'private'}))
    assert.equal(result.reason,'unconfirmed')
    assert.ok(!('state' in result))
    assert.doesNotMatch(JSON.stringify(result),/private/)
  }
})

test('短曲工具字段拒绝、改速回读和手改保护',async t=>{
  const {tool,ask,run}=await factsTool(t)
  const before=await ask({op:'read'})
  const missing=await ask({op:'tempo',bpm:105})
  assert.equal(missing.reason,'invalid')
  assert.deepEqual(missing.missing,['view'])
  assert.deepEqual(missing.allowed,['op','view','bpm'])
  assert.match(tool.description,/tempo\(view,bpm\)/)
  assert.match(tool.description,/read\(from\?,to\?,track\?,recent\?\)/)
  for(const op of ['read','studioRead','open','close']){
    const extra=await ask({op,view:before.view,privateKey:'privateValue'})
    assert.equal(extra.reason,'invalid')
    assert.equal(extra.unexpected,true)
    assert.ok(!extra.allowed.includes('view'))
    assert.doesNotMatch(JSON.stringify(extra),/private|state|instance/)
  }
  assert.deepEqual((await ask({op:'patch',view:before.view,a:0,b:1,track:'all'})).missing,['remove','add'])
  const {view,...unchanged}=await ask({op:'read'})
  assert.deepEqual({...unchanged,view:before.view},before)
  assert.equal((await ask({op:'tempo',view,bpm:105})).ok,true)
  const after=await ask({op:'read'})
  assert.equal(after.version,before.version+1)
  assert.equal(after.bpm,105)
  for(const k of ['notes','counts','selection','selectionRevision','looping'])assert.deepEqual(after[k],before[k])
  run('change(()=>editor.tempo(91))')
  assert.equal((await ask({op:'tempo',view:after.view,bpm:112})).reason,'stale')
  const current=await ask({op:'read'})
  assert.equal(current.bpm,91)
  assert.deepEqual(current.notes,before.notes)
})
test('短曲按实际声部与半开区间统计起音、延入和延出',async t=>{
  const {ask,run}=await factsTool(t)
  run(`patch(editor.read().notes.map(n=>n.id),[
    {id:'left',row:0,at:15,len:2,vol:60},{id:'right',row:2,at:31,len:2,vol:60},
    {id:'drum',row:8,at:16,len:1,vol:60},{id:'end',row:9,at:32,len:1,vol:60}])`)
  const q={op:'read',from:2,track:'all',recent:true}
  const r=await ask(q,x=>({...x,counts:{total:999}}))
  assert.deepEqual(r.range,{a:16,b:32,track:'all'})
  assert.deepEqual(r.counts,{total:3,melody:2,drums:1,onsets:2,carriedIn:1})
  assert.deepEqual(r.crossing,{left:['left'],right:['right']})
  assert.deepEqual((await ask({...q,track:'drums'})).counts,{total:1,melody:0,drums:1,onsets:1,carriedIn:0})
  assert.deepEqual((await ask({...q,from:8})).counts,{total:0,melody:0,drums:0,onsets:0,carriedIn:0})
  assert.equal((await ask({op:'select',view:r.view,a:16,b:17,track:'melody'})).ok,true)
  const selected=await ask({op:'read'})
  assert.deepEqual(selected.range,{a:16,b:17,track:'melody'})
  assert.deepEqual(selected.counts,{total:1,melody:1,drums:0,onsets:0,carriedIn:1})
  const bad=await ask(q,x=>({...x,notes:[...x.notes,x.notes[0]]}))
  assert.equal(bad.reason,'unconfirmed')
  assert.ok(!('counts' in bad))
})

test('studioRead 短曲页、不可用与无效回执到工具文本',async t=>{
  const parent={},root={hidden:true,addEventListener(){}},score={hidden:false}
  let connect,reply
  const port={postMessage(m){if(m.id)reply=m.result}}
  const ctx=createContext({parent,window:{addEventListener(k,f){if(k==='message')connect=f},removeEventListener(){}},
    document:{querySelector:()=>score,addEventListener(){}},MutationObserver:class{observe(){}},
    $:()=>root,StudioProject:{},StudioSound:{},studioText:()=>({}),gesture:null,
    editor:M.editor(M.demo()),musicDesk(){assert.fail('unexpected score operation')}})
  for(const file of ['studio','frame'])new Script(readFileSync('editor/'+file+'.js','utf8')).runInContext(ctx)
  connect({source:parent,data:{kind:'music-together-port'},ports:[port]})
  const query={op:'studioRead'}
  const {ask,tool}=await factsTool(t,async input=>{
    const expires=Date.now()+5000
    for(const kind of ['prepare','run'])await port.onmessage({data:{kind,id:'one',expires,input}})
    return reply
  })
  assert.match(tool.description,/scoreActive/)
  assert.deepEqual(await ask(query),{ok:false,reason:'scoreActive',error:'The score is active. The studio is closed.'})
  score.hidden=true
  assert.equal((await ask(query)).reason,'studioUnavailable')
  for(const bad of [{ok:false,error:'Studio inactive'},{ok:false,reason:'scoreActive',view:'secret'},null]){
    assert.deepEqual(await ask(query,()=>bad),{ok:false,reason:'unconfirmed',error:'Studio reading unconfirmed.'})
  }
  await ask(query,null)
  assert.equal((await ask(query)).reason,'offline')
})
