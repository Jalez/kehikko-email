import { useState } from 'react'

import { Cover, coverFor, useServerStanding } from 'kehikot-module-protocol/client/react'

import { useKehikot, type Host } from '@/wire/use-kehikot'

/**
 * The page. 0.1.0, step 1: it says what Email will be and that nothing is
 * connected yet. Accounts, the list and plain-text reading come in the steps
 * after this one (design, section 6).
 */
export function App() {
  const host = useKehikot()
  return <Screen host={host} />
}

/**
 * Everything drawn, from a plain `Host`, so a test draws it with a made-up
 * context (test/render.test.tsx).
 */
export function Screen({ host }: { host: Host }) {
  /* What this page's own server last did, learned by every `ask()`: it stopped, or restarted under this page. */
  const server = useServerStanding()
  const [, setAgain] = useState(0)
  /* Accounts belong to this computer: no project or epic is needed to draw the page. */
  const cover = coverFor({ ...host, server }, { project: false })

  return (
    <div className="flex h-screen min-w-0 flex-col text-sm">
      {host.where === 'unhosted' ? (
        <header className="flex min-h-9 shrink-0 items-center gap-2 border-b px-2">
          <span className="text-xs font-medium">Email</span>
        </header>
      ) : null}
      <main className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {cover ? (
          <Cover state={cover} name="Email" onRetry={() => setAgain((n) => n + 1)} />
        ) : (
          <section className="flex max-w-prose flex-col gap-2" data-testid="empty">
            <p className="font-medium">No mail accounts yet.</p>
            <p className="text-muted-foreground text-xs">
              This version of Email cannot add an account yet. When it can, you will add one here, and
              your Mac will ask you before Email reads its password each time Email starts.
            </p>
          </section>
        )}
      </main>
    </div>
  )
}
