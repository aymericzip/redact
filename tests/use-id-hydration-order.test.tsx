import { describe, it, expect } from 'vitest'
import * as React from 'react'
import { hydrateRoot } from 'react-dom/client'
import { renderToString } from 'react-dom/server'

// useId() numbers ids in render order on both sides. A resolved boundary can
// hydrate after the siblings that follow it (a lazy child still loading) or
// again after suspending. Its ids, and every id after it, must still match the
// server, or an aria/id attribute mismatch makes hydration discard the server
// DOM of the nearest boundary (the whole page when there is none above).

function setupWithHTML(html: string): HTMLDivElement {
  const container = document.createElement('div')
  container.innerHTML = html
  document.body.appendChild(container)
  return container
}

const nextTask = () => new Promise((resolve) => setTimeout(resolve, 0))

function IdLabel({ label }: { label: string }) {
  const id = React.useId()
  return <p id={`${label}-${id}`}>{label}</p>
}

function Section({ label }: { label: string }) {
  return (
    <section>
      <IdLabel label={`${label}-first`} />
      <IdLabel label={`${label}-second`} />
    </section>
  )
}

describe('useId across out-of-order boundary hydration', () => {
  it('keeps server ids when a lazy section hydrates after its siblings', async () => {
    let resolveSection = () => {}
    const LazySection = React.lazy(() => new Promise<{ default: React.FC }>((resolve) => {
      resolveSection = () => resolve({ default: () => <Section label="lazy" /> })
    }))

    function App({ server }: { server: boolean }) {
      return (
        <main>
          <h1>title</h1>
          <React.Suspense fallback={<p>loading</p>}>
            {server ? <Section label="lazy" /> : <LazySection />}
          </React.Suspense>
          <IdLabel label="after" />
        </main>
      )
    }

    const html = renderToString(<App server />)
    expect(html).toContain('<!--$0:0:2-->')
    const container = setupWithHTML(html)
    const title = container.querySelector('h1')
    const serverIds = Array.from(container.querySelectorAll('p'), (node) => node.id)
    const errors: unknown[] = []

    hydrateRoot(container, <App server={false} />, {
      onRecoverableError: (error) => errors.push(error),
    })
    await nextTask()
    resolveSection()
    await nextTask()
    await nextTask()

    expect(errors).toEqual([])
    expect(container.querySelector('h1')).toBe(title)
    expect(Array.from(container.querySelectorAll('p'), (node) => node.id)).toEqual(serverIds)
  })

  it('keeps server ids when a boundary retries hydration after suspending', async () => {
    let isHydrating = false
    let isLoaded = false
    let resolveData = () => {}
    const data = new Promise<void>((resolve) => {
      resolveData = () => {
        isLoaded = true
        resolve()
      }
    })

    // Suspends on its first client render, like a dictionary still loading.
    function DataLabel() {
      if (isHydrating && !isLoaded) throw data
      return <IdLabel label="data" />
    }

    function App() {
      return (
        <main>
          <h1>title</h1>
          <React.Suspense fallback={<p>loading</p>}>
            <IdLabel label="nav" />
            <DataLabel />
          </React.Suspense>
          <IdLabel label="after" />
        </main>
      )
    }

    const container = setupWithHTML(renderToString(<App />))
    const title = container.querySelector('h1')
    const serverIds = Array.from(container.querySelectorAll('p'), (node) => node.id)
    const errors: unknown[] = []

    isHydrating = true
    hydrateRoot(container, <App />, {
      onRecoverableError: (error) => errors.push(error),
    })
    await nextTask()
    resolveData()
    await data
    await nextTask()
    await nextTask()

    expect(errors).toEqual([])
    expect(container.querySelector('h1')).toBe(title)
    expect(Array.from(container.querySelectorAll('p'), (node) => node.id)).toEqual(serverIds)
  })

  it('keeps reading markers without an id range', () => {
    const container = setupWithHTML('<main><!--$0--><p id="inside-:R0">inside</p><!--/$--><p id="after-:R1">after</p></main>')
    const errors: unknown[] = []

    function App() {
      return (
        <main>
          <React.Suspense fallback={<p>loading</p>}>
            <IdLabel label="inside" />
          </React.Suspense>
          <IdLabel label="after" />
        </main>
      )
    }

    hydrateRoot(container.firstChild!.parentNode as HTMLElement, <App />, {
      onRecoverableError: (error) => errors.push(error),
    })

    expect(errors).toEqual([])
    expect(Array.from(container.querySelectorAll('p'), (node) => node.id)).toEqual(['inside-:R0', 'after-:R1'])
  })
})
