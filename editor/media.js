const StudioMedia = (() => {
  'use strict'
  function check(ok, code) {
    if (!ok) throw Object.assign(new Error(code), { code })
  }
  function input(buffer, max, code) {
    check(buffer instanceof ArrayBuffer && !buffer.detached && buffer.byteLength <= max, code)
    return new DataView(buffer)
  }

  function sample(buffer) {
    const v = input(buffer, 64 * 1024 * 1024, 'wav')
    const u32 = i => v.getUint32(i, true)
    const u16 = i => v.getUint16(i, true)
    check(v.byteLength >= 12 && v.getUint32(0) === 0x52494646 &&
      u32(4) === v.byteLength - 8 && v.getUint32(8) === 0x57415645, 'wav')
    let format, channels, rate, stride, bytes, start, count
    for (let i = 12; i < v.byteLength;) {
      check(i + 8 <= v.byteLength, 'wav')
      const id = v.getUint32(i), size = u32(i + 4)
      i += 8
      const next = i + size + (size & 1)
      check(next <= v.byteLength, 'wav')
      if (id === 0x666d7420) { // fmt
        check(!format && (size === 16 || (size === 18 && !u16(i + 16))), 'wav')
        format = u16(i)
        channels = u16(i + 2)
        rate = u32(i + 4)
        stride = u16(i + 12)
        bytes = u16(i + 14) / 8
        check((format === 1 && [1,2,3,4].includes(bytes)) || (format === 3 && bytes === 4), 'wav')
        check([1,2].includes(channels) && rate >= 8000 && rate <= 192000 &&
          stride === channels * bytes && u32(i + 8) === rate * stride, 'wav')
      } else if (id === 0x64617461) { // data
        check(format && !start && size && size % stride === 0, 'wav')
        start = i
        count = size / stride
      }
      i = next
    }
    check(start, 'wav')
    function read(i) {
      if (format === 3) return v.getFloat32(i, true)
      if (bytes === 1) return (v.getUint8(i) - 128) / 128
      if (bytes === 2) return v.getInt16(i, true) / 32768
      if (bytes === 3) return (v.getInt8(i + 2) * 65536 + u16(i)) / 8388608
      return v.getInt32(i, true) / 2147483648
    }
    const frames = Math.min(count, rate * 2)
    const mono = new Float32Array(frames)
    for (let j = 0; j < frames; j++) {
      const i = start + j * stride
      const a = read(i), b = channels === 2 ? read(i + bytes) : a
      check(Math.abs(a) <= 1 && Math.abs(b) <= 1, 'wav')
      mono[j] = (a + b) / 2
    }
    const data = new Array(Math.ceil(frames * 48000 / rate))
    for (let j = 0; j < data.length; j++) {
      const x = j * rate / 48000, k = Math.floor(x)
      if (rate <= 48000) {
        data[j] = mono[k] + (mono[Math.min(frames - 1, k + 1)] - mono[k]) * (x - k)
      } else {
        // Average the source interval including fractional boundary frames.
        const end = Math.min(frames, (j + 1) * rate / 48000)
        let sum = 0
        for (let n = k; n < end; n++)
          sum += mono[n] * (Math.min(n + 1, end) - Math.max(n, x))
        data[j] = Math.max(-1, Math.min(1, sum / (end - x)))
      }
    }
    return { rate:48000, data, root:60 }
  }

  const programs = { piano:0, pluck:24, bass:33, pad:88, lead:80, drums:0 }
  const integer = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi
  // Multiple outstanding instances of one channel/key cannot be paired reliably.
  function checkSpans(tracks) {
    const channels = new Map()
    for (const t of tracks) {
      const channel = t.voice === 'drums' && !t.sample ? 'drums' : t
      if (!channels.has(channel)) channels.set(channel, [])
      channels.get(channel).push(...t.notes)
    }
    for (const notes of channels.values()) {
      const ends = new Map()
      for (const n of notes.sort((a,b)=>a.at-b.at)) {
        check(n.at >= (ends.get(n.pitch) || 0), 'midi')
        ends.set(n.pitch,n.at+n.len)
      }
    }
  }

  function midi(project) {
    const { bpm, bars, tracks } = project || {}
    check(Number.isFinite(bpm) && bpm >= 60 && bpm <= 180 && integer(bars,1,128) && Array.isArray(tracks) &&
      integer(tracks.length,1,8), 'midi')
    const out = [77,84,104,100,0,0,0,6,0,1,0,tracks.length+1,3,192]
    function delta(n) {
      const bytes = [n & 127]
      while ((n >>>= 7)) bytes.unshift(128 | (n & 127))
      out.push(...bytes)
    }
    function chunk(events) {
      out.push(77,84,114,107,0,0,0,0)
      const start = out.length
      let last = 0
      for (const [tick,...event] of events) {
        delta(tick - last)
        out.push(...event)
        last = tick
      }
      delta(bars * 3840 - last)
      out.push(255,47,0)
      const size = out.length - start
      for (let i = 1; i <= 4; i++) out[start-i] = (size >>> (8*(i-1))) & 255
    }
    const tempo = Math.round(60000000 / bpm)
    chunk([[0,255,81,3,tempo >>> 16,(tempo >>> 8)&255,tempo&255],[0,255,88,4,4,2,24,8]])
    let total = 0
    for (const [i,t] of tracks.entries()) {
      check(t && Object.hasOwn(programs,t.voice) && Array.isArray(t.notes) &&
        (total += t.notes.length) <= 4096, 'midi')
      const ch = t.voice === 'drums' && !t.sample ? 9 : i
      const events = [[0,192+ch,programs[t.voice]]]
      for (const n of t.notes) {
        check(n && integer(n.at,0,bars*16-1) && integer(n.len,1,bars*16-n.at) &&
          integer(n.vol,1,100) && integer(n.pitch,0,127) &&
          (ch !== 9 || [36,38,42].includes(n.pitch)), 'midi')
        events.push([n.at*240,144+ch,n.pitch,Math.round(n.vol*127/100)],
          [(n.at+n.len)*240,128+ch,n.pitch,0])
      }
      // Program first, then key releases before reattacks at the same tick.
      const order = status => status >= 192 ? 0 : status < 144 ? 1 : 2
      chunk(events.sort((a,b)=>a[0]-b[0] || order(a[1])-order(b[1])))
    }
    checkSpans(tracks)
    return Uint8Array.from(out)
  }

  function fromMidi(buffer, report) {
    const v = input(buffer, 4 * 1024 * 1024, 'midi')
    const valid = ok => check(ok, 'midi')
    let pos = 0, end = v.byteLength
    function take(n) {
      valid(pos + n <= end)
      pos += n
      return pos - n
    }
    const byte = () => v.getUint8(take(1))
    const word = () => v.getUint16(take(2))
    const long = () => v.getUint32(take(4))
    function variable() {
      let value = 0
      for (let i = 0; i < 4; i++) {
        const b = byte()
        value = value * 128 + (b & 127)
        if (b < 128) return value
      }
      valid(false)
    }
    valid(long() === 0x4d546864 && long() === 6)
    const format = word(), count = word(), ppq = word()
    valid((format === 0 && count === 1 || format === 1 && integer(count,1,9)) &&
      integer(ppq,1,32767))
    const tracks = [], timing = [], channels = new Set()
    let tempo, bars = 1, total = 0, events = 0
    for (let i = 0; i < count; i++) {
      end = v.byteLength
      valid(long() === 0x4d54726b)
      const size = long()
      valid(pos + size <= end)
      end = pos + size
      let tick = 0, running, channel, program
      const active = new Map(), notes = []
      while (true) {
        tick += variable()
        valid(++events <= 65536 && tick <= 512 * ppq)
        let status = byte()
        if (status < 128) {
          valid(running)
          pos--
          status = running
        }
        if (status === 255) {
          running = undefined
          const type = byte(), len = variable()
          if (type === 47) {
            valid(!len && pos === end && !active.size)
            bars = Math.max(bars, Math.ceil(tick / (4 * ppq)))
            break
          }
          if (type === 81) {
            valid(!tick && len === 3)
            const us = word() * 256 + byte()
            valid(us >= 333333 && us <= 1000000 && (!tempo || us === tempo))
            tempo = us
          } else if (type === 88) {
            valid(!tick && len === 4 && byte() === 4 && byte() === 2)
            byte()
            valid(byte() === 8)
          } else {
            valid(type >= 1 && type <= 9 || type === 0 && len === 2 || type === 89 && len === 2)
            take(len)
          }
          continue
        }
        running = status
        const command = status >> 4
        valid([8,9,12].includes(command))
        channel ??= status & 15
        valid(channel === (status & 15))
        const key = byte()
        valid(key < 128)
        if (command === 12) {
          valid(!tick && program === undefined && !notes.length)
          program = key
          continue
        }
        const velocity = byte()
        valid(velocity < 128 && (channel !== 9 || [36,38,42].includes(key)))
        const step = Math.round(tick * 4 / ppq)
        const on = command === 9 && velocity > 0
        if (report) timing.push({track:i,tick,step,errorTicks:step*ppq/4-tick,on,key})
        if (on) {
          valid(!active.has(key) && ++total <= 4096)
          const note = {id:'n'+total,at:step,len:0,pitch:key,vol:Math.max(1,Math.round(velocity*100/127))}
          active.set(key,note)
          notes.push(note)
        } else {
          const note = active.get(key)
          valid(note && step > note.at)
          note.len = step - note.at
          active.delete(key)
        }
      }
      if (!i && format === 1 && channel === undefined && count > 1) continue
      valid(tracks.length < 8)
      if (channel !== undefined && channel !== 9) {
        valid(!channels.has(channel))
        channels.add(channel)
      }
      const voice = channel === 9 ? 'drums' : program >= 24 && program < 32 ? 'pluck'
        : program >= 32 && program < 40 ? 'bass' : program >= 80 && program < 88 ? 'lead'
        : program >= 88 && program < 96 ? 'pad' : 'piano'
      tracks.push({id:'t'+i,name:'MIDI '+(tracks.length+1),voice,volume:.72,pan:0,mute:false,solo:false,
        cutoff:voice==='bass'?1600:9500,resonance:.1,attack:voice==='pad'?.12:.005,
        release:voice==='pad'?.65:.18,delay:0,reverb:0,drive:0,notes,automation:[]})
    }
    valid(pos === v.byteLength)
    checkSpans(tracks)
    const bpm = Math.min(180, Math.round(60000000 / (tempo || 500000) * 1000) / 1000)
    const project = {format:'studio-1',id:crypto.randomUUID(),version:1,bpm,bars,tracks}
    if (report) report({ppq,timing})
    return project
  }
  return {sample,midi,fromMidi}
})()
if(typeof module!=='undefined')module.exports=StudioMedia
