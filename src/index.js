// Host plugin entry: authenticated `/api/dsh-context-eraser/*` routes + `context_erase` tool.
// Keeps zero runtime dependencies so `dsh plugin add` links cleanly in any profile.

import { randomUUID } from 'node:crypto'
import {
  EraseError,
  PLUGIN_ID,
  SOURCE_KIND,
  collectHiddenLedger,
  foldSurface,
  inspectBusyState,
  listActiveCandidates,
  planErase,
} from './logic.js'

export const name = PLUGIN_ID
export const inject = ['tools']

const SESSION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const STOP_TIMEOUT_MS = 12000
const STOP_POLL_MS = 200

function sessionIdVariants(sessionId) {
  const out = new Set([sessionId])
  if (sessionId.startsWith('session-')) out.add(sessionId.slice('session-'.length))
  else out.add(`session-${sessionId}`)
  return [...out]
}

function sameSessionId(a, b) {
  if (!a || !b) return false
  const norm = (s) => (String(s).startsWith('session-') ? String(s).slice('session-'.length) : String(s))
  return norm(a) === norm(b)
}

function validateSessionId(raw) {
  const trimmed = typeof raw === 'string' ? raw.trim() : ''
  if (!trimmed || !SESSION_ID_RE.test(trimmed)) {
    throw new EraseError('invalid-session-id', `Invalid sessionId: ${JSON.stringify(raw)}`, 400)
  }
  return trimmed
}

function findLiveSession(ctx, sessionId) {
  const sessions = ctx.get('sessions')
  if (!sessions || typeof sessions.get !== 'function') return undefined
  for (const variant of sessionIdVariants(sessionId)) {
    const found = sessions.get(variant)
    if (found) return found
  }
  return undefined
}

async function resolveSessionForWrite(ctx, sessionId) {
  const live = findLiveSession(ctx, sessionId)
  if (live) return live
  const agents = ctx.get('agents')
  if (agents && typeof agents.get === 'function') {
    for (const variant of sessionIdVariants(sessionId)) {
      const agent = agents.get(variant)
      if (agent?.session) return agent.session
    }
  }
  const controller = ctx.get('sessionController')
  if (controller?.agents && typeof controller.agents.resolveAgent === 'function') {
    for (const variant of sessionIdVariants(sessionId)) {
      try {
        const res = await controller.agents.resolveAgent(variant)
        if (res?.agent?.session) return res.agent.session
      } catch {
        // continue
      }
    }
  }
  if (agents && typeof agents.resume === 'function') {
    for (const variant of sessionIdVariants(sessionId)) {
      try {
        const owned = await agents.resume({ resumeSessionId: variant })
        if (owned?.agent?.session) return owned.agent.session
      } catch {
        // continue
      }
    }
  }
  return undefined
}

async function readSessionEvents(ctx, sessionId) {
  const live = findLiveSession(ctx, sessionId)
  if (live && typeof live.snapshotEvents === 'function') {
    try {
      const events = live.snapshotEvents()
      if (Array.isArray(events)) return { events, liveSession: live }
    } catch {
      // fall through
    }
  }
  const query = ctx.get('sessionQuery')
  if (query && typeof query.readSession === 'function') {
    for (const variant of sessionIdVariants(sessionId)) {
      try {
        const snap = await query.readSession(variant)
        if (snap && Array.isArray(snap.events)) {
          return { events: snap.events, liveSession: findLiveSession(ctx, sessionId) }
        }
      } catch {
        // continue
      }
    }
  }
  return { events: null, liveSession: undefined }
}

