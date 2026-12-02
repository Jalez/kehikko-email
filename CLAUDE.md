# Email — notes for agents

A Kehikot module: your mail accounts, read in Kehikot by the person and, where they allow it, by
agents. Started from Jalez/kehikko-module-template (copied in). The whole guide is
[Building a module](https://github.com/Jalez/kehikko-protocol/blob/main/docs/building-a-module.md);
what follows is how THIS repository is built, and the rules a change here keeps.

## The person's decisions (hold them)

1. **The account password is never silently readable by an agent with a shell.** macOS asks the
   person when Email starts. Which store does that: [docs/secret-store.md](docs/secret-store.md);
   the check only a person runs: [HAND-TESTS.md](HAND-TESTS.md). If no store can, stop and say so.
2. **No project sees any account until the person ticks it.**
3. **0.1.0 reads only.** No drafts, no send.
4. **Other modules get only what the person picks.** No module searches mail.

## Where things are

| | |
|---|---|
| `manifest.ts` | Who the module is. `DECLARED`; the version is package.json's. |
| `doors.ts` | Every door but the page. Pure `answer()`; tests call it directly. |
| `serve.ts`, `build.ts` | The server over the built page, and the build; what a ready-built bundle runs. |
| `server/secrets.ts` | THE secret store, and the only file that may reach a keychain. Memory double only, for now. |
| `src/app.tsx` | The page. `Screen` renders from a plain `Host`, so tests need no host. |
| `test/standins/` | Stand-in IMAP and SMTP servers and throwaway certificates, for tests. |
| `test/proof/` | What the mail libraries must do, run in-process and as a built bundle. |
| `hand/keychain-probe.ts` | Run by a person for HAND-TESTS.md. Never imported, never run by an agent. |

## The rules

- **Never a real account, never the network.** Tests talk to stand-ins on loopback, on ports the
  OS assigns, never one of 20000–21999, and connect only to a port a server of their own process
  is listening on (`ownAddress` in `test/standins/ports.ts`).
- **Never show a macOS dialog or touch the person's keychain** from a test, a script an agent runs,
  or CI. `hand/keychain-probe.ts dry` is the only part of it an agent may run.
- **A password is a `Secret`** (`server/secrets.ts`): it prints as `[secret]`. Library loggers are
  off (`logger: false`). A result carries an error code and our words, never a server's message.
  `test/canary.test.ts` plants a canary password and fails on any output that holds it.
- **The secret store is one file.** Nothing but `server/secrets.ts` names a keychain API, the
  `security` tool or `bun:ffi` (`test/secrets.test.ts`). Never `allowUnrestrictedAccess`.
- **TLS always.** Verification on, TLS 1.2 or later, STARTTLS mandatory where it is used, no login
  in the clear.
- **Mail text is somebody else's words.** Drawn as text, never as markup or links; HTML only
  through DOMPurify, never sanitised on happy-dom (it lets `<script>` through; see
  `test/mail-runtime.test.ts`).
- **Storage.** Nothing in a project. Machine-level state, when it comes, in the Kehikot folder
  with its own entry in Kehikot's storage allowlist.
- **Page-only writes.** Every page request will carry the ticket, GETs included.
- **Plain language.** Every sentence a person reads says what happened and what to do.

## Working on it

```
bun test && bun run typecheck   # before every commit, with Bun 1.4.4 (the app's)
bun run build
bun run stub                    # look at it, framed, without Kehikot
```

Write the test first.

## Releasing

Not yet. `.github/workflows/release.yml` has no push-to-main trigger: a release starts only from
the owner's `v*` tag or "Run workflow", and "Run workflow" tags only when `notes/<version>.md`
exists. There are none; `test/release.test.ts` holds both. Until the first release `ci.yml` runs
the checks inline instead of the shared `module-ci.yml`, which would fail a version without notes.
The release pull request adds the notes (see `notes/README.md`), puts the push-to-main trigger back
if the person wants merges to release, and switches `ci.yml` to the shared workflow.
