import { expect, test } from 'claude-code/testing'

const TOOL = 'mcp__implement-loop__phase_done'

// Stubs what Claude Code does, recording compactions and prompts in order.
function stub(on, { compactFails = false } = {}) {
  const calls = []
  on('ui.log', () => ({ value: undefined }))
  on('turn.complete', () => ({ text: '' }))
  on('session.compact', () => {
    calls.push('compact')
    return compactFails ? { skip: 'nothing to compact' } : { messages: [{ role: 'user', text: 'summary', toolUses: [] }] }
  })
  on('prompt.submit', ($, e) => {
    calls.push(e.text)
    return { text: e.text }
  })
  return calls
}

const endTurn = ($, extra = {}) =>
  $.turn.complete({ turnId: 't', reason: 'answer', answer: '', durationMs: 0, isAborted: false, ...extra })
const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

test('runs two reviews by default, compacting before each', async ($, on) => {
  const calls = stub(on)
  for (const round of [0, 1, 2]) {
    await $.tool.call({ tool: TOOL, round, base: 'abc123', spec: 'KEY-1' })
    await endTurn($)
    await settle()
  }
  expect(calls).toHaveLength(4)
  for (const round of [1, 2]) {
    expect(calls[round * 2 - 2]).toBe('compact')
    expect(calls[round * 2 - 1]).toContain(`Review round ${round} of 2`)
  }
})

test('runs three reviews when asked, and passes the number on', async ($, on) => {
  const calls = stub(on)
  for (const round of [0, 1, 2, 3]) {
    await $.tool.call({ tool: TOOL, round, rounds: 3, base: 'abc123', spec: 'KEY-1' })
    await endTurn($)
    await settle()
  }
  expect(calls).toHaveLength(6)
  for (const round of [1, 2, 3]) {
    expect(calls[round * 2 - 2]).toBe('compact')
    expect(calls[round * 2 - 1]).toContain(`Review round ${round} of 3`)
    expect(calls[round * 2 - 1]).toContain(`round ${round}, rounds 3`)
    expect(calls[round * 2 - 1]).toContain('Review base: abc123')
    expect(calls[round * 2 - 1]).toContain('Spec: KEY-1')
  }
})

test('does nothing when a turn ends without the tool', async ($, on) => {
  const calls = stub(on)
  await endTurn($)
  await settle()
  expect(calls).toHaveLength(0)
})

test('an interrupted turn stops the loop', async ($, on) => {
  const calls = stub(on)
  await $.tool.call({ tool: TOOL, round: 0, base: 'abc123', spec: 'KEY-1' })
  await endTurn($, { reason: 'aborted', isAborted: true })
  await endTurn($)
  await settle()
  expect(calls).toHaveLength(0)
})

test("a subagent's turn end does not start the review", async ($, on) => {
  const calls = stub(on)
  await $.tool.call({ tool: TOOL, round: 0, base: 'abc123', spec: 'KEY-1' })
  await endTurn($, { agentId: 'a1' })
  await settle()
  expect(calls).toHaveLength(0)
  await endTurn($)
  await settle()
  expect(calls).toHaveLength(2)
})

test('reviews even when compaction is skipped', async ($, on) => {
  const calls = stub(on, { compactFails: true })
  await $.tool.call({ tool: TOOL, round: 0, base: 'abc123', spec: 'KEY-1' })
  await endTurn($)
  await settle()
  expect(calls).toHaveLength(2)
})
