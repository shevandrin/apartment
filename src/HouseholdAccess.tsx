import { useEffect, useState } from 'react'
import Meters from './Meters'
import type { Auth } from 'firebase/auth'
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore'

type AccessState =
  | { status: 'loading' }
  | { status: 'allowed'; name: string }
  | { status: 'error'; message: string }

export default function HouseholdAccess({ auth }: { auth: Auth }) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<AccessState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    const household = doc(getFirestore(auth.app), 'households', 'apartment')

    getDocFromServer(household).then(
      (snapshot) => {
        if (cancelled) return

        if (!snapshot.exists()) {
          setState({ status: 'error', message: 'Your household could not be found.' })
          return
        }

        const name: unknown = snapshot.data().name
        setState({
          status: 'allowed',
          name: typeof name === 'string' && name.trim() ? name : 'Our apartment',
        })
      },
      (error: { code?: string }) => {
        if (cancelled) return

        setState({
          status: 'error',
          message: error.code === 'permission-denied'
            ? 'Household access is unavailable for this account. Ask the household administrator to check your membership.'
            : 'Could not check household access. Check your connection and try again.',
        })
      },
    )

    return () => { cancelled = true }
  }, [auth, attempt])

  function retry() {
    setState({ status: 'loading' })
    setAttempt(attempt + 1)
  }

  return (
    <section aria-label="Household">
      {state.status === 'loading' && <p role="status">Checking household access…</p>}
      {state.status === 'allowed' && (
        <>
          <h2>{state.name}</h2>
          <p role="status">Household connected.</p>
          <Meters auth={auth} />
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
