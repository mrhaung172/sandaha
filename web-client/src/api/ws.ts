export type WsStatus = 'disconnected' | 'connecting' | 'open'

interface Envelope {
  v?: number
  cmd: number
  seq?: number
  roomId?: string
  ts?: number
  data?: any
}

/** 带自动重连与心跳的 WebSocket 客户端。 */
export class WsClient {
  private ws: WebSocket | null = null
  private seq = 1
  private url = ''
  private outQueue: string[] = []
  private reconnectTimer: any = null
  private pingTimer: any = null
  private manualClose = false
  private listeners: Array<(cmd: number, data: any, roomId: string) => void> = []
  status: WsStatus = 'disconnected'
  serverOffset = 0
  onOpenCb: (() => void) | null = null
  onStatusCb: ((s: WsStatus) => void) | null = null

  onMessage(cb: (cmd: number, data: any, roomId: string) => void) {
    this.listeners.push(cb)
  }

  onOpen(cb: () => void) {
    this.onOpenCb = cb
  }

  onStatus(cb: (s: WsStatus) => void) {
    this.onStatusCb = cb
  }

  private setStatus(s: WsStatus) {
    this.status = s
    this.onStatusCb?.(s)
  }

  connect() {
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) return
    this.manualClose = false
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    this.url = `${proto}://${location.host}/ws`
    this.setStatus('connecting')
    try {
      this.ws = new WebSocket(this.url)
    } catch {
      this.scheduleReconnect()
      return
    }
    this.ws.onopen = () => {
      this.setStatus('open')
      clearInterval(this.pingTimer)
      this.pingTimer = setInterval(() => this.send(9000, { clientTs: Date.now() }), 10000)
      while (this.outQueue.length && this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(this.outQueue.shift()!)
      }
      this.onOpenCb?.()
    }
    this.ws.onmessage = (ev) => {
      try {
        const m = JSON.parse(ev.data) as Envelope
        if (m.ts) this.serverOffset = m.ts - Date.now()
        for (const cb of this.listeners) cb(m.cmd, m.data ?? {}, m.roomId ?? '')
      } catch (e) {
        console.warn('ws bad message', e)
      }
    }
    this.ws.onclose = () => {
      clearInterval(this.pingTimer)
      this.setStatus('disconnected')
      if (!this.manualClose) this.scheduleReconnect()
    }
    this.ws.onerror = () => {
      /* onclose 会处理重连 */
    }
  }

  private scheduleReconnect() {
    if (this.manualClose || this.reconnectTimer) return
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null
      if (!this.manualClose) this.connect()
    }, 1500)
  }

  send(cmd: number, data: Record<string, any> = {}, roomId = '') {
    const payload = JSON.stringify({ v: 1, cmd, seq: this.seq++, roomId, ts: Date.now(), data })
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(payload)
    } else {
      if (this.outQueue.length > 200) this.outQueue.shift()
      this.outQueue.push(payload)
      this.connect()
    }
  }

  close() {
    this.manualClose = true
    clearTimeout(this.reconnectTimer)
    this.reconnectTimer = null
    clearInterval(this.pingTimer)
    if (this.ws) {
      try {
        this.ws.close()
      } catch {
        /* ignore */
      }
      this.ws = null
    }
    this.setStatus('disconnected')
  }
}

export const ws = new WsClient()
