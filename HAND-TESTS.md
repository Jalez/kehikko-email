# Hand tests for Email

Nothing here is run by a test, a workflow or an agent: part 2 shows macOS keychain dialogs and
writes a throwaway item to your login keychain. It answers what reading the source cannot: does
macOS really ask you each time Email reads a password (option D in
[docs/secret-store.md](docs/secret-store.md))? About 10 minutes, on your Mac, in a Terminal window
of your own (not an agent's).

```bash
cd ~/Projects/kehikko-modules/kehikko-email   # a checkout with this branch, after bun install
APP=/Applications/Kehikot.app/Contents/MacOS/kehikko-host
```

The probe touches one item only: service `kehikot.email.hand-test`, account `hand-test`, a random
value it never prints (it prints the first 12 characters of its SHA-256, so `add` and `read` can be
compared). Write down what each step printed and what each dialog said, word for word.

## 1. The probe runs in the app's own Bun

| # | Do | It must |
|---|---|---|
| 1a | `bun hand/keychain-probe.ts dry` | print `dry: Bun 1.4.4; ... no keychain was touched.` No dialog |
| 1b | `$APP hand/keychain-probe.ts dry` | print the same, from the app's binary. No dialog |

## 2. The keychain asks you, every time

| # | Do | It must |
|---|---|---|
| 2a | `bun hand/keychain-probe.ts add` | print `add: done, value <12 characters>`. **No dialog.** |
| 2b | Keychain Access › login › search `kehikot.email.hand-test` › open it › Access Control | show "Confirm before allowing access" chosen, and **no** application in the list below it |
| 2c | `bun hand/keychain-probe.ts read`, then press **Deny** | show a dialog first. Write down its whole text, which program it names, whether it asks for your login password, and its buttons. Then print `read: refused: Deny was pressed` |
| 2d | `bun hand/keychain-probe.ts read`, then press **Allow** | show the dialog again, then print `read: done, value <the same 12 characters as 2a>` |
| 2e | `bun hand/keychain-probe.ts read` once more, press **Allow** | show the dialog AGAIN: one Allow is for one read |
| 2f | `$APP hand/keychain-probe.ts read`, press **Allow** | show the dialog, naming `kehikko-host` (write down what it names), then the same value |
| 2g | `security find-generic-password -s kehikot.email.hand-test` | print the item's attributes and **no** password, with no dialog. Write down which attributes are shown |
| 2h | `security find-generic-password -s kehikot.email.hand-test -w`, press **Deny** | show a dialog naming `security`. This is what an agent with a shell would get |
| 2i | `$APP hand/keychain-probe.ts read`, press **Always Allow** this one time; then run it again | the second run reads with **no** dialog. This is the hole "Always Allow" opens. Keychain Access › Access Control (reopen the item) now lists `kehikko-host` |
| 2j | `bun hand/keychain-probe.ts remove` | print `remove: done`. Write down whether a dialog appeared |
| 2k | `bun hand/keychain-probe.ts read` | print `read: no such item`, no dialog. Keychain Access no longer finds it |

If 2i was skipped or interrupted, still run 2j: nothing else removes the item.

## What the answers decide

- **2c, 2d, 2e and 2f each showed a dialog:** option D does what you decided. Email's next step
  keeps the password that way, checks on every start that no application was added to the
  item's list (2i), and tells you to press Allow, never Always Allow.
- **Any of them read with no dialog:** option D does not hold. Email does not store a password
  until a signed helper with Touch ID (option E) exists.
- Write down for both: whether the dialog asked for your login password or only for a click,
  and the macOS version (`sw_vers`).

## Not held, and known

- The dialog an agent's script run by `kehikko-host` causes looks the same as Email's (2f). You
  tell them apart by when they appear: right after Email starts, or at any other time. Deny the
  other times.
- "Always Allow" cannot be switched off for this kind of item (2i). Email can only notice it and
  ask again.
- The item's name and account are readable without a dialog (2g); they say "Kehikot Email" and a
  random id, never your address.
