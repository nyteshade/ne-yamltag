import { describe, it, expect } from 'vitest'
import yaml from '../src/index.mjs'

describe('yaml tag — basic parsing', () => {
  it('parses a simple mapping into an object', () => {
    const result = yaml`
      name: widget
      count: 3
      enabled: true
    `
    expect(result).toEqual({ name: 'widget', count: 3, enabled: true })
  })

  it('parses sequences into arrays', () => {
    const result = yaml`
      - one
      - two
      - three
    `
    expect(result).toEqual(['one', 'two', 'three'])
  })

  it('parses nested structures', () => {
    const result = yaml`
      server:
        host: localhost
        ports:
          - 80
          - 443
    `
    expect(result).toEqual({
      server: { host: 'localhost', ports: [80, 443] },
    })
  })

  it('returns scalars and null', () => {
    expect(yaml`42`).toBe(42)
    expect(yaml`hello`).toBe('hello')
    expect(yaml`null`).toBe(null)
  })
})

describe('yaml tag — value injection', () => {
  it('injects primitive interpolations as whole-scalar values', () => {
    const name = 'app'
    const count = 7
    const result = yaml`
      name: ${name}
      count: ${count}
    `
    expect(result).toEqual({ name: 'app', count: 7 })
    expect(typeof result.count).toBe('number')
  })

  it('preserves object identity for whole-value interpolation', () => {
    const limits = { cpu: '500m', memory: '256Mi' }
    const result = yaml`
      name: pod
      limits: ${limits}
    `
    expect(result.limits).toBe(limits)
  })

  it('preserves array identity for whole-value interpolation', () => {
    const tags = ['a', 'b', 'c']
    const result = yaml`tags: ${tags}`
    expect(result.tags).toBe(tags)
  })

  it('preserves Date identity (does not round-trip through YAML)', () => {
    const when = new Date('2026-06-01T12:00:00Z')
    const result = yaml`when: ${when}`
    expect(result.when).toBe(when)
    expect(result.when instanceof Date).toBe(true)
  })

  it('injects interpolations as array items', () => {
    const mid = { id: 2 }
    const result = yaml`
      - ${1}
      - ${mid}
      - 3
    `
    expect(result[0]).toBe(1)
    expect(result[1]).toBe(mid)
    expect(result[2]).toBe(3)
  })

  it('string-coerces embedded interpolations', () => {
    const name = 'world'
    const result = yaml`greeting: hello ${name}!`
    expect(result).toEqual({ greeting: 'hello world!' })
  })

  it('string-coerces embedded non-string interpolations', () => {
    const n = 42
    const result = yaml`label: item-${n}-end`
    expect(result).toEqual({ label: 'item-42-end' })
  })

  it('handles multiple interpolations on one document', () => {
    const a = { x: 1 }
    const b = 'literal'
    const result = yaml`
      first: ${a}
      second: ${b}
      third: prefix-${b}
    `
    expect(result.first).toBe(a)
    expect(result.second).toBe('literal')
    expect(result.third).toBe('prefix-literal')
  })
})

describe('yaml tag — error handling', () => {
  it('throws on invalid YAML by default', () => {
    expect(() => yaml`: : : broken`).toThrow()
  })

  it('returns null on invalid YAML when configured with throws:false', () => {
    const safeYaml = yaml({ throws: false })
    expect(safeYaml`: : : broken`).toBe(null)
  })

  it('still parses valid YAML when configured with throws:false', () => {
    const safeYaml = yaml({ throws: false })
    expect(safeYaml`name: ok`).toEqual({ name: 'ok' })
  })

  it('inline-configured tag works', () => {
    const result = yaml({ throws: false })`value: 1`
    expect(result).toEqual({ value: 1 })
  })

  it('throws:true (explicit) still throws', () => {
    const strictYaml = yaml({ throws: true })
    expect(() => strictYaml`: : : broken`).toThrow()
  })
})

describe('yaml tag — dual-mode dispatch', () => {
  it('treats a template strings array as tag usage', () => {
    expect(yaml`x: 1`).toEqual({ x: 1 })
  })

  it('treats an options object as configurator usage', () => {
    const configured = yaml({ throws: false })
    expect(typeof configured).toBe('function')
  })

  it('configurator with empty options behaves like default', () => {
    const configured = yaml({})
    expect(configured`x: 1`).toEqual({ x: 1 })
    expect(() => configured`: : : broken`).toThrow()
  })
})
