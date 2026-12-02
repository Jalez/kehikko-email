#!/usr/bin/env bun
/**
 * The hand test's probe for option D in docs/secret-store.md: an item in the
 * login keychain whose access list trusts NO application, written and read
 * from inside Bun through Security.framework (bun:ffi), with no subprocess and
 * nothing in argv. A person runs it (HAND-TESTS.md); no test, workflow or
 * agent does, because `read` shows a macOS dialog by design.
 *
 *   bun hand/keychain-probe.ts dry      # resolves the calls; touches no keychain, shows nothing
 *   bun hand/keychain-probe.ts add      # writes a throwaway item, trusting no app
 *   bun hand/keychain-probe.ts read     # reads it back: macOS should ask first
 *   bun hand/keychain-probe.ts remove   # deletes the throwaway item
 *
 * The item is service `kehikot.email.hand-test`, account `hand-test`; its value
 * is random, made by `add`, and never printed: `add` and `read` print the first
 * 12 hex characters of its SHA-256 so the two can be compared.
 *
 * Why an empty array: Security/SecAccess.h, SecAccessCreate: "trustedlist ...
 * which applications should be allowed to access an item without triggering
 * confirmation dialogs. If NULL, defaults to (just) the application creating
 * the item. To set no applications, pass a CFArray with no elements."
 */
import { createHash, randomBytes } from 'node:crypto'

import { dlopen, FFIType, ptr, read, type Pointer } from 'bun:ffi'

const SERVICE = 'kehikot.email.hand-test'
const ACCOUNT = 'hand-test'
const UTF8 = 0x08000100
const errSecSuccess = 0
const errSecItemNotFound = -25300
const errSecDuplicateItem = -25299
const errSecUserCanceled = -128
const errSecAuthFailed = -25293
const errSecInteractionNotAllowed = -25308

const libSystem = dlopen('/usr/lib/libSystem.B.dylib', {
  dlopen: { args: [FFIType.cstring, FFIType.i32], returns: FFIType.ptr },
  dlsym: { args: [FFIType.ptr, FFIType.cstring], returns: FFIType.ptr },
})

const cf = dlopen('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation', {
  CFStringCreateWithCString: { args: [FFIType.ptr, FFIType.cstring, FFIType.u32], returns: FFIType.ptr },
  CFDataCreate: { args: [FFIType.ptr, FFIType.ptr, FFIType.i64], returns: FFIType.ptr },
  CFDataGetBytePtr: { args: [FFIType.ptr], returns: FFIType.ptr },
  CFDataGetLength: { args: [FFIType.ptr], returns: FFIType.i64 },
  CFArrayCreate: { args: [FFIType.ptr, FFIType.ptr, FFIType.i64, FFIType.ptr], returns: FFIType.ptr },
  CFArrayGetCount: { args: [FFIType.ptr], returns: FFIType.i64 },
  CFDictionaryCreateMutable: { args: [FFIType.ptr, FFIType.i64, FFIType.ptr, FFIType.ptr], returns: FFIType.ptr },
  CFDictionarySetValue: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.void },
  CFRelease: { args: [FFIType.ptr], returns: FFIType.void },
})

