import { useEffect, useState, type ReactNode } from 'react'
import { useAuth } from '../lib/api'
import { Card } from './controls'

/** Online version: researcher pages need the shared password. The lab version opens directly. */
export function RequireLogin({ children }: { children: ReactNode }) {
  const { checked, admin, check } = useAuth()
  useEffect(() => {
    if (!checked) check()
  }, [checked, check])
  if (!checked) return null
  return admin ? children : <LoginCard />
}

function LoginCard() {
  const login = useAuth((a) => a.login)
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <Card kicker="Packing Station Study" title="Researcher login">
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          setBusy(true)
          setError('')
          try {
            await login(password)
          } catch (err) {
            setError((err as Error).message)
            setBusy(false)
          }
        }}
      >
        <label className="field">
          <span>Password</span>
          <input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        </label>
        <small>Participants: please open the link you were sent.</small>
        {error && <p className="warn" role="alert">{error}</p>}
        <div className="actions">
          <button className="btn primary" disabled={!password || busy}>
            Log in
          </button>
        </div>
      </form>
    </Card>
  )
}
