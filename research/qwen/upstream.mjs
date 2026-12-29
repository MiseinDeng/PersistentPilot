import { createHash } from 'node:crypto'
import { readFileSync, realpathSync, statSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { isAbsolute, join, relative, sep } from 'node:path'

export const revision = '399fda964338fa8fa3a683a3330bda230a79efca'

const hashes = {
  'LICENSE': '1b53e5436e8d362c67ee40f717db5ddb658559067f2ba341baf12a86c714d383',
  'NOTICE': 'b954ff4d631b3d571bee0061d651cfb093436124f11dbd6009177e9e5e7b5a35',
  'THIRD_PARTY_NOTICES.md': 'd9a04eb90c65a4f0c908093c5975fdaf86de9c9ead5d090db89b286097393718',
  'examples/smart-cockpit/agent/agent-history.mjs': 'ec2143e718fd4c1b6d2168c633d9396e831cf717d5155dc1f4e167b34235ce05',
  'server/src/app/session-conversation-history.mjs': '2a38988c1ae5678d0198992482b02a361b8fb5eef5804ebfdea577b9fa106ad9',
  'server/src/conversation/conversation-sync.mjs': '6f4b46662f7d392257258d66327a1f848c4354bee7616e81460f31933acd1873',
  'server/src/conversation/frontend-agent-context.mjs': '4cd9b295219d68a9e854678972a938eef6cfd531c9eeff720360cdb33e35a406',
  'server/src/conversation/frontend-conversation-projection.mjs': 'ba4051261faaf629a6465e078ef6e82871ecc2f95bbbbe260b74d861b4918547',
  'server/src/conversation/session-digest.mjs': 'ee65cc41d198609a8f9195aaa0c905dc739ebe2fd2dcb07d2db9d1f27bed2dad',
  'server/src/conversation/session-summariser.mjs': '9ff99171abc9f30de62dd42a46c1574213e0d80b5ad5e8383f1d53760e139e77',
  'server/src/conversation/task-result-projector.mjs': '3b656f87a1bbf35ce1c2e54f2fbbaf740a0dc3caa340dca4515fc9dc392bd49e',
  'server/src/core/json-snapshot-store.mjs': 'cf140f0589e487cd952168f4083b0c1451e03f3a2b9f76a5a2738a2500d38569',
  'server/src/core/sensitive-content.mjs': '4b5e3e2a91463ffc2a5433197dfedec754107b6bf518e9120f187a10dbb9eb09',
  'server/src/core/work-conversation-context.mjs': '59b0928b905ed9a24b0070a70cbebf2810f75b6c273d32a16d8789940b6ffea7',
  'server/src/session/session-replay.mjs': '16fab8393fae47a81eec4e263db459de31b6672b6bd52970e8495f319ed84049',
  'shared/conversation-history.mjs': 'cb6c798d37c0ae80cb7091353a9644c24a67a0b6ddd1a1ca3580c83a0eaaa46e',
  'shared/file-transaction-lock.mjs': 'b2f6599497d32c29cc2144411f9344a36cb8cb655f98ad8e3850c27ce8e2db84',
  'shared/session-events.mjs': 'b9e378c09f00f378dc417981ee7199297d6b4f07d822cdddb32cc4c755f94d55',
}

const moduleRoot = 'persistentpilot-qwen:///'
const builtIns = new Set(['node:crypto', 'node:fs', 'node:path'])
const moduleURL = name => new URL(name, moduleRoot).href

export class SourceError extends Error {}

function verifiedModules(directory) {
  let root
  try {
    root = realpathSync(directory)
    if (!statSync(root).isDirectory()) throw new SourceError()
  } catch {
    throw new SourceError('无法读取 --source 指定的目录。')
  }

  const sources = new Map()
  for (const [name, expected] of Object.entries(hashes)) {
    let bytes
    try {
      const file = realpathSync(join(root, name))
      const withinRoot = relative(root, file)
      if (isAbsolute(withinRoot) || withinRoot === '..' || withinRoot.startsWith(`..${sep}`)) {
        throw new SourceError(`文件指向来源目录之外 ${name}`)
      }
      if (!statSync(file).isFile()) throw new SourceError(`需要普通文件 ${name}`)
      bytes = readFileSync(file)
    } catch (error) {
      if (error instanceof SourceError) throw error
      throw new SourceError(`缺少或无法读取上游文件 ${name}`)
    }
    if (createHash('sha256').update(bytes).digest('hex') !== expected) {
      throw new SourceError(`SHA-256 校验失败 ${name}`)
    }
    if (name.endsWith('.mjs')) sources.set(moduleURL(name), bytes)
  }
  return sources
}

export async function withVerifiedUpstream(directory, compare) {
  const sources = verifiedModules(directory)

  // Recent-context formatting needs no deployment settings. The test has no
  // config file or prompt directory, so this module remains entirely in memory.
  sources.set(moduleURL('server/src/core/config.mjs'), 'export const config = Object.freeze({})')

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      const fromUpstream = context.parentURL?.startsWith(moduleRoot)
      if (!fromUpstream && !specifier.startsWith(moduleRoot)) return nextResolve(specifier, context)
      if (fromUpstream && builtIns.has(specifier)) return nextResolve(specifier, context)

      const url = new URL(specifier, context.parentURL).href
      if (!sources.has(url)) throw new SourceError('上游模块引用超出已校验范围。')
      return { url, shortCircuit: true }
    },
    load(url, context, nextLoad) {
      if (!url.startsWith(moduleRoot)) return nextLoad(url, context)
      if (!sources.has(url)) throw new SourceError('上游模块超出已校验范围。')
      return { format: 'module', source: sources.get(url), shortCircuit: true }
    },
  })
  try {
    await compare(name => import(moduleURL(name)))
    return Object.keys(hashes).length
  } finally {
    hooks.deregister()
  }
}
