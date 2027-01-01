import {createHash, randomBytes} from 'node:crypto'

export const descriptor = 'LabABI1 TogetherLab Square 1 x64 in0 out2 gain0-100 step editor offline'
export const bytes = 4800 * 2 * 2
export const digest = data => createHash('sha256').update(data).digest('hex')
const operations = new Set(['scan','scancrash','scanhang','editor','render','rendercrash','renderhang'])

function parameters({gain, step}) {
  if (![gain, step].every(v => Number.isInteger(v) && v >= 0 && v <= 100)) throw Error('PARAM')
  return [gain, step]
}

// Single-use challenge for one private child pipe. Only release work after the echo.
export function handshake(pid, epoch, op, state) {
  if (!Number.isSafeInteger(pid) || pid < 1 || !Number.isSafeInteger(epoch) ||
      epoch < 1 || epoch > 999999999 || !operations.has(op)) throw Error('REQUEST')
  const token = randomBytes(16).toString('hex')
  const fields = [token, epoch, op, ...parameters(state), 48000, 2, 's16le', 'frame0'].join(' ') + '\n'
  let pending = true
  return {
    request: 'N1 desk ' + fields,
    accept(reply, currentEpoch) {
      const valid = pending && epoch === currentEpoch && reply === 'N1 worker ' + pid + ' ' + fields
      pending = false
      if (!valid) throw Error('HANDSHAKE')
      return 'go ' + token + ' ' + epoch + '\n'
    }
  }
}

function graph(state) {
  const [gain, step] = parameters(state)
  if (![state.binary, state.upstream].every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v)))
    throw Error('DEPENDENCY')
  return {device:descriptor, binary:state.binary, upstream:state.upstream, gain,
    automation:[[2400,step]], start:0, end:4800, point:'post-instrument', rate:48000, channels:2, format:'s16le'}
}

export function freeze(state, pcm) {
  if (!Buffer.isBuffer(pcm) || pcm.length !== bytes) throw Error('PCM')
  const manifest = graph(state)
  return {manifest, graphHash:digest(JSON.stringify(manifest)), audioHash:digest(pcm), pcm:Buffer.from(pcm)}
}

export function route(state, frozen) {
  if (!frozen) return {source:'muted', complete:false, reason:'missing'}
  const expected = JSON.stringify(graph(state))
  if (expected !== JSON.stringify(frozen.manifest) || digest(expected) !== frozen.graphHash)
    return {source:'muted', complete:false, reason:'stale'}
  if (!Buffer.isBuffer(frozen.pcm) || frozen.pcm.length !== bytes || digest(frozen.pcm) !== frozen.audioHash)
    return {source:'muted', complete:false, reason:'corrupt'}
  return {source:'frozen', complete:true, pcm:Buffer.from(frozen.pcm)}
}

// Manual recovery. Keep the original state, including automation, independent of the worker.
export function recovery(state, frozen) {
  const snapshot = Object.freeze({...state})
  const graphId = digest(JSON.stringify(graph(snapshot)))
  let epoch = 0, status = 'missing', preview
  return {
    retry() {
      preview = undefined
      status = 'scanning'
      return ++epoch
    },
    fail(id, reason) {
      if (id !== epoch || !['crash','timeout','missing','denied','protocol'].includes(reason))
        throw Error('SESSION')
      status = reason
      preview = undefined
      ++epoch
    },
    connect(id, identity, binary) {
      if (id !== epoch || status !== 'scanning') throw Error('SESSION')
      if (identity !== descriptor || binary !== snapshot.binary) {
        status = 'mismatch'
        throw Error('DEVICE')
      }
      status = 'connected'
      return snapshot
    },
    audition(id, restored, pcm) {
      if (id !== epoch || status !== 'connected') throw Error('SESSION')
      const candidate = freeze(restored, pcm)
      if (candidate.graphHash !== graphId) throw Error('STATE')
      preview = candidate.pcm
      status = 'preview'
      return Buffer.from(preview)
    },
    confirm(id) {
      if (id !== epoch || status !== 'preview') throw Error('PREVIEW')
      status = 'restored'
    },
    read() {
      const output = status === 'restored'
        ? {source:'restored', complete:true, pcm:Buffer.from(preview)}
        : route(snapshot, frozen)
      return {status, ...output}
    }
  }
}