async function stopRunningTurnIfNeeded(ctx, sessionId, events) {
  const state = inspectBusyState(events)
  if (!state.busy) return
  if (state.compacting) {
    throw new EraseError('compacting', 'Session is currently compacting context; wait for compaction to finish.', 409)
  }
  const controller = ctx.get('sessionController')
  const agents = ctx.get('agents')
  let cancelled = false
  for (const variant of sessionIdVariants(sessionId)) {
    if (controller && typeof controller.cancel === 'function') {
      try {
        await controller.cancel({ sessionId: variant })
        cancelled = true
        break
      } catch {
        // try next
      }
    }
    const agent = agents?.get?.(variant)
    if (agent && typeof agent.cancel === 'function') {
      try {
        agent.cancel({ kind: 'user' }, { keepInbox: true })
        cancelled = true
        break
      } catch {
        // try next
      }
    }
  }
  if (!cancelled) {
    throw new EraseError('turn-running', 'A turn is currently running; stop it first before erasing context.', 409)
  }
  const deadline = Date.now() + STOP_TIMEOUT_MS
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, STOP_POLL_MS))
    const { events: latest } = await readSessionEvents(ctx, sessionId)
    if (latest && !inspectBusyState(latest).busy) return
  }
  throw new EraseError('stop-timeout', 'Timed out waiting for the running turn to settle after stop.', 409)
}

async function flushSessionDurability(ctx, session) {
  const sessions = ctx.get('sessions')
  if (sessions && typeof sessions.flush === 'function') {
    try {
      return await sessions.flush(session) !== false
    } catch {
      return false
    }
  }
  return false
}

/**
 * Shared Host service method: inspect erasable state and hidden ledger for a session.
 */
export async function getSessionEraseState(ctx, rawSessionId) {
  const sessionId = validateSessionId(rawSessionId)
  const { events, liveSession } = await readSessionEvents(ctx, sessionId)
  if (!events || events.length === 0) {
    return {
      sessionId,
      busy: false,
      openTurn: null,
      lastSeq: -1,
      hiddenSeqs: [],
      records: [],
      turns: [],
      messageIdMap: {},
      surfaceSet: [],
    }
  }
  const folded = foldSurface(events)
  const surfaceNodes = Array.isArray(liveSession?.surface?.nodes)
    ? [...liveSession.surface.nodes]
    : folded.nodes
  const busyState = inspectBusyState(events)
  const ledger = collectHiddenLedger(events, folded)
  const active = listActiveCandidates(events, surfaceNodes)
  return {
    sessionId,
    busy: busyState.busy,
    openTurn: busyState.openTurn,
    compacting: busyState.compacting,
    lastSeq: events[events.length - 1]?.seq ?? -1,
    hiddenSeqs: ledger.hiddenSeqs,
    records: ledger.records,
    turns: active.turns,
    messageIdMap: active.messageIdMap,
    surfaceSet: active.surfaceSet,
  }
}

/**
 * Shared Host service method: execute a context erase operation on a session.
 */
