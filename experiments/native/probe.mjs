import assert from 'node:assert/strict'
import {spawn, execFileSync} from 'node:child_process'
import {mkdtempSync, renameSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {bytes, descriptor, digest, freeze, handshake, recovery} from './lab.mjs'

if (process.platform !== 'win32' || process.arch !== 'x64') throw Error('Requires Windows x64 and MinGW GCC')
const src = fileURLToPath(new URL('.', import.meta.url))
const root = fileURLToPath(new URL('../../../.scratch/DAW-03/N/', import.meta.url))
mkdirSync(root,{recursive:true})
const cwd = mkdtempSync(join(root,'probe-'))
const env = {TEMP:cwd,TMP:cwd,TMPDIR:cwd,npm_config_cache:cwd,npm_config_prefix:'C:/Program Files/nodejs',
  SystemRoot:process.env.SystemRoot,Path:process.env.PATH}
const worker = join(cwd,'worker.exe')
const dll = join(cwd,'square.dll')
function build(...args) {
  execFileSync('gcc',['-Wall','-Wextra','-Werror',...args],{cwd,env,windowsHide:true,timeout:30000})
}
build(join(src,'worker.c'),'-o',worker)
const params = {gain:63,step:21}
const log = []

function run(op, epoch, {badAck=false, badVersion=false, input=params}={}) {
  return new Promise((resolve,reject) => {
    const child = spawn(worker,[],{cwd,env:{SystemRoot:env.SystemRoot,TEMP:cwd,TMP:cwd},
      windowsHide:true,stdio:['pipe','pipe','ignore']})
    child.once('error',reject)
    if (!child.pid) return
    const hello = handshake(child.pid,epoch,op,input)
    let data = Buffer.alloc(0), ready = false, failure
    function stop(reason) {
      failure ??= reason
      child.kill('SIGKILL')
    }
    let timer = setTimeout(()=>stop('startup-timeout'),5000)
    child.stdin.on('error',()=>stop('pipe'))
    child.stdout.on('data',chunk=>{
      if (failure) return
      data = Buffer.concat([data,chunk])
      if (data.length > bytes + 160) return stop('overflow')
      if (ready) return
      const end = data.indexOf(10)
      if (end < 0 && data.length < 160) return
      if (end !== data.length-1 || end >= 160) return stop('protocol')
      try {
        const ack = hello.accept(data.toString('latin1'),epoch)
        ready = true
        data = Buffer.alloc(0)
        clearTimeout(timer)
        timer = setTimeout(()=>stop('timeout'),op.endsWith('hang') ? 500 : 5000)
        child.stdin.end(badAck ? 'go invalid\n' : ack)
      } catch { stop('protocol') }
    })
    child.once('close',code=>{
      clearTimeout(timer)
      const status = failure ?? (code === 0 ? 'ok' : code === 3 ? 'missing' : code === 2 ? 'protocol' :
        (code >>> 0) === 0xe0420042 ? 'crash' : 'unexpected')
      const record = {op,epoch,pid:child.pid,ready,code,status,size:data.length}
      log.push(record)
      console.log(JSON.stringify(record))
      resolve({...record,data})
    })
    child.stdin.write(badVersion ? hello.request.replace('N1','N2') : hello.request)
  })
}

assert.equal((await run('scan',1,{badVersion:true})).code,2)
assert.equal((await run('scan',2,{badAck:true})).code,2)
assert.equal((await run('scan',3)).status,'missing')
build('-shared',join(src,'square.c'),'-o',dll,'-luser32')
const state = {...params,binary:digest(readFileSync(dll)),upstream:digest('held note 400 Hz')}
async function successful(op,epoch,input=params) {
  const result = await run(op,epoch,{input})
  assert.equal(result.status,'ok')
  assert.ok(result.ready)
  return result.data
}
async function scan(epoch) {
  const metadata = (await successful('scan',epoch)).toString()
  assert.equal(metadata,descriptor+'\n')
  return metadata.trim()
}
await scan(4)
assert.equal((await successful('editor',5)).toString(),'63\n')
const pcm = await successful('render',6)
assert.equal(pcm.length,bytes)
for (let i=0;i<4800;i++) {
  const sample = (i<2400 ? 63 : 21) * (i%120<60 ? 200 : -200)
  assert.equal(pcm.readInt16LE(i*4),sample)
  assert.equal(pcm.readInt16LE(i*4+2),sample/2)
}
const frozen = freeze(state,pcm)
const {pcm:audio,...metadata} = frozen
writeFileSync(join(cwd,'square.s16le'),audio)
writeFileSync(join(cwd,'freeze.json'),JSON.stringify(metadata))
renameSync(dll,dll+'.offline')
const session = recovery(state,{
  ...JSON.parse(readFileSync(join(cwd,'freeze.json'),'utf8')),
  pcm:readFileSync(join(cwd,'square.s16le'))
})
const lost = session.retry()
const absent = await run('scan',lost)
assert.equal(absent.status,'missing')
session.fail(lost,absent.status)
assert.equal(session.read().source,'frozen')
assert.deepEqual(session.read().pcm,pcm)
renameSync(dll+'.offline',dll)
for (const op of ['scancrash','scanhang','rendercrash','renderhang']) {
  const id = session.retry()
  if (op.startsWith('render')) session.connect(id,await scan(id),digest(readFileSync(dll)))
  const result = await run(op,id)
  assert.ok(result.ready)
  assert.equal(result.status,op.endsWith('hang') ? 'timeout' : 'crash')
  assert.equal(result.size,0)
  session.fail(id,result.status)
  assert.deepEqual(session.read().pcm,pcm)
  assert.equal(session.read().source,'frozen')
}
const id = session.retry()
const restored = session.connect(id,await scan(id),digest(readFileSync(dll)))
const preview = session.audition(id,restored,await successful('render',id,restored))
assert.deepEqual(preview,pcm)
assert.equal(session.read().source,'frozen')
session.confirm(id)
assert.equal(session.read().source,'restored')
assert.deepEqual(session.read().pcm,pcm)
assert.deepEqual(readFileSync(join(cwd,'square.s16le')),preview)
writeFileSync(join(cwd,'report.json'),JSON.stringify({log,...frozen,pcm:undefined},null,2))
console.log('PASS',cwd,frozen.audioHash)
