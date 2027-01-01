import test from 'node:test'
import assert from 'node:assert/strict'
import {bytes,descriptor,digest,freeze,handshake,recovery,route} from '../experiments/native/lab.mjs'

const state = {binary:digest('square'),upstream:digest('note'),gain:61,step:24}
const pcm = Buffer.alloc(bytes,42)
const echo = h => h.request.replace('N1 desk ', 'N1 worker 72 ')

test('N 私有管道握手绑定子进程、会话、代次、动作与音频规格，拒绝重放',()=>{
  const open = () => handshake(72,5,'scan',state)
  const h = open()
  assert.notEqual(h.request,open().request)
  assert.match(h.accept(echo(h),5),/^go [a-f0-9]{32} 5\n$/)
  assert.throws(()=>h.accept(echo(h),5),/HANDSHAKE/)
  for (const field of ['N1','worker','72 ',' scan ','48000','s16le','frame0']) {
    const current = open()
    assert.throws(()=>current.accept(echo(current).replace(field,'?'),5),/HANDSHAKE/)
    assert.throws(()=>current.accept(echo(current),5),/HANDSHAKE/)
  }
  assert.throws(()=>open().accept(echo(h),5),/HANDSHAKE/)
  const old = open()
  assert.throws(()=>old.accept(echo(old),6),/HANDSHAKE/)
  assert.throws(()=>handshake(72,5,'load file',state),/REQUEST/)
  assert.throws(()=>handshake(72,0,'scan',state),/REQUEST/)
  assert.throws(()=>handshake(72,1,'render',{...state,gain:101}),/PARAM/)
})

test('N 冻结独立保存音频，依赖、自动化、区间和音频变化均阻止完整导出',()=>{
  const raw = Buffer.from(pcm)
  const frozen = freeze(state,raw)
  raw.fill(0)
  route(state,frozen).pcm.fill(0)
  assert.deepEqual(route(state,frozen).pcm,pcm)
  for (const delta of [{gain:60},{step:23},{binary:digest('upgrade')},{upstream:digest('edited')}])
    assert.deepEqual(route({...state,...delta},frozen),{source:'muted',complete:false,reason:'stale'})
  for (const key of ['start','end','point','channels','rate','device']) {
    const manifest = {...frozen.manifest,[key]:null}
    assert.equal(route(state,{...frozen,manifest}).reason,'stale')
  }
  assert.throws(()=>freeze(state,pcm.subarray(1)),/PCM/)
  assert.equal(route(state,{...frozen,graphHash:''}).reason,'stale')
  frozen.pcm[0] ^= 1
  assert.deepEqual(route(state,frozen),{source:'muted',complete:false,reason:'corrupt'})
})

test('N 缺失、许可失败、超时或崩溃时保留参数，有冻结只回放一次，无冻结显式静音',()=>{
  for (const reason of ['missing','denied','timeout','crash','protocol']) {
    for (const frozen of [null,freeze(state,pcm)]) {
      const session = recovery(state,frozen)
      const id = session.retry()
      session.fail(id,reason)
      const result = session.read()
      assert.equal(result.status,reason)
      assert.equal(result.source,frozen ? 'frozen':'muted')
      assert.equal(result.complete,!!frozen)
      assert.deepEqual(result.pcm,frozen ? pcm:undefined)
      assert.throws(()=>session.connect(id,descriptor,state.binary),/SESSION/)
      assert.deepEqual(session.connect(session.retry(),descriptor,state.binary),state)
    }
  }
})

test('N 手动重连核对设备和状态，旧试听不能确认，恢复前维持冻结',()=>{
  const session = recovery(state,freeze(state,pcm))
  assert.throws(()=>session.connect(session.retry(),descriptor,digest('other')),/DEVICE/)
  assert.throws(()=>session.connect(session.retry(),'other',state.binary),/DEVICE/)
  assert.equal(session.read().status,'mismatch')
  const id = session.retry()
  const restored = session.connect(id,descriptor,state.binary)
  assert.throws(()=>session.confirm(id),/PREVIEW/)
  assert.throws(()=>session.audition(id,{...restored,step:2},pcm),/STATE/)
  const preview = Buffer.alloc(bytes,7)
  session.audition(id,restored,preview).fill(0)
  assert.deepEqual(session.read().pcm,pcm)
  const next = session.retry()
  assert.throws(()=>session.confirm(id),/PREVIEW/)
  session.connect(next,descriptor,state.binary)
  session.audition(next,restored,preview)
  assert.throws(()=>session.confirm(id),/PREVIEW/)
  session.confirm(next)
  assert.equal(session.read().source,'restored')
  assert.deepEqual(session.read().pcm,preview)
  session.fail(next,'crash')
  assert.deepEqual(session.read().pcm,pcm)
})