const sec = dlopen('/System/Library/Frameworks/Security.framework/Security', {
  SecAccessCreate: { args: [FFIType.ptr, FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  SecItemAdd: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  SecItemCopyMatching: { args: [FFIType.ptr, FFIType.ptr], returns: FFIType.i32 },
  SecItemDelete: { args: [FFIType.ptr], returns: FFIType.i32 },
})

const c = (text: string) => Buffer.from(`${text}\0`, 'utf8')
const RTLD_LAZY = 1
const handles = {
  cf: libSystem.symbols.dlopen(c('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation'), RTLD_LAZY) as Pointer | null,
  sec: libSystem.symbols.dlopen(c('/System/Library/Frameworks/Security.framework/Security'), RTLD_LAZY) as Pointer | null,
}

/** The address of a data symbol (a struct of callbacks). */
function address(handle: Pointer | null, name: string): Pointer {
  const found = (handle ? libSystem.symbols.dlsym(handle, c(name)) : null) as Pointer | null
  if (!found) throw new Error(`${name} was not found.`)
  return found
}

/** The value of a data symbol that holds a pointer (a CFStringRef constant such as kSecClass). */
function constant(handle: Pointer | null, name: string): Pointer {
  const value = read.ptr(address(handle, name)) as unknown as Pointer
  if (!value) throw new Error(`${name} is empty.`)
  return value
}

const K = {
  kSecClass: constant(handles.sec, 'kSecClass'),
  kSecClassGenericPassword: constant(handles.sec, 'kSecClassGenericPassword'),
  kSecAttrService: constant(handles.sec, 'kSecAttrService'),
  kSecAttrAccount: constant(handles.sec, 'kSecAttrAccount'),
  kSecAttrLabel: constant(handles.sec, 'kSecAttrLabel'),
  kSecAttrAccess: constant(handles.sec, 'kSecAttrAccess'),
  kSecValueData: constant(handles.sec, 'kSecValueData'),
  kSecReturnData: constant(handles.sec, 'kSecReturnData'),
  kCFBooleanTrue: constant(handles.cf, 'kCFBooleanTrue'),
  keyCallBacks: address(handles.cf, 'kCFTypeDictionaryKeyCallBacks'),
  valueCallBacks: address(handles.cf, 'kCFTypeDictionaryValueCallBacks'),
  arrayCallBacks: address(handles.cf, 'kCFTypeArrayCallBacks'),
}

const owned: Pointer[] = []
/** A CoreFoundation object this probe made or was handed, released at the end. bun:ffi types a pointer as `number | bigint`. */
function keep(made: unknown, what: string): Pointer {
  const pointer = made as Pointer | null
  if (!pointer) throw new Error(`Could not make ${what}.`)
  owned.push(pointer)
  return pointer
}
const cfString = (text: string) => keep(cf.symbols.CFStringCreateWithCString(null, c(text), UTF8), `the string ${text}`)

function query(extra: [Pointer, Pointer][] = []): Pointer {
  const dict = keep(cf.symbols.CFDictionaryCreateMutable(null, 0, K.keyCallBacks, K.valueCallBacks), 'a query')
  const pairs: [Pointer, Pointer][] = [
    [K.kSecClass, K.kSecClassGenericPassword],
    [K.kSecAttrService, cfString(SERVICE)],
    [K.kSecAttrAccount, cfString(ACCOUNT)],
    ...extra,
  ]
  for (const [key, value] of pairs) cf.symbols.CFDictionarySetValue(dict, key, value)
  return dict
}

const fingerprint = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex').slice(0, 12)

function said(status: number): string {
  switch (status) {
    case errSecSuccess: return 'done'
    case errSecItemNotFound: return 'no such item'
    case errSecDuplicateItem: return 'the item is there already: run remove first'
    case errSecUserCanceled: return 'refused: Deny was pressed'
    case errSecAuthFailed: return 'refused: the keychain password was wrong'
    case errSecInteractionNotAllowed: return 'refused: macOS could not ask (no user session?)'
    default: return `failed with OSStatus ${status}`
  }
}

function emptyTrustedList(): Pointer {
  const array = keep(cf.symbols.CFArrayCreate(null, null, 0, K.arrayCallBacks), 'an empty array')
  if (Number(cf.symbols.CFArrayGetCount(array)) !== 0) throw new Error('The trusted list is not empty.')
  return array
}

function add(): void {
  const value = randomBytes(24)
  const data = keep(cf.symbols.CFDataCreate(null, ptr(value), value.length), 'the value')
  const out = new BigUint64Array(1)
  const status = sec.symbols.SecAccessCreate(cfString('Kehikot Email hand test'), emptyTrustedList(), ptr(out))
  if (status !== errSecSuccess || !out[0]) throw new Error(`SecAccessCreate ${said(status)}`)
  const access = keep(Number(out[0]) as unknown as Pointer, 'the access list')
  const added = sec.symbols.SecItemAdd(query([[K.kSecValueData, data], [K.kSecAttrAccess, access], [K.kSecAttrLabel, cfString('Kehikot Email hand test')]]), null)
  console.log(`add: ${said(added)}${added === errSecSuccess ? `, value ${fingerprint(value)}` : ''}`)
}

function readBack(): void {
  const out = new BigUint64Array(1)
  const status = sec.symbols.SecItemCopyMatching(query([[K.kSecReturnData, K.kCFBooleanTrue]]), ptr(out))
  if (status !== errSecSuccess || !out[0]) return void console.log(`read: ${said(status)}`)
  const data = keep(Number(out[0]) as unknown as Pointer, 'the value read')
  const length = Number(cf.symbols.CFDataGetLength(data))
  console.log(`read: done, value ${fingerprint(copied(cf.symbols.CFDataGetBytePtr(data), length))}`)
}

function copied(bytes: unknown, length: number): Uint8Array {
  const at = bytes as Pointer | null
  if (!at) throw new Error('The value read has no bytes.')
  const copy = new Uint8Array(length)
  for (let i = 0; i < length; i++) copy[i] = read.u8(at, i)
  return copy
}

function remove(): void {
  console.log(`remove: ${said(sec.symbols.SecItemDelete(query()))}`)
}

function dry(): void {
  /* Everything `add` and `read` build, built and released, and no Security call made. */
  query([[K.kSecAttrLabel, cfString('dry')]])
  emptyTrustedList()
  console.log(`dry: Bun ${Bun.version}; CoreFoundation and Security resolved; an empty trusted list and a query were built; no keychain was touched.`)
}

const verb = process.argv[2]
try {
  if (verb === 'dry') dry()
  else if (verb === 'add') add()
  else if (verb === 'read') readBack()
  else if (verb === 'remove') remove()
  else console.log('Say dry, add, read or remove.')
} finally {
  for (const one of owned.reverse()) cf.symbols.CFRelease(one)
}
