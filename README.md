# Email — a Kehikot module

Your mail accounts, read in Kehikot. Several accounts side by side, for you, and for your agents
only where you allow it.

**Not released, and not usable yet.** This first version is the start of the module: it draws an
empty page, and it proves that the mail libraries work in the Bun the Kehikot app ships. You cannot
add an account yet.

## What it will do (0.1.0)

- **Several accounts.** Gmail (with an app password) and other IMAP accounts, side by side.
- **Reading only.** Email reads your mail. 0.1.0 writes no drafts and sends nothing.
- **Your Mac asks for the password.** The password is kept in your Mac's keychain, and your Mac
  asks you each time Email starts, so no program, an agent included, reads it without asking you.
  How, and what only a hand test can still confirm: [docs/secret-store.md](docs/secret-store.md).
- **No project sees an account until you tick it.** An agent working in a project reads mail only
  from the accounts you ticked for that project, and only in the way you chose (off, or read).
- **Other modules get only what you pick.** A module never searches your mail; you hand it one
  message.
- **Mail stays on your Mac.** Nothing is copied to disk; nothing goes anywhere but your own mail
  server.

## Data

Nothing yet. Accounts will be kept in this computer's Kehikot folder, never in a project, and
passwords only in the keychain.

## Development

```
bun install
bun test               # the manifest, the doors, the page, the mail libraries, the bundle, the canary
bun run typecheck
bun run build          # the page, for serve.ts and the ready-built bundle
bun run stub           # look at it, framed, without Kehikot
```

The tests run with the Bun the app ships (1.4.4). They talk only to stand-in mail servers that the
tests start on this computer, on ports the system picks: never a real account, never the network.

[HAND-TESTS.md](HAND-TESTS.md) is what only a person can check (the keychain dialogs). How it is
built, and the rules a change keeps: [CLAUDE.md](CLAUDE.md). The design this follows was approved
before the repository was made.

## Libraries

Pinned to exact versions:

| Library | Version | Licence | Used for |
|---|---|---|---|
| imapflow | 2.12.2 | MIT | reading mail over IMAP |
| nodemailer | 10.6.2 | MIT-0 | sending, in a later version (proved now, unused in 0.1.0) |
| postal-mime | 4.2.1 | MIT-0 | reading a message's parts |
| DOMPurify | 3.5.0 | MPL-2.0 or Apache-2.0 | cleaning a message's HTML in the page |
| smtp-server | 3.21.8 | MIT-0 | tests only: a stand-in mail server |
| jsdom | 31.0.1 | MIT | tests only: a DOM to prove DOMPurify in |
