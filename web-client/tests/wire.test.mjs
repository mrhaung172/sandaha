import assert from 'node:assert/strict'
import test from 'node:test'
import { decode, encode } from '@msgpack/msgpack'
import fields from '../../protocol/keys.json' with { type: 'json' }
import { api, compact, decodeMessage, encodeCommand, protocol } from '../src/api/wire.ts'
import { WsClient } from '../src/api/ws.ts'

test('MessagePack 上行省去固定头，嵌套字段使用短键，牌号和零值保持原样', () => {
  const command = { cmd: 1104, seq: 19, roomId: 'R1', data: { cardIds: [0, 1, 91], auto: false } }
  const binary = encodeCommand(command, true)
  assert.ok(binary instanceof Uint8Array)
  assert.deepEqual(decode(binary), [1104, 19, 'R1', { i: [0, 1, 91], a: false }])
  const legacy = encodeCommand(command, false)
  assert.deepEqual(JSON.parse(legacy).data, command.data)
  assert.ok(binary.byteLength < Buffer.byteLength(legacy))
})

test('二进制下行恢复快照、掩牌、负分和毫秒时间戳，兼容文本帧', () => {
  const ts = 1800123456789
  const packet = encode([2040, ts, 'R123', {
    g: 'G1', X: [{ s: 0, n: '铁牛🀄', v: -320, l: true }],
    w: { e: 19, C: [12, -1, -1], O: [], v: null }, extra: { unknown: 's' }
  }])
  const expected = {
    cmd: 2040, ts, roomId: 'R123',
    data: { gameId: 'G1', seats: [{ seat: 0, nickname: '铁牛🀄', score: -320, online: true }],
      paohuzi: { step: 19, lastCards: [12, -1, -1], choices: [], score: null }, extra: { unknown: 's' } }
  }
  assert.deepEqual(decodeMessage(packet.slice().buffer), expected)
  assert.deepEqual(decodeMessage(JSON.stringify(expected)), expected)
  assert.throws(() => decodeMessage(packet.slice(0, 4).buffer))
  assert.throws(() => decodeMessage(encode([2040, ts, 'R1']).slice().buffer))
  assert.throws(() => decodeMessage(encode(['2040', ts, 'R1', {}]).slice().buffer))
})

test('门禁协商短键，登录、搜索和错误响应双向转换，旧服务器用原字段', async t => {
  const requests = []
  const replies = [
    { o: true, [fields.passed]: true },
    { o: false, m: '请输入用户名' },
    { o: true, [fields.rooms]: [{ r: 'R1', X: [{ s: 2, n: '湘江' }] }] },
    { ok: true, passed: true },
    { ok: true, user: { username: '铁牛' } }
  ]
  t.mock.method(globalThis, 'fetch', async (path, options) => {
    requests.push({ path, options })
    return Response.json(replies.shift(), { status: requests.length === 2 ? 400 : 200 })
  })
  assert.equal((await api('gate/status')).data.passed, true)
  assert.equal(compact, true)
  const login = await api('auth/login', { body: { username: '' } })
  assert.equal(login.status, 400)
  assert.equal(login.data.msg, '请输入用户名')
  assert.deepEqual(JSON.parse(requests[1].options.body), { [fields.username]: '' })
  const rooms = await api('rooms', { query: { gameType: 'paohuzi', keyword: '湘&江' } })
  assert.equal(rooms.data.rooms[0].seats[0].nickname, '湘江')
  const url = new URL(requests[2].path, 'http://localhost')
  assert.equal(url.searchParams.get('k'), '1')
  assert.equal(url.searchParams.get('t'), 'paohuzi')
  assert.equal(url.searchParams.get(fields.keyword), '湘&江')
  await api('gate/status')
  assert.equal(compact, false)
  await api('auth/login', { body: { username: '铁牛' } })
  assert.equal(requests[4].path, '/api/v1/auth/login')
  assert.deepEqual(JSON.parse(requests[4].options.body), { username: '铁牛' })
})

test('连接建立前排队的操作按实际协商协议发送，二进制消息同步分发', async t => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ o: true }))
  await api('gate/status')
  let socket
  const sent = []
  class Socket {
    static OPEN = 1
    static CONNECTING = 0
    readyState = 0
    constructor(url, protocols) {
      socket = this
      this.protocol = protocols[0]
    }
    send(payload) { sent.push(decode(payload)) }
    close() {}
  }
  const orig = globalThis.WebSocket
  globalThis.WebSocket = Socket
  globalThis.location = new URL('https://localhost')
  const client = new WsClient()
  t.after(() => {
    client.close()
    globalThis.WebSocket = orig
    delete globalThis.location
  })
  client.send(1001, { phzDelta: true })
  assert.equal(socket.protocol, protocol)
  assert.equal(socket.binaryType, 'arraybuffer')
  socket.readyState = Socket.OPEN
  socket.onopen()
  client.send(1009)
  assert.deepEqual(sent, [[1001, 1, '', { [fields.phzDelta]: true }], [1009, 2, '', {}]])
  const received = []
  client.onMessage((...args) => received.push(args))
  for (const step of [1, 2]) {
    socket.onmessage({ data: encode([2041, Date.now(), 'R1', { w: { e: step } }]).slice().buffer })
  }
  assert.deepEqual(received, [[2041, { paohuzi: { step: 1 } }, 'R1'], [2041, { paohuzi: { step: 2 } }, 'R1']])
})
