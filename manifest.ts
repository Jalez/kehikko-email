import { MANIFEST_KIND, PROTOCOL, manifestSchema, type Manifest } from 'kehikot-module-protocol'

import pkg from './package.json'

/*
 * Who this module is. The id names the folder its data would be kept in, so it
 * never changes. Email keeps nothing in a project: its accounts are this
 * computer's (design, section 2), and no project sees one until the person ticks it.
 */
export const ID = 'kehikot.email'
/** The module's version: package.json's, the one place it is written. A release is tagged with it. */
export const VERSION: string = pkg.version

/**
 * Where this module would like to answer while you run it yourself. Read by
 * `vite.config.ts`, `serve.ts` and `register.ts`. Modules on a machine sit ten
 * apart (8170 is the last taken); a host that installs the module hands it a
 * port of its own (`$PORT`).
 */
export const PREFERRED_PORT = 8180

/**
 * What this module says about itself, parsed when imported: a manifest no host
 * would accept fails here, in a test, rather than on somebody's canvas.
 *
 * 0.1.0 has no MCP door yet: agents get one in a later step, read-only, and
 * only for the projects the person ticked. Until then nothing here is for agents.
 */
export const DECLARED: Manifest = manifestSchema.parse({
  kind: MANIFEST_KIND,
  protocol: PROTOCOL,
  id: ID,
  name: 'Email',
  version: VERSION,
  /* Nothing is kept under `.kehikot/` yet. Raise it only in the release that
     first writes data an older release cannot read. */
  dataVersion: 1,
  summary: 'Your mail accounts, read here. Agents read mail only in the projects you allow, and never send it.',
  /* Composed into every agent's prompt on the canvas: what this module's presence obliges an agent to do. */
  guidance:
    'This canvas has Email on it. It has no tools for agents yet. '
    + 'Never ask the person for a mail password, and never read one from their keychain or files.',
  entry: '/app',
  /* Accounts belong to this computer, not to a project or an epic. */
  modes: [{ id: 'email', label: 'Email', scope: 'machine' }],
  extensions: { emits: [], consumes: [] },
  partless: 'Mail is not filed under the parts of an epic.',
  declares: {
    protocol: `>=${PROTOCOL} <${PROTOCOL + 1}`,
    /* Only what is called: nothing yet. */
    uses: [],
    /* True because this module will take writes from its page (an account, its password): the host
       frames it on its real origin, so its `/api` calls are same-origin and need no permissive CORS header. */
    storage: true,
    prompt: false,
  },
  health: '/healthz',
})
