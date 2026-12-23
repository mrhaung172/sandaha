import { Decoder, Encoder } from '@msgpack/msgpack'
import fields from '../../../protocol/keys.json' with { type: 'json' }

export const protocol = 'hxp.msgpack.v1'
const short = new Map(Object.entries(fields))
const long = new Map([...short].map(([field, code]) => [code, field]))

function rename(value: any, keys: Map<string, string>): any {
  if (Array.isArray(value)) return value.map(v => rename(v, keys))
  if (value === null || typeof value !== 'object') return value
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [keys.get(k) ?? k, rename(v, keys)]))
}

// 首次门禁查询同时探测服务端能力，旧服务返回原字段，后续请求沿用原协议。
export let compact = true
export async function api(path: string, options: { body?: object; query?: Record<string, string> } = {}) {
  const probe = path === 'gate/status'
  const useShort = probe || compact
  const params = new URLSearchParams()
  if (useShort) params.set('k', '1')
  for (const [k, v] of Object.entries(options.query ?? {})) {
    params.set(useShort ? short.get(k) ?? k : k, v)
  }
  const { body } = options
  const query = params.toString()
  const res = await fetch('/api/v1/' + path + (query ? '?' + query : ''), {
    method: body ? 'POST' : 'GET',
    credentials: 'same-origin',
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(useShort ? rename(body, short) : body) : undefined
  })
  const raw = await res.json().catch(() => ({}))
  if (probe && res.ok) compact = raw?.[fields.ok] === true
  return { ok: res.ok, status: res.status, data: useShort ? rename(raw, long) : raw }
}

const encoder = new Encoder({ ignoreUndefined: true })
const decoder = new Decoder({
  mapKeyConverter(key) {
    if (typeof key !== 'string') throw new TypeError('字段名应为字符串')
    return long.get(key) ?? key
  }
})

export interface Command {
  cmd: number
  seq: number
  roomId: string
  data: Record<string, unknown>
}

export function encodeCommand(command: Command, binary: boolean) {
  if (!binary) return JSON.stringify({ v: 1, ...command, ts: Date.now() })
  const { cmd, seq, roomId, data } = command
  return encoder.encode([cmd, seq, roomId, rename(data, short)])
}

export function decodeMessage(raw: ArrayBuffer | string): { cmd: number; ts: number; roomId: string; data: any } {
  if (typeof raw === 'string') return JSON.parse(raw)
  const frame = decoder.decode(raw)
  if (!Array.isArray(frame) || frame.length !== 4) throw new TypeError('消息格式错误')
  const [cmd, ts, roomId, data] = frame
  if (!Number.isInteger(cmd) || !Number.isSafeInteger(ts) || typeof roomId !== 'string' || !data || typeof data !== 'object')
    throw new TypeError('消息字段错误')
  return { cmd, ts, roomId, data }
}
