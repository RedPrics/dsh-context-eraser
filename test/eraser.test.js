import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SOURCE_KIND,
  collectHiddenLedger,
  foldSurface,
  listActiveCandidates,
  planErase,
} from '../src/logic.js'
import { apply, executeSessionErase, getSessionEraseState } from '../src/index.js'

function sampleEvents() {
  return [
    {
      seq: 0,
      time: 1000,
      type: 'system/message',
      surfaceOp: 'append',
      data: {
        turn: 1,
        step: 1,
        message: {
          id: 'sys-1',
          role: 'system',
          source: { kind: 'system-prompt' },
          content: [{ type: 'text', text: 'system prompt' }],
        },
      },
    },
    { seq: 1, time: 1001, type: 'turn/start', data: { turn: 1 } },
    {
      seq: 2,
      time: 1002,
      type: 'user/message',
      surfaceOp: 'append',
      data: {
        id: 'u-1',
        role: 'user',
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'first prompt\nline two' }],
      },
    },
    {
      seq: 3,
      time: 1003,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 1,
        step: 1,
        message: {
          id: 'a-1',
          role: 'assistant',
          source: { kind: 'model', provider: 'deepseek', model: 'chat' },
          content: [{ type: 'text', text: 'first answer' }],
        },
      },
    },
    { seq: 4, time: 1004, type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    { seq: 5, time: 1005, type: 'turn/start', data: { turn: 2 } },
    {
      seq: 6,
      time: 1006,
      type: 'user/message',
      surfaceOp: 'append',
      data: {
        id: 'u-2',
        role: 'user',
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'mistyped prompt in turn 2' }],
      },
    },
    {
      seq: 7,
      time: 1007,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 2,
        step: 1,
        message: {
          id: 'a-2',
          role: 'assistant',
          source: { kind: 'model', provider: 'deepseek', model: 'chat' },
          content: [{ type: 'tool-call', id: 'tc-1', name: 'read', arguments: '{}' }],
        },
      },
    },
    {
      seq: 8,
      time: 1008,
      type: 'tool/result',
      surfaceOp: 'append',
      data: {
        turn: 2,
        step: 1,
        callId: 'tc-1',
        message: {
          id: 'tr-1',
          role: 'tool',
          toolCallId: 'tc-1',
          source: { kind: 'tool', callId: 'tc-1' },
          content: [{ type: 'text', text: 'file contents' }],
        },
      },
    },
    {
      seq: 9,
      time: 1009,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 2,
        step: 2,
        message: {
          id: 'a-3',
          role: 'assistant',
          source: { kind: 'model', provider: 'deepseek', model: 'chat' },
          content: [{ type: 'text', text: 'derailed reply' }],
        },
      },
    },
    { seq: 10, time: 1010, type: 'turn/end', data: { turn: 2, reason: { kind: 'completed' } } },
    { seq: 11, time: 1011, type: 'turn/start', data: { turn: 3 } },
    {
      seq: 12,
      time: 1012,
      type: 'user/message',
      surfaceOp: 'append',
      data: {
        id: 'u-3',
        role: 'user',
        source: { kind: 'user' },
        content: [{ type: 'text', text: 'clean turn 3 prompt' }],
      },
    },
    {
      seq: 13,
      time: 1013,
      type: 'assistant/message',
      surfaceOp: 'append',
      data: {
        turn: 3,
        step: 1,
        message: {
          id: 'a-4',
          role: 'assistant',
          source: { kind: 'model', provider: 'deepseek', model: 'chat' },
          content: [{ type: 'text', text: 'clean turn 3 answer' }],
        },
      },
    },
    { seq: 14, time: 1014, type: 'turn/end', data: { turn: 3, reason: { kind: 'completed' } } },
  ]
}

