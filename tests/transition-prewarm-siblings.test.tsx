import { act, startTransition, use, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it } from 'vitest'

type Deferred = { promise: Promise<string>, resolve: (value: string) => void }

it('starts every suspended sibling of a held transition in one pass', async () => {
  const container = document.createElement('div'), root = createRoot(container)
  const started: string[] = []
  const loads = new Map<string, Deferred>()
  // Like a data/i18n cache: a component starts its own load when it renders.
  const load = (key: string): Promise<string> => {
    let entry = loads.get(key)
    if (!entry) {
      let resolve!: (value: string) => void
      const promise = new Promise<string>(yes => { resolve = yes })
      entry = { promise, resolve }
      loads.set(key, entry)
      started.push(key)
    }
    return entry.promise
  }
  const Text = ({ name, locale }: { name: string, locale: string }) =>
    <span>{locale === 'en' ? `${name}-en` : use(load(`${name}-${locale}`))}</span>
  let setLocale!: (locale: string) => void
  function Page() {
    const [locale, set] = useState('en')
    setLocale = set
    return <>{['a', 'b', 'c'].map(name => <Text key={name} name={name} locale={locale} />)}</>
  }
  try {
    await act(() => root.render(<Page />))
    expect(container.textContent).toBe('a-enb-enc-en')
    await act(() => startTransition(() => setLocale('fr')))
    // The transition is held on the old UI…
    expect(container.textContent).toBe('a-enb-enc-en')
    // …but every sibling has started its load, not only the first.
    expect(started).toEqual(['a-fr', 'b-fr', 'c-fr'])
    await act(async () => {
      for (const [key, { resolve }] of loads) resolve(key)
      await Promise.all([...loads.values()].map(entry => entry.promise))
    })
    expect(container.textContent).toBe('a-frb-frc-fr')
    expect(started).toEqual(['a-fr', 'b-fr', 'c-fr'])
  } finally { await act(() => root.unmount()) }
})

it('keeps the held transition free of prewarmed DOM and state', async () => {
  const container = document.createElement('div'), root = createRoot(container)
  let resolve!: (value: string) => void
  const pending = new Promise<string>(yes => { resolve = yes })
  let renders = 0
  const Slow = ({ wait }: { wait: boolean }) => <b>{wait ? use(pending) : 'old'}</b>
  const Sibling = ({ wait }: { wait: boolean }) => { renders++; return <i>{wait ? 'new' : 'old'}</i> }
  let setWait!: (wait: boolean) => void
  function Page() {
    const [wait, set] = useState(false)
    setWait = set
    return <><Slow wait={wait} /><Sibling wait={wait} /></>
  }
  try {
    await act(() => root.render(<Page />))
    await act(() => startTransition(() => setWait(true)))
    expect(container.innerHTML).toBe('<b>old</b><i>old</i>')
    expect(renders).toBeGreaterThan(1)
    await act(async () => { resolve('done'); await pending })
    expect(container.innerHTML).toBe('<b>done</b><i>new</i>')
  } finally { await act(() => root.unmount()) }
})
