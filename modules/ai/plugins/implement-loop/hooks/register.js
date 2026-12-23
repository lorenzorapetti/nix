// The loop behind /implement-loop:implement. Claude calls phase_done when the
// implementation (round 0) or a review round is finished; once that turn ends,
// this compacts the conversation and submits the next review round.
//
// The round, number of rounds, base and spec travel through the tool call and the
// prompt, so nothing here has to outlive a turn and a resumed session can carry on.
const DEFAULT_ROUNDS = 2
const MAX_ROUNDS = 3

// The phase_done call of the running turn, acted on when the turn ends.
let done

function reviewPrompt({ round, rounds, base, spec }) {
  return `Review round ${round} of ${rounds} for the work started with /implement-loop:implement.

Review base: ${base}
Spec: ${spec}

1. Call the Skill tool with "mattpocock-skills:code-review". Use the review base above as the fixed point, so the review covers all the work since then and not only the latest fixes, and the spec above as the spec.
2. Fix the findings without asking. Skip a finding only if it is wrong or contradicts the spec, and say why.
3. Run typechecking and the full test suite.
4. Commit the fixes to the current branch, if there are any.
5. Once nothing is still running in the background, call the mcp__implement-loop__phase_done tool with round ${round}, rounds ${rounds} and the same base and spec, even if there was nothing to fix. Then end your turn.

If you need an answer from the user, ask and end your turn without calling the tool.`
}

async function startReview($, review) {
  try {
    const { skip } = await $.session.compact({
      instructions: `Keep the spec (${review.spec}), the review base commit (${review.base}), the decisions made with the user, how to run the checks, and any review findings skipped on purpose with the reason. A code review of the work comes next.`,
    })
    if (skip) $.ui.log(`Compaction skipped: ${skip}`)
  } catch (error) {
    // A review without compaction beats a loop that stops halfway.
    $.ui.log(`Compaction failed, reviewing anyway: ${error}`)
  }
  try {
    await $.prompt.submit({ text: reviewPrompt(review) })
  } catch (error) {
    $.ui.log(`Could not start review round ${review.round}: ${error}`)
  }
}

export function register(on) {
  on('session.start', async ($, e, next) => {
    await $.tool.register({
      name: 'phase_done',
      description:
        'Signal that a phase of /implement-loop:implement is finished and committed. Only call it when that skill or an implement-loop review message tells you to, as the last thing in the turn.',
      inputSchema: {
        type: 'object',
        properties: {
          round: {
            type: 'integer',
            minimum: 0,
            maximum: MAX_ROUNDS,
            description: '0 after the implementation, otherwise the number of the review round just finished',
          },
          rounds: {
            type: 'integer',
            minimum: 1,
            maximum: MAX_ROUNDS,
            description: `How many review rounds to run in total, ${DEFAULT_ROUNDS} if left out. Only set it to the number the user asked for, to ${MAX_ROUNDS} for a large change as the skill describes, or to the one in the review message`,
          },
          base: { type: 'string', description: 'Full hash of the commit the work started from' },
          spec: {
            type: 'string',
            description: 'Where the spec is (ticket reference, URL or file path), or its full text if it was only given in the conversation',
          },
        },
        required: ['round', 'base', 'spec'],
      },
      isDeferred: false,
    })
    return next(e)
  })

  on('tool.call', { tool: 'mcp__implement-loop__phase_done' }, async ($, e) => {
    if (e.agentId !== undefined) {
      return { result: 'Ignored: only the main conversation can finish a phase.' }
    }
    const rounds = e.rounds ?? DEFAULT_ROUNDS
    if (e.round >= rounds) {
      done = undefined
      return { result: 'All review rounds are finished. Summarise the work and any skipped findings for the user.' }
    }
    done = { round: e.round, rounds, base: e.base, spec: e.spec }
    return { result: `Review round ${e.round + 1} of ${rounds} starts after this turn. End your turn now.` }
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined || done === undefined) return result
    const { round, rounds, base, spec } = done
    done = undefined
    if (e.reason !== 'answer') {
      $.ui.log(`Review loop stopped (turn ended with: ${e.reason}). Ask Claude to call phase_done again to continue.`)
      return result
    }
    // Not awaited: the submitted prompt can only run once this turn is over.
    void startReview($, { round: round + 1, rounds, base, spec })
    return result
  })
}
