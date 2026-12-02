# Where Email keeps an account's password

The person's decision (2026-12): **an agent with a shell must not be able to read the password
silently. macOS asks the person when Email starts.** If no way of storing it does that, Email stops
here.

This page is what is possible on macOS, with the evidence for each claim. "Proved" means run on
this Mac in a way that touches no keychain and shows no dialog; "from the source" or "from Apple's
header" means read, not run; "unverified" means only the hand test ([HAND-TESTS.md](../HAND-TESTS.md))
can show it. Nothing here was run against the person's keychain.

## What Email runs as

- The app runs a module with its own host binary acting as Bun:
  `/Applications/Kehikot.app/Contents/MacOS/kehikko-host`, Bun **1.4.4** (revision `38afee6c8`).
  Proved: the binary carries the strings `Bun v1.4.4` and `38afee6c8`; kehikko-desktop's
  `release.yml` pins `bun-version: 1.4.4` for the build ("this Bun is compiled into the host and
  installs every module"). The `bun` on this Mac is the same build (`bun --revision`).
- **That binary runs any script anyone hands it.** From the host's source
  (`server/base/asBun.ts`): "a compiled host given any [arguments] is not being asked to be a
  host: it re-runs itself as Bun with those arguments". So any program the person runs, an
  agent's shell included, can run code as `kehikko-host`.
- It is signed with the Developer ID of team `2L45433ZVG`, hardened runtime, with the
  entitlements `allow-jit`, `allow-unsigned-executable-memory` and
  `disable-library-validation`, and no keychain entitlements (proved: `codesign -d`).

## How a Mac keychain decides who may read an item

Apple, TN3137 "On Mac keychain APIs and implementations" (fetched 2026-12-02):

- There are two keychains. The **file-based** one (the login keychain) "uses access control
  lists (SecAccess)". The **data protection** one "uses keychain access groups, supplemented by an
  optional access control object", and those groups come from "code signing entitlements. These
  entitlements must be authorized by a provisioning profile. Your program needs an app-like
  bundle structure in which to embed that profile ... not for command-line tools."
- "Protecting an item with biometrics (Touch ID and Face ID)" requires the data protection
  keychain.
- SecItem "defaults to targeting the file-based keychain".

The file-based keychain's access list, from Apple's header `Security/SecAccess.h`
(`SecAccessCreate`): "trustedlist: ... which applications should be allowed to access an item
without triggering confirmation dialogs. **If NULL, defaults to (just) the application creating
the item. To set no applications, pass a CFArray with no elements.**"

And from `man security`, `add-generic-password`: "By default, the application which creates an
item is trusted to access its data without warning. You can remove this default access by
explicitly specifying an empty app pathname: `-T ""`."

## The options

| | Option | Asks the person each start? | An agent with a shell |
|---|---|---|---|
| A | `Bun.secrets.set` (default) | **No** | Reads it silently, by running a script with `kehikko-host` |
| B | `Bun.secrets.set({ allowUnrestrictedAccess: true })` | **No** | Same as A at best; Bun's own comment says every app |
| C | The `security` tool, item made with `-T ""` | Yes (unverified) | Gets the same dialog, naming "security"; one "Always Allow" opens it to every program |
| D | Security.framework from Email's own process (bun:ffi), access list with no trusted app | Yes (unverified) | Gets the same dialog, naming "kehikko-host"; "Always Allow" opens it to every script |
| E | A small signed helper in an app-like bundle, data protection keychain, `kSecAccessControlUserPresence` | Yes: Touch ID or the Mac's password, with Email's own sentence | Cannot see the item at all; running the helper itself shows the same Touch ID prompt |

### A. `Bun.secrets`, as it is

From the source, `src/jsc/bindings/SecretsDarwin.cpp` at tag `bun-v1.4.4`: `setPassword` builds a
SecItem query of class, account, service and data and calls `SecItemAdd`, adding `kSecAttrAccess`
only when `allowUnrestrictedAccess` is set. Without it macOS's default applies: the creating
application, `kehikko-host`, is trusted. Every script run by `kehikko-host` is that application,
so an agent reads the password with no dialog. The options object has nothing else: no access
list, no access control, no data protection keychain. `Bun.secrets` exists in 1.4.4 with `get`,
`set` and `delete` (proved: `typeof Bun.secrets`, not called). **Fails the decision.**

### B. `allowUnrestrictedAccess: true`

The same file: `SecAccessCreate(description, nullptr /* trustedList - nullptr means all
applications have access */, &accessRef)`. Apple's header says a NULL list means "(just) the
application creating the item", not every application, so Bun's comment and Apple's header
disagree. Either way it never asks. **Fails; never use it** (test/secrets.test.ts refuses it in
any file).

### C. The `security` tool with `-T ""`

`man security` (above) says `-T ""` removes the creator's silent access, so every read should ask.
Two ways around argv, where a password is visible to every process (`ps`): `-w` last on the line
makes the tool prompt for it ("Put at end of command to be prompted (recommended)"), and `security
-i` reads whole commands from stdin ("allow the user to enter multiple commands on stdin").
Neither was run. Against it: the dialog names **security**, so a dialog from Email and one from an
agent's `security find-generic-password -w` look the same, and a single "Always Allow" puts
`/usr/bin/security` on the item's list, after which **every** program reads it silently through
that tool. Worse than D on every count.

### D. Security.framework from Email's process, trusting no application

The calls Bun itself makes (`SecItemAdd`, `SecItemCopyMatching`, `SecItemDelete`), plus
`SecAccessCreate` with an **empty** array, made from Email's own process through `bun:ffi`: no
subprocess, nothing in argv, the password only in Email's memory. Apple's header says an empty
list means no application reads without "triggering confirmation dialogs".
`hand/keychain-probe.ts` is this option, written for the hand test. Proved here: under Bun 1.4.4,
its `dry` step resolves every CoreFoundation and Security function and constant it needs and
builds the empty list and the query (no Security call made, no keychain touched).

Unverified, and the reason for the hand test: that the dialog appears on every read; whether it
asks for the login password or only a click; what it names; whether adding or deleting asks
too; whether it works from the signed app (`kehikko-host` has the JIT entitlements `bun:ffi`
needs, which suggests yes); what an app update does.

Against it: the dialog names `kehikko-host`, the same name an agent's script run by that binary
gets, so the person can tell them apart only by when it appears (right after Email starts, or
not). "Always Allow" adds `kehikko-host` to the list, and from then on any script reads it
silently. Email can probably see that happen: the access list should be readable without the password
(`SecKeychainItemCopyAccess`; unverified, the hand test's step 2f), so on every start Email can refuse an item that trusts any
application, say so in words, and ask for the password again. SecAccess calls are deprecated in
the SDK (`API_DEPRECATED("SecKeychain is deprecated", macos(10.2, 10.10))`); TN3137 says the
file-based keychain "is on the road to deprecation" but not deprecated.

The item's service and account are visible to any program without a dialog (attributes, not the
password), so the account is named by Email's random id and the label says only "Kehikot Email".

### E. A signed helper with Touch ID

A small helper (as the desktop's `kehikko-page` is), in an app-like bundle with a Developer ID
provisioning profile granting a keychain access group, storing the password in the data
protection keychain with `SecAccessControlCreateWithFlags(..., kSecAccessControlUserPresence)`.
Every read asks for Touch ID or the Mac's password, with a sentence Email sets; there is no
"Always Allow"; programs outside the access group cannot find the item at all. This is the only
option where a click cannot widen access. It needs work in kehikko-desktop (the helper, its
entitlements and profile, its release signing) and works only in the signed app, not from a
checkout. An agent can still run the helper and cause the same prompt, which the person can
refuse.

## Recommendation

**D for 0.1.0, if the hand test passes; E as the later, stronger store.** D is the only option
that meets the decision with this module alone, keeps the password out of every subprocess and
argv, and can be checked on each start against "Always Allow". It is not implemented yet: until
the person runs HAND-TESTS.md part 2 and agrees, Email has only the memory double
(`server/secrets.ts`) and keeps no password anywhere. If the hand test shows no dialog on
`read`, D fails and Email waits for E.

Words for the person, whichever is chosen: "Email keeps the password in your Mac's keychain. Your
Mac asks you each time Email starts. Press **Allow**, never Always Allow. If your Mac asks when you
did not just start Email, press **Deny**: something else is trying to read it."