export async function executeSessionErase(ctx, params) {
  const sessionId = validateSessionId(params?.sessionId)
  const mode = typeof params?.mode === 'string' ? params.mode : 'turn'
  const stopIfRunning = params?.stopIfRunning !== false

  const session = await resolveSessionForWrite(ctx, sessionId)
  if (!session || typeof session.append !== 'function') {
    throw new EraseError('session-unavailable', `Session "${sessionId}" could not be opened for modification.`, 404)
  }

  let { events } = await readSessionEvents(ctx, sessionId)
  if (!events || events.length === 0) {
    throw new EraseError('empty-session', 'Session has no recorded events yet.', 409)
  }

  const busyCheck = inspectBusyState(events)
  if (busyCheck.busy) {
    if (!stopIfRunning) {
      throw new EraseError('turn-running', 'Target session has an open turn or compaction in progress.', 409)
    }
    await stopRunningTurnIfNeeded(ctx, sessionId, events)
    const reread = await readSessionEvents(ctx, sessionId)
    events = reread.events
    if (!events || inspectBusyState(events).busy) {
      throw new EraseError('turn-running', 'Session is still busy; try again once idle.', 409)
    }
  }

  // Do not add another replacement to a session whose existing events cannot be saved.
  if (!await flushSessionDurability(ctx, session)) {
    throw new EraseError('unsaved-history', 'Existing session events could not be saved. No erase was committed.', 409)
  }
  events = session.snapshotEvents()
  if (inspectBusyState(events).busy) {
    throw new EraseError('turn-running', 'Session became busy; try again once idle.', 409)
  }
  const surfaceNodes = Array.isArray(session.surface?.nodes)
    ? [...session.surface.nodes]
    : foldSurface(events).nodes

  const plan = planErase(events, surfaceNodes, {
    mode,
    seq: typeof params?.seq === 'number' ? params.seq : undefined,
    turn: typeof params?.turn === 'number' ? params.turn : undefined,
    messageId: typeof params?.messageId === 'string' ? params.messageId : undefined,
  })

  // Re-verify live surface stability right before synchronous append
  const liveSurface = Array.isArray(session.surface?.nodes) ? session.surface.nodes : surfaceNodes
  for (const seq of plan.shadowedSeqs) {
    if (!liveSurface.includes(seq)) {
      throw new EraseError('stale-surface', 'Session context changed concurrently; please refresh and retry.', 409)
    }
  }

  const carrierSource = {
    kind: SOURCE_KIND,
    op: 'erase',
    mode: plan.mode,
    ...(plan.turn !== null ? { turn: plan.turn } : {}),
  }

  // V4 only permits developer/message inside its matching open step.
  // A user/message replacement can be committed between turns. Keep its text
  // nonempty for providers that reject empty user messages.
  let appended
  try {
    appended = session.append(
      'user/message',
      {
        id: randomUUID(),
        role: 'user',
        content: [{ type: 'text', text: '\u200b' }],
        source: carrierSource,
      },
      {
        surfaceOp: {
          op: 'replace',
          startSeq: plan.startSeq,
          endSeq: plan.endSeq,
        },
        sourceEventSeqs: plan.shadowedSeqs,
      },
    )
  } catch (err) {
    throw new EraseError(
      'append-rejected',
      `Session surface rejected replacement: ${err instanceof Error ? err.message : String(err)}`,
      409,
    )
  }

  const flushed = await flushSessionDurability(ctx, session)
  const updatedState = await getSessionEraseState(ctx, sessionId)

  return {
    sessionId,
    mode: plan.mode,
    turn: plan.turn,
    carrierSeq: appended.seq,
    startSeq: plan.startSeq,
    endSeq: plan.endSeq,
    shadowedSeqs: plan.shadowedSeqs,
    flushed,
    state: updatedState,
  }
}

function jsonResponse(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  })
}

