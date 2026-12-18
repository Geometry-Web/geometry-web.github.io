import { extraTriggers } from './effects.mjs?v=6'
export const targets = Object.freeze(['2.209', '2.2091'])
const supported = version => version === '*' || targets.includes(version)
const idPattern = /^[a-z0-9_.-]+$/i
export function item(input) {
  const value = JSON.parse(JSON.stringify(input))
  if (
    typeof value.id !== 'string' ||
    value.id.split(':').length !== 2 ||
    !value.id.split(':').every((x) => idPattern.test(x)) ||
    typeof value.name !== 'string' ||
    !value.name.trim()
  )
    throw Error('Expected namespace:item and a name')
  if ((value.apiVersion ?? 1) !== 1) throw Error('Unsupported item API')
  if (value.category != null && typeof value.category !== 'string') throw Error('Category must be text')
  if (value.color && !/^#[a-f0-9]{6}$/i.test(value.color)) throw Error('Use #rrggbb colors')
  for (const path of [value.texture, value.icon, value.sprite].filter(Boolean)) {
    if (typeof path !== 'string' || !/^assets\/[\w/-]+\.(png|webp|jpg)$/i.test(path))
      throw Error('Only local assets/*.png, jpg or webp are supported')
  }
  if (value.properties && (typeof value.properties !== 'object' || Array.isArray(value.properties)))
    throw Error('Invalid item properties')
  if (value.triggerId != null && !extraTriggers.has(+value.triggerId) && ![29,30,901,1006,1007,1049,1268,1346,1347,1520,1585,1595,1611,1612,1613,1616,1811,1812,1814,1815,1816,1817,1913,1935].includes(value.triggerId))
    throw Error('Unsupported trigger adapter')
  if (
    value.fields &&
    (typeof value.fields !== 'object' ||
      Array.isArray(value.fields) ||
      Object.entries(value.fields).some(
        ([k, v]) => !/^\d+$/.test(k) || +k <= 3 || !['string', 'number'].includes(typeof v) || /[,;]/.test(v),
      ))
  )
    throw Error('Expected numeric property keys and single GD values')
  return { category: 'Custom', color: '#b9fa45', apiVersion: 1, ...value }
}
export function plugin(p, active = []) {
  if (
    !p ||
    !idPattern.test(p.id || '') ||
    !['id', 'name', 'author', 'version', 'description'].every((k) => typeof p[k] === 'string' && p[k]) ||
    p.apiVersion !== 1
  )
    throw Error('Expected a v1 extension manifest')
  if (
    !Array.isArray(p.permissions) ||
    !Array.isArray(p.dependencies) ||
    !p.dependencies.every((id) => active.includes(id))
  )
    throw Error('Check permissions and install dependencies first')
  if (p.gd && !supported(p.gd)) throw Error('Incompatible GD target')
  const features = ['items', 'theme', 'labels', 'geode', 'menu']
  if (p.permissions.some((x) => !features.includes(x))) throw Error('Unsupported permission')
  for (const k of features)
    if (p[k] != null && !p.permissions.includes(k)) throw Error('Missing permission for ' + k)
  if (
    p.geode &&
    (!idPattern.test(p.geode.id || '') || typeof p.geode.id !== 'string' || typeof p.geode.note !== 'string')
  )
    throw Error('Invalid Geode adapter')
  if (p.theme && !/^#[a-f0-9]{6}$/i.test(p.theme)) throw Error('Invalid theme color')
  if (p.menu != null && (typeof p.menu !== 'object' || Array.isArray(p.menu) ||
      Object.entries(p.menu).some(([key, val]) =>
        key === 'particles' ? typeof val !== 'boolean' :
        !['background', 'ground'].includes(key) || typeof val !== 'string' || !/^#[a-f0-9]{6}$/i.test(val))))
    throw Error('Use hex colors for menu background and ground, and a boolean for particles.')
  if (p.labels && !Object.values(p.labels).every((v) => typeof v === 'string'))
    throw Error('Labels must be text')
  const result = { ...p, enabled: true }
  if (p.items) result.items = p.items.map(item)
  return result
}
export function mod(m) {
  if (
    !m ||
    !['name', 'id', 'version'].every((k) => typeof m[k] === 'string' && m[k]) ||
    !idPattern.test(m.id)
  )
    throw Error('Expected a mod.json manifest')
  if (m.dependencies && typeof m.dependencies !== 'object') throw Error('Invalid dependencies')
  return m
}
// Geode orders a bare tag before its numbered variants and a final release
// after all tags. "pr" is the short form of "prerelease".
const tagRank = { alpha: 0, beta: 1, pr: 2, prerelease: 2 }
function versionParts(version) {
  if (typeof version !== 'string') return null
  const match = /^v?(\d+)\.(\d+)\.(\d+)(?:-(alpha|beta|pr|prerelease)(?:\.(\d+))?)?$/.exec(version)
  if (!match) return null
  const [, major, minor, patch, tag, number] = match
  const parts = [+major, +minor, +patch, tagRank[tag] ?? 3, number === undefined ? -1 : +number]
  return parts.every(Number.isSafeInteger) ? parts : null
}
function matches(version, requirement) {
  if (!requirement || requirement === '*') return true
  if (typeof requirement !== 'string') return null
  const prefix = /^(>=|<=|>|<|=)/.exec(requirement)?.[0] || ''
  const actual = versionParts(version)
  const target = versionParts(requirement.slice(prefix.length))
  if (!actual || !target) return null
  // Dependency constraints are restricted to one major version. Without
  // an explicit operator, the manifest specifies the minimum version.
  if (actual[0] !== target[0]) return false
  const diff = actual.map((part, i) => part - target[i]).find(Boolean) || 0
  return { '>=': diff >= 0, '<=': diff <= 0, '>': diff > 0, '<': diff < 0, '=': diff === 0 }[prefix || '>=']
}
export function checks(m, mods, os = 'win') {
  const version = typeof m.gd === 'string' ? m.gd : m.gd?.[os]
  const issues = []
  if (!version) issues.push(m.gd ? 'Platform not listed' : 'Unknown GD target')
  else if (!supported(version))
    issues.push('Declared for GD ' + version + ', expected ' + targets.join(' or '))
  const deps = Array.isArray(m.dependencies)
    ? m.dependencies
    : Object.entries(m.dependencies || {}).map(([id, v]) =>
        typeof v === 'string' ? { id, version: v } : { ...v, id },
      )
  for (const d of deps) {
    if (!d?.id) {
      issues.push('Unknown dependency format')
      continue
    }
    if (d.required === false || ['suggested', 'recommended'].includes(d.importance) ||
        (d.platforms && !d.platforms.includes?.(os)))
      continue
    const found = mods.find((x) => x.id === d.id)
    if (!found) issues.push('Missing ' + d.id)
    else {
      const match = matches(found.version, d.version)
      if (match !== true)
        issues.push((match === null ? 'Verify constraint ' : 'Version mismatch ') + d.id + ' ' + d.version)
    }
  }
  return issues
}
