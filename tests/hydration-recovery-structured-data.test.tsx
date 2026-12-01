import { describe, it, expect } from 'vitest'
import * as React from 'react'
import { hydrateRoot } from 'react-dom/client'

// A document-level hydration recovery keeps server <script> nodes so they are
// never executed twice, then client-renders the tree, which emits its own
// scripts again. For inert JSON-LD that leaves two identical nodes: crawlers
// merge nodes sharing an `@id`, so the item ends up with repeated fields
// (Google Search Console: "Review has multiple aggregate ratings").

const structuredData =
  '{"@context":"https://schema.org","@type":"SoftwareApplication","@id":"https://example.com/#app","aggregateRating":{"@type":"AggregateRating","ratingValue":"4.9","ratingCount":64}}'
const inlineScript = 'window.__inline = (window.__inline || 0) + 1'

function buildDocumentFrom(html: string): Document {
  return new (globalThis as any).DOMParser().parseFromString(html, 'text/html')
}

function Label({ text }: { text: string }) {
  return <span id="label">{text}</span>
}

function App({ label }: { label: string }) {
  return (
    <html>
      <head>
        <title>app</title>
        <meta name="description" content="app" />
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: structuredData }} />
      </head>
      <body>
        <nav>
          <a href="/ru">
            <Label text={label} />
          </a>
        </nav>
      </body>
    </html>
  )
}

// Server and client disagree on the label, e.g. two ICU versions formatting
// `Intl.DisplayNames('ru').of('ru')` as "Русский" and "русский".
const serverHtml = `<!doctype html><html><head><title>app</title><meta name="description" content="app"><script type="application/ld+json">${structuredData}</script><script>${inlineScript}</script></head><body><nav><a href="/ru"><span id="label">Русский</span></a></nav></body></html>`

describe('document hydration recovery', () => {
  it('does not duplicate JSON-LD scripts the client render recreates', () => {
    const doc = buildDocumentFrom(serverHtml)
    const errors: unknown[] = []

    hydrateRoot(doc as any, <App label="русский" />, {
      onRecoverableError: (error) => errors.push(error),
    })

    expect(errors.length).toBeGreaterThanOrEqual(1)
    expect(doc.querySelector('#label')?.textContent).toBe('русский')
    const structuredDataScripts = doc.querySelectorAll('script[type="application/ld+json"]')
    expect(structuredDataScripts).toHaveLength(1)
    expect(structuredDataScripts[0]!.textContent).toBe(structuredData)
  })

  it('still keeps server scripts that are not structured data', () => {
    const doc = buildDocumentFrom(serverHtml)

    hydrateRoot(doc as any, <App label="русский" />, { onRecoverableError: () => {} })

    const executableScripts = Array.from(doc.querySelectorAll('script')).filter(
      (script) => script.textContent === inlineScript,
    )
    expect(executableScripts).toHaveLength(1)
  })
})
