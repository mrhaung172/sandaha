export interface Meld {
  kind: 'CHI' | 'PENG' | 'KAN' | 'WEI' | 'PAO' | 'TI' | 'PAIR'
  cards: number[]
}

export interface PaohuziView {
  step: number
  remaining: number
  points: number
  face: number
  source: number
  drawn: boolean
  autoDraw: boolean
  autoAction?: boolean
  lastSeat: number
  lastAction: string
  lastCards?: number[]
  melds: Meld[][]
  discards: number[][]
  choices: Array<{ action: string, cards: number[] }>
  winner: number
  winning: Meld[]
  score: null | {
    huxi: number
    units: number
    reds: number
    pattern: string
    multiplier: number
    selfDraw: boolean
    payer: number
    delta: number[]
  }
}
