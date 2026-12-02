import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * Certificates for the stand-in servers, made fresh for each run with
 * `openssl` in a scratch folder and removed after: nothing secret is kept in
 * the repository, and no certificate here is trusted by anything but the test
 * that passes its `ca`.
 *
 * - `ca`: a made-up authority the tests trust explicitly.
 * - `good`: signed by `ca`, for 127.0.0.1 and localhost.
 * - `wrongName`: signed by `ca`, for mail.invalid only: a name mismatch.
 * - `rogue`: self-signed for 127.0.0.1: an authority nobody trusts.
 */
export interface Pair {
  key: string
  cert: string
}

export interface Certs {
  ca: string
  good: Pair
  wrongName: Pair
  rogue: Pair
  remove(): void
}

function openssl(dir: string, args: string[]): void {
  execFileSync('openssl', args, { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] })
}

function signed(dir: string, name: string, san: string): Pair {
  writeFileSync(join(dir, `${name}.ext`), `subjectAltName=${san}\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n`)
  openssl(dir, ['req', '-new', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', `${name}.key`, '-out', `${name}.csr`, '-subj', `/CN=${name}`])
  openssl(dir, ['x509', '-req', '-in', `${name}.csr`, '-CA', 'ca.crt', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '2', '-sha256', '-extfile', `${name}.ext`, '-out', `${name}.crt`])
  return { key: readFileSync(join(dir, `${name}.key`), 'utf8'), cert: readFileSync(join(dir, `${name}.crt`), 'utf8') }
}

export function makeCerts(): Certs {
  const dir = mkdtempSync(join(tmpdir(), 'kehikko-email-certs-'))
  try {
    openssl(dir, ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', 'ca.key', '-out', 'ca.crt', '-days', '2', '-subj', '/CN=Email stand-in authority', '-addext', 'basicConstraints=critical,CA:TRUE', '-addext', 'keyUsage=critical,keyCertSign,cRLSign'])
    const good = signed(dir, 'good', 'IP:127.0.0.1,DNS:localhost')
    const wrongName = signed(dir, 'wrong', 'DNS:mail.invalid')
    openssl(dir, ['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes', '-keyout', 'rogue.key', '-out', 'rogue.crt', '-days', '2', '-subj', '/CN=rogue', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost'])
    const rogue = { key: readFileSync(join(dir, 'rogue.key'), 'utf8'), cert: readFileSync(join(dir, 'rogue.crt'), 'utf8') }
    const ca = readFileSync(join(dir, 'ca.crt'), 'utf8')
    rmSync(dir, { recursive: true, force: true })
    return { ca, good, wrongName, rogue, remove: () => rmSync(dir, { recursive: true, force: true }) }
  } catch (error) {
    rmSync(dir, { recursive: true, force: true })
    throw error
  }
}
