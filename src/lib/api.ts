/** Requests of the researcher pages and the preset links, and the login state. */
import { create } from 'zustand'
import type { Bystander, Lang, PresetConfig } from '../config/study'

export interface Preset {
  slug: string
  name: string
  note: string
  active: boolean
  config: PresetConfig
  started: number
  completed: number
}

export interface SessionRow {
  session_id: string
  participant_id: string
  bystander: string
  language: string
  cb_index: number
  status: string
  created_at: string
  preset: string | null
  variant: string | null
  supervision: string | null
  separate_outputs: boolean | null
  n_events: number
  n_responses: number
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message)
  }
}

export async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const data = await r.json().catch(() => ({}))
  if (r.status === 401) useAuth.setState({ admin: false })
  if (!r.ok) throw new ApiError(r.status, data.error ?? `HTTP ${r.status}`)
  return data as T
}

export interface LinkStart {
  sessionId: string
  participantId: string
  cbIndex: number
  bystander: Bystander
}
export const getLink = (slug: string) => request<{ slug: string; name: string; config: PresetConfig }>('GET', `/api/link/${slug}`)
export const startLink = (slug: string, language: Lang) => request<LinkStart>('POST', `/api/link/${slug}/start`, { language })

interface AuthState {
  checked: boolean
  loginRequired: boolean
  /** lab version: always true */
  admin: boolean
  check: () => Promise<void>
  login: (password: string) => Promise<void>
  logout: () => Promise<void>
}

export const useAuth = create<AuthState>((set, get) => ({
  checked: false,
  loginRequired: false,
  admin: false,
  async check() {
    try {
      const me = await request<{ loginRequired: boolean; admin: boolean }>('GET', '/api/me')
      set({ ...me, checked: true })
    } catch {
      // server down: the lab setup screen still opens and reports it
      set({ checked: true, admin: !location.pathname.startsWith('/s/'), loginRequired: false })
    }
  },
  async login(password) {
    await request('POST', '/api/login', { password })
    await get().check()
  },
  async logout() {
    await request('POST', '/api/logout', {})
    set({ admin: false })
  },
}))