test('plans turn, reply, message, and from-here ranges while protecting system head', () => {
  const events = sampleEvents()
  const { nodes } = foldSurface(events)
  assert.deepEqual(nodes, [0, 2, 3, 6, 7, 8, 9, 12, 13])

  const turnPlan = planErase(events, nodes, { mode: 'turn', turn: 2 })
  assert.deepEqual(turnPlan.shadowedSeqs, [6, 7, 8, 9])

  const replyPlan = planErase(events, nodes, { mode: 'reply', turn: 2 })
  assert.deepEqual(replyPlan.shadowedSeqs, [7, 8, 9])

  const msgPlan = planErase(events, nodes, { mode: 'message', seq: 6 })
  assert.deepEqual(msgPlan.shadowedSeqs, [6])

  const tailPlan = planErase(events, nodes, { mode: 'from-here', turn: 2 })
  assert.deepEqual(tailPlan.shadowedSeqs, [6, 7, 8, 9, 12, 13])

  assert.throws(
    () => planErase(events, nodes, { mode: 'message', seq: 0 }),
    /system prompt/i,
  )
})

test('executes erase using a between-turn user replacement and updates ledger', async () => {
  const log = sampleEvents()
  const surfaceNodes = [...foldSurface(log).nodes]

  const session = {
    id: 'session-11111111-2222-3333-4444-555555555555',
    surface: {
      get nodes() {
        return surfaceNodes
      },
    },
    snapshotEvents() {
      return [...log]
    },
    append(type, data, opts) {
      assert.equal(type, 'user/message')
      assert.equal(data.role, 'user')
      assert.deepEqual(data.content, [{ type: 'text', text: '\u200b' }])
      assert.equal(data.source.kind, SOURCE_KIND)
      const seq = log.length
      const ev = { seq, time: Date.now(), type, data, ...opts }
      log.push(ev)
      const sIdx = surfaceNodes.indexOf(opts.surfaceOp.startSeq)
      const eIdx = surfaceNodes.indexOf(opts.surfaceOp.endSeq)
      surfaceNodes.splice(sIdx, eIdx - sIdx + 1, seq)
      return ev
    },
  }

  const ctx = {
    get(key) {
      if (key === 'sessions') {
        return {
          get: () => session,
          flush: async () => true,
        }
      }
      return undefined
    },
  }

  const unsafeCtx = { get: key => key === 'sessions' ? {
    get: () => session,
    flush: async () => { throw new Error('developer/message step must be positive') },
  } : undefined }
  const originalLength = log.length
  await assert.rejects(executeSessionErase(unsafeCtx, {
    sessionId: session.id, mode: 'turn', turn: 2,
  }), { code: 'unsaved-history' })
  assert.equal(log.length, originalLength, 'A failed preflight must not append a replacement')

  const before = await getSessionEraseState(ctx, session.id)
  assert.equal(before.turns.length, 3)
  assert.equal(before.turns[0].promptText, 'first prompt\nline two')

  const result = await executeSessionErase(ctx, {
    sessionId: session.id,
    mode: 'turn',
    turn: 2,
  })

  assert.deepEqual(result.shadowedSeqs, [6, 7, 8, 9])
  assert.deepEqual(result.state.hiddenSeqs, [6, 7, 8, 9])
  assert.deepEqual(
    result.state.turns.map((t) => t.turn),
    [1, 3],
  )

  // Chained from-here erase across an existing carrier preserves nested hidden seqs
  const chained = await executeSessionErase(ctx, {
    sessionId: session.id,
    mode: 'from-here',
    turn: 1,
  })
  const ledger = collectHiddenLedger(log, foldSurface(log))
  assert.deepEqual(ledger.hiddenSeqs, [2, 3, 6, 7, 8, 9, 12, 13])
  assert.equal(chained.state.turns.length, 0)
})

test('registers /api/dsh-context-eraser/* fetch routes and context_erase tool', () => {
  const routes = []
  let registeredTool = null

  const ctx = {
    get: () => undefined,
    effect: (fn) => fn(),
    inject: (deps, cb) => {
      if (deps.includes('connection')) {
        cb({
          effect: (fn) => fn(),
          connection: {
            fetch: {
              register: (route) => {
                routes.push(route.path)
                return async () => {}
              },
            },
          },
        })
      }
    },
    tools: {
      register: (tool) => {
        registeredTool = tool
        return () => {}
      },
    },
  }

  apply(ctx)
  assert.deepEqual(routes, ['/api/dsh-context-eraser/state', '/api/dsh-context-eraser/erase'])
  assert.equal(registeredTool?.name, 'context_erase')
})
