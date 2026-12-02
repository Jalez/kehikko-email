import { useHost, type Host as ProtocolHost } from 'kehikot-module-protocol/client/react'
import type { HostEvents } from 'kehikot-module-protocol/client'

import { ID } from '../../manifest.ts'

/**
 * What the screen needs from the host: the protocol's `useHost`, which has
 * already put the theme on <html> and flattened the context. A plain object,
 * so a screen renders in a test without a host.
 */
export type Host = Pick<ProtocolHost, 'where' | 'project' | 'projectPath' | 'epic' | 'theme'>

export function useKehikot(events: HostEvents = {}): Host {
  return useHost(ID, events)
}
