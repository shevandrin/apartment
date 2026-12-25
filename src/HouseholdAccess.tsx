import { useEffect, useState } from 'react'
import Meters from './Meters'
import Backups from './Backups'
import type { Auth } from 'firebase/auth'
import { doc, getDocFromCache, getDocFromServer, getFirestore } from 'firebase/firestore'
import { offlineReady } from './firebase'
import { forgetHouseholdAccess, lastVerifiedAccess, rememberHouseholdAccess } from './offlineAccess'
import { reportFirebaseConnection, useBrowserOnline } from './useOnline'
import { requestTimeout } from './requestTimeout'

type AccessState =
  | { status: 'loading' }
  | { status: 'allowed'; name: string; verifiedAt: number | null }
  | { status: 'error'; message: string }

export default function HouseholdAccess({ auth }: { auth: Auth }) {
  const online = useBrowserOnline()
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<AccessState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    let inFlight = false
    const household = doc(getFirestore(auth.app), 'households', 'apartment')
    const projectId = auth.app.options.projectId ?? ''
    const uid = auth.currentUser?.uid ?? ''

    async function loadCached() {
      const verifiedAt = lastVerifiedAccess(projectId, uid)
      if (!uid || !verifiedAt) {
        throw new Error('Sign in and load your household online on this device before using offline access.')
      }
      const snapshot = await getDocFromCache(household)
      if (!snapshot.exists()) throw new Error('No saved household data is available. Reconnect and try again.')
      return { snapshot, verifiedAt }
    }

    async function load() {
      if (cancelled || inFlight) return
      inFlight = true
      await offlineReady
      try {
        let result
        if (!online) {
          reportFirebaseConnection('offline')
          result = await loadCached()
        } else {
          try {
            const snapshot = await requestTimeout(getDocFromServer(household))
            if (cancelled || auth.currentUser?.uid !== uid) return
            reportFirebaseConnection('online')
            rememberHouseholdAccess(projectId, uid)
            result = { snapshot, verifiedAt: null }
          } catch (error) {
            if (cancelled || auth.currentUser?.uid !== uid) return
            const code = (error as { code?: string }).code
            const rejected = code === 'permission-denied' || code === 'unauthenticated'
            reportFirebaseConnection(rejected ? 'online' : 'offline')
            // Explicit server rejections must never fall back to a cached access grant.
            if (code !== 'unavailable'
              && !(error instanceof Error && error.message === 'Firebase connection timed out.')) throw error
            result = await loadCached()
          }
        }
        if (cancelled) return
        if (!result.snapshot.exists()) {
          forgetHouseholdAccess(projectId, uid)
          setState({ status: 'error', message: 'Your household could not be found.' })
          return
        }
        const name: unknown = result.snapshot.data()?.name
        setState({
          status: 'allowed',
          name: typeof name === 'string' && name.trim() ? name : 'Our apartment',
          verifiedAt: result.verifiedAt,
        })
      } catch (error) {
        if (cancelled) return
        const code = (error as { code?: string }).code
        const denied = code === 'permission-denied' || code === 'unauthenticated'
        if (denied) forgetHouseholdAccess(projectId, uid)
        setState({
          status: 'error',
          message: denied
            ? 'Household access is unavailable for this account. Ask the household administrator to check your membership.'
            : error instanceof Error ? error.message : 'Could not load household data. Reconnect and try again.',
        })
      } finally {
        inFlight = false
      }
    }

    function recheck() {
      if (!document.hidden) void load()
    }

    void load()
    const timer = setInterval(recheck, 30000)
    document.addEventListener('visibilitychange', recheck)
    window.addEventListener('focus', recheck)
    return () => {
      cancelled = true
      clearInterval(timer)
      document.removeEventListener('visibilitychange', recheck)
      window.removeEventListener('focus', recheck)
    }
  }, [auth, online, attempt])

  function retry() {
    setState({ status: 'loading' })
    setAttempt(attempt + 1)
  }

  return (
    <section aria-label="Household">
      {state.status === 'loading' && <p role="status">Checking your household access…</p>}
      {state.status === 'allowed' && (
        <>
          <h2>{state.name}</h2>
          <p role="status">{state.verifiedAt === null
            ? 'Household connected.'
            : `Saved household data. Access last verified on ${new Date(state.verifiedAt).toLocaleString()}.`}</p>
          <Meters auth={auth} />
          <Backups auth={auth} />
        </>
      )}
      {state.status === 'error' && (
        <>
          <p role="alert">{state.message}</p>
          <button type="button" onClick={retry}>Try again</button>
        </>
      )}
    </section>
  )
}
