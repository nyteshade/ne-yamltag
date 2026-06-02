import jsYaml from 'js-yaml'

/**
 * Prefix and suffix wrapping the unique placeholder tokens that stand in for
 * interpolated values while the YAML text is parsed. A token has the form
 * `${PLACEHOLDER_PREFIX}<index>${PLACEHOLDER_SUFFIX}`. Chosen to be vanishingly
 * unlikely to collide with real content and to parse as a plain YAML scalar.
 */
const PLACEHOLDER_PREFIX = '__NEJS_YAMLTAG_PLACEHOLDER_'
const PLACEHOLDER_SUFFIX = '__'

/** Default options applied when the tag is used without configuration. */
const DEFAULT_OPTIONS = Object.freeze({
  throws: true,
})

/**
 * Determines whether `value` is a template strings array — i.e. the first
 * argument JavaScript passes to a tagged template literal. These are arrays
 * carrying a frozen `.raw` companion array of the same length.
 *
 * @param {unknown} value the value to test
 * @returns {boolean} true if `value` looks like a TemplateStringsArray
 */
function isTemplateStringsArray(value) {
  return (
    Array.isArray(value) &&
    Array.isArray(/** @type {any} */ (value).raw) &&
    value.length === /** @type {any} */ (value).raw.length
  )
}

/**
 * Builds the placeholder token for the interpolation at `index`.
 *
 * @param {number} index the zero-based interpolation index
 * @returns {string} a unique token safe to embed as a YAML scalar
 */
function placeholderFor(index) {
  return `${PLACEHOLDER_PREFIX}${index}${PLACEHOLDER_SUFFIX}`
}

/**
 * Assembles the YAML source text from the template's literal strings,
 * splicing a unique placeholder token in for each interpolated value.
 *
 * @param {TemplateStringsArray} strings the literal portions of the template
 * @param {unknown[]} values the interpolated values, in order
 * @returns {string} the YAML source with placeholders standing in for values
 */
function buildPlaceholderText(strings, values) {
  let out = strings[0]
  for (let i = 0; i < values.length; i++) {
    out += placeholderFor(i) + strings[i + 1]
  }
  return out
}

/**
 * Recursively walks a parsed YAML result and swaps placeholder tokens back
 * for their real interpolated values.
 *
 * A scalar that is *exactly* a placeholder token is replaced with the real JS
 * value, preserving its identity (objects, arrays, Dates, etc. survive). A
 * placeholder appearing as a *substring* of a longer string is replaced with
 * `String(value)`, matching template-literal intuition for embedded values.
 *
 * @param {unknown} node the current node in the parsed structure
 * @param {unknown[]} values the interpolated values, indexed by placeholder
 * @returns {unknown} the node with placeholders restored
 */
function restoreValues(node, values) {
  if (typeof node === 'string') {
    return restoreString(node, values)
  }

  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      node[i] = restoreValues(node[i], values)
    }
    return node
  }

  if (node !== null && typeof node === 'object') {
    for (const key of Object.keys(node)) {
      node[key] = restoreValues(node[key], values)
    }
    return node
  }

  return node
}

/**
 * Restores placeholders within a single string. Returns the real value when
 * the whole string is a placeholder; otherwise string-coerces any embedded
 * placeholders in place.
 *
 * @param {string} str the parsed string scalar
 * @param {unknown[]} values the interpolated values, indexed by placeholder
 * @returns {unknown} the real value, or the string with embedded values spliced
 */
function restoreString(str, values) {
  // Fast path: the entire scalar is a single placeholder — preserve identity.
  const wholeMatch = str.match(
    new RegExp(`^${escapeRegExp(PLACEHOLDER_PREFIX)}(\\d+)${escapeRegExp(PLACEHOLDER_SUFFIX)}$`)
  )
  if (wholeMatch) {
    return values[Number(wholeMatch[1])]
  }

  // Embedded placeholders: splice in String(value).
  return str.replace(
    new RegExp(`${escapeRegExp(PLACEHOLDER_PREFIX)}(\\d+)${escapeRegExp(PLACEHOLDER_SUFFIX)}`, 'g'),
    (_, idx) => String(values[Number(idx)])
  )
}

/**
 * Escapes a string for safe interpolation into a RegExp source.
 *
 * @param {string} str the literal string to escape
 * @returns {string} the escaped string
 */
function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Parses YAML built from a tagged template, restoring interpolated values.
 *
 * @param {TemplateStringsArray} strings the literal portions of the template
 * @param {unknown[]} values the interpolated values, in order
 * @param {{ throws: boolean }} options behavior options
 * @returns {unknown} the parsed object, or `null` when parsing fails and
 *   `options.throws` is false
 */
function parseTag(strings, values, options) {
  const text = buildPlaceholderText(strings, values)

  let parsed
  try {
    parsed = jsYaml.load(text)
  }
  catch (error) {
    if (options.throws) {
      throw error
    }
    return null
  }

  return restoreValues(parsed, values)
}

/**
 * A YAML tagged-template processor with safe value injection.
 *
 * Use it directly as a tag to parse YAML into a JavaScript value, with any
 * interpolated `${value}` injected by identity rather than stitched into the
 * source text:
 *
 * ```js
 * import yaml from '@nejs/yamltag'
 *
 * const config = yaml`
 *   name: ${appName}
 *   retries: ${3}
 *   limits: ${ { cpu: '500m', memory: '256Mi' } }
 * `
 * ```
 *
 * Or call it with options first to get a configured tag. With
 * `{ throws: false }`, a parse error yields `null` instead of throwing:
 *
 * ```js
 * const safeYaml = yaml({ throws: false })
 * safeYaml`: not : valid`   // -> null
 * ```
 *
 * @param {TemplateStringsArray | { throws?: boolean }} stringsOrOptions either
 *   the template strings (tag usage) or an options object (configurator usage)
 * @param {...unknown} values interpolated values when used as a tag
 * @returns {unknown | ((strings: TemplateStringsArray, ...values: unknown[]) => unknown)}
 *   the parsed value when used as a tag, or a configured tag function when
 *   called with options
 */
export function yaml(stringsOrOptions, ...values) {
  if (isTemplateStringsArray(stringsOrOptions)) {
    return parseTag(stringsOrOptions, values, DEFAULT_OPTIONS)
  }

  // Configurator usage: merge options and return a bound tag.
  const options = { ...DEFAULT_OPTIONS, ...(stringsOrOptions || {}) }
  return function configuredYaml(strings, ...tagValues) {
    return parseTag(strings, tagValues, options)
  }
}

/**
 * Alias for {@link yaml}. Exported so callers can pick the spelling they
 * prefer at import time — `import { yaml }` or `import { yml }` — without
 * resorting to a dynamic import or a local rename. Both names reference the
 * exact same function.
 *
 * ```js
 * import { yml } from '@nejs/yamltag'
 *
 * const config = yml`name: ${appName}`
 * ```
 *
 * @see yaml
 */
export const yml = yaml

export default yaml
