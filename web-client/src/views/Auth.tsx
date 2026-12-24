import { useRef, useState, type FormEvent } from 'react'
import { observer } from 'mobx-react-lite'
import { GAMES, PLATFORM } from '../games/registry'
import { store } from '../stores/game'
import { sfx } from '../game/audio'

export const Auth = observer(function Auth() {
  const login = store.gatePassed
  const [value, setValue] = useState(login ? store.nickname : '')
  const [error, setError] = useState('')
  const [proof, setProof] = useState<{ id?: string; ms: number }>()
  const start = useRef(0)
  const challenge = store.gateChallenge
  const verified = proof && proof.id === challenge?.id
  const message = error || (login ? store.authError : store.gateError)
  const id = login ? 'login-username' : 'gate-password'
  function down(trusted: boolean) {
    if (trusted && !verified && !start.current) {
      sfx.unlock()
      start.current = performance.now()
    }
  }
  function up(trusted: boolean) {
    if (!trusted || !start.current) return
    setProof({ id: challenge?.id, ms: performance.now() - start.current })
    start.current = 0
    setError('')
    sfx.play('click')
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (login) {
      if (await store.login(value)) sfx.play('click')
      return
    }
    if (!verified) return setError('请先点击“确认真人”')
    if (!value) return setError('请输入访问密码')
    const ok = await store.verifyGate(value, {
      clicked: true,
      pressMs: proof.ms,
      elapsedMs: Math.max(0, Date.now() - (challenge?.issuedAt ?? Date.now()))
    })
    if (ok) sfx.play('click')
    else setProof(undefined)
  }
  return (
    <div className="page auth-page">
      <div className="huxiang-bg" aria-hidden />
      <div className="auth-wrap">
        <div className="auth-brand">
          <div className="brand-crest">
            <span className="seal-mark">湘</span>
            <h1 className="brand-mark">{PLATFORM.name}</h1>
          </div>
          <div className="brand-divider" aria-hidden>
            <i />
            <span />
            <i />
          </div>
          <p className="muted">{GAMES.map((g) => g.name).join(' · ')}</p>
        </div>
        <form className="auth-card surface" onSubmit={submit}>
          <h2>{login ? '玩家登录' : '访问验证'}</h2>
          <label className="auth-label" htmlFor={id}>
            {login ? '用户名' : '访问密码'}
          </label>
          <input
            className="field"
            id={id}
            value={value}
            onChange={(e) => {
              setValue(e.target.value)
              setError('')
            }}
            type={login ? 'text' : 'password'}
            inputMode={login ? 'text' : 'numeric'}
            autoComplete={login ? 'username' : 'off'}
            maxLength={64}
            autoFocus
            onFocus={() => sfx.unlock()}
            placeholder={login ? '输入用户名，如：阿湘' : '请输入访问密码'}
          />
          {!login && (
            <button
              type="button"
              className={'human-btn' + (verified ? ' verified' : '')}
              onPointerDown={(e) => down(e.isTrusted)}
              onPointerUp={(e) => up(e.isTrusted)}
              onPointerCancel={() => {
                start.current = 0
              }}
              onKeyDown={(e) => {
                if (e.key === ' ' || e.key === 'Enter') down(e.isTrusted)
              }}
              onKeyUp={(e) => {
                if (e.key === ' ' || e.key === 'Enter') up(e.isTrusted)
              }}
            >
              <span className="human-check">{verified ? '✓' : ''}</span>
              {verified ? '已确认真人' : '点击确认真人'}
            </button>
          )}
          {message && (
            <p role="alert" className="auth-error">
              {message}
            </p>
          )}
          <button
            type="submit"
            className="btn-gold btn-lg btn-block"
            disabled={login ? store.authBusy || !value.trim() : store.gateBusy}
          >
            {login ? (store.authBusy ? '登录中…' : '进入游戏') : store.gateBusy ? '验证中…' : '验证并进入'}
          </button>
        </form>
      </div>
      <footer className="page-foot">{PLATFORM.footer}</footer>
    </div>
  )
})