export function apply(ctx) {
  ctx.inject(['connection'], (scope) => {
    const connection = scope.connection
    if (!connection?.fetch?.register) return

    scope.effect(() => connection.fetch.register({
      path: '/api/dsh-context-eraser/state',
      methods: ['GET'],
      requestBody: 'buffered',
      fetch: async (request) => {
        try {
          const url = new URL(request.url, 'http://localhost')
          const sessionId = url.searchParams.get('sessionId') ?? ''
          const state = await getSessionEraseState(ctx, sessionId)
          return jsonResponse(200, { ok: true, value: state })
        } catch (err) {
          const status = err instanceof EraseError ? err.status : 500
          const code = err instanceof EraseError ? err.code : 'internal'
          return jsonResponse(status, {
            ok: false,
            error: { code, message: err instanceof Error ? err.message : String(err) },
          })
        }
      },
    }), 'dsh-context-eraser: GET /api/dsh-context-eraser/state')

    scope.effect(() => connection.fetch.register({
      path: '/api/dsh-context-eraser/erase',
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: async (request) => {
        let body = {}
        try {
          body = await request.json()
        } catch {
          return jsonResponse(400, {
            ok: false,
            error: { code: 'invalid-json', message: 'Malformed JSON body.' },
          })
        }
        try {
          const result = await executeSessionErase(ctx, body)
          return jsonResponse(200, { ok: true, value: result })
        } catch (err) {
          const status = err instanceof EraseError ? err.status : 500
          const code = err instanceof EraseError ? err.code : 'internal'
          return jsonResponse(status, {
            ok: false,
            error: { code, message: err instanceof Error ? err.message : String(err) },
          })
        }
      },
    }), 'dsh-context-eraser: POST /api/dsh-context-eraser/erase')
  })

  ctx.effect(() => ctx.tools.register({
    name: 'context_erase',
    description:
      'Inspect active turns/messages in a DSH session or erase a message, assistant reply, complete turn, or tail range from model context without deleting the session log. Mutating the currently executing session is refused because the running turn is still open; inspect any session or mutate an idle session.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: {
          type: 'string',
          enum: ['list', 'erase'],
          description: 'list returns active turns and message seqs; erase removes the selected target from model context.',
        },
        sessionId: {
          type: 'string',
          description: 'Target session id. Defaults to the calling session for list; required to target another idle session for erase.',
        },
        mode: {
          type: 'string',
          enum: ['message', 'reply', 'turn', 'from-here'],
          description: 'For action="erase": message (single user message), reply (assistant reply of turn), turn (entire turn), or from-here (target through end). Defaults to turn.',
        },
        turn: {
          type: 'integer',
          description: 'Target 1-based turn number (used by reply, turn, or from-here).',
        },
        seq: {
          type: 'integer',
          description: 'Exact surface event seq (required for message mode; optional for others).',
        },
      },
    },
    output: {
      schema: { type: 'string' },
      render(_args, value) {
        return [{ type: 'text', text: String(value) }]
      },
    },
    async execute(args, exec) {
      const callerSessionId = exec?.agent?.session?.id ?? process.env.DSH_SESSION_ID ?? ''
      const targetSessionId = (typeof args?.sessionId === 'string' && args.sessionId.trim())
        ? args.sessionId.trim()
        : callerSessionId

      if (!targetSessionId) {
        return 'context_erase failed: sessionId is required when no calling session is bound.'
      }

      if (args?.action === 'list') {
        try {
          const state = await getSessionEraseState(ctx, targetSessionId)
          const lines = [
            `Session: ${state.sessionId} (busy=${state.busy}, hiddenNodes=${state.hiddenSeqs.length})`,
          ]
          if (state.turns.length === 0) {
            lines.push('No active conversation turns on surface.')
          } else {
            for (const t of state.turns) {
              lines.push(
                `  Turn #${t.turn} [promptSeq=${t.promptSeq}, nodes=${t.nodeCount}]`
                + `\n    User: ${t.promptPreview || '(no text)'}`
                + (t.replyPreview ? `\n    Assistant: ${t.replyPreview}` : ''),
              )
            }
          }
          return lines.join('\n')
        } catch (err) {
          return `context_erase list failed: ${err instanceof Error ? err.message : String(err)}`
        }
      }

      // action === 'erase'
      if (callerSessionId && sameSessionId(targetSessionId, callerSessionId)) {
        return [
          `Refused: "${targetSessionId}" is the session currently running this tool call.`,
          'Mutating the active surface mid-step would conflict with the pending tool/result of this turn.',
          'Ask the user to click the Eraser icon in the session header, the trash icon on the message, or run /erase after this turn ends.',
        ].join(' ')
      }

      try {
        const res = await executeSessionErase(ctx, {
          sessionId: targetSessionId,
          mode: args?.mode ?? 'turn',
          turn: args?.turn,
          seq: args?.seq,
          stopIfRunning: false,
        })
        return [
          `Erased context in session ${res.sessionId}:`,
          `  mode: ${res.mode}`,
          `  turn: ${res.turn ?? '(n/a)'}`,
          `  replaced range: ${res.startSeq}..${res.endSeq} (${res.shadowedSeqs.length} surface node(s) shadowed)`,
          `  carrier event seq: ${res.carrierSeq} (flushed=${res.flushed})`,
        ].join('\n')
      } catch (err) {
        return `context_erase failed: ${err instanceof Error ? err.message : String(err)}`
      }
    },
  }), 'dsh-context-eraser: context_erase tool')
}
