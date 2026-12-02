// Session surface folding, tool-pairing balance checks, and range planning.
// Built for DSH >= 0.2.2 (session format v4).

export const PLUGIN_ID = 'dsh-context-eraser'
export const SOURCE_KIND = `plugin:${PLUGIN_ID}`

/** All 5 surface-eligible event types in DSH 0.2.2+. */
export const SURFACE_EVENT_TYPES = new Set([
  'system/message',
  'developer/message',
  'user/message',
  'assistant/message',
  'tool/result',
])

export class EraseError extends Error {
  constructor(code, message, status = 400, details = undefined) {
    super(message)
    this.name = 'EraseError'
    this.code = code
    this.status = status
    this.details = details
  }
}

export function isSurfaceEvent(event) {
  return Boolean(event && SURFACE_EVENT_TYPES.has(event.type) && event.surfaceOp !== undefined)
}

/**
 * Replay surface operations across a contiguous event log.
 */
export function foldSurface(events) {
  const nodes = []
  const replacements = []
  for (const event of events) {
    if (!event || !SURFACE_EVENT_TYPES.has(event.type)) continue
    const op = event.surfaceOp
    if (op === undefined) continue
    if (op === 'append') {
      nodes.push(event.seq)
      continue
    }
    if (op === null || typeof op !== 'object' || op.op !== 'replace') continue
    const startIdx = nodes.indexOf(op.startSeq)
    const endIdx = nodes.indexOf(op.endSeq)
    if (startIdx === -1 || endIdx === -1 || startIdx > endIdx) continue
    const shadowed = nodes.slice(startIdx, endIdx + 1)
    nodes.splice(startIdx, endIdx - startIdx + 1, event.seq)
    replacements.push({
      seq: event.seq,
      startSeq: op.startSeq,
      endSeq: op.endSeq,
      shadowed,
    })
  }
  return { nodes, replacements }
}

/**
 * Durable message ID of a surface event.
 */
export function messageIdOf(event) {
  const data = event?.data
  if (!data || typeof data !== 'object') return undefined
  if (event.type === 'user/message') return typeof data.id === 'string' ? data.id : undefined
  const msg = data.message
  return msg && typeof msg.id === 'string' ? msg.id : undefined
}

/**
 * Extract full plain text from a message event (for restoring a prompt into the composer).
 */
export function fullTextOf(event, maxChars = 32768) {
  if (!event || !event.data) return ''
  const content = event.type === 'user/message'
    ? event.data.content
    : event.data.message?.content
  if (!Array.isArray(content)) return ''
  const raw = content
    .map((block) => (block && block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .join('\n')
    .replace(/\u200b/g, '')
    .trim()
  return raw.length <= maxChars ? raw : raw.slice(0, maxChars)
}

/**
 * Extract plain text preview from a message event.
 */
export function textPreviewOf(event, maxChars = 72) {
  if (!event || !event.data) return ''
  const content = event.type === 'user/message'
    ? event.data.content
    : event.data.message?.content
  if (!Array.isArray(content)) return ''
  const raw = content
    .map((block) => {
      if (!block || typeof block !== 'object') return ''
      if (block.type === 'text' && typeof block.text === 'string') return block.text
      if (block.type === 'image') return '[image]'
      if (block.type === 'tool-call' && typeof block.name === 'string') return `[tool:${block.name}]`
      return ''
    })
    .join(' ')
    .replace(/\u200b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  if (raw.length <= maxChars) return raw
  return `${raw.slice(0, maxChars - 1)}…`
}

export function carrierSourceOf(event) {
  if (!event || !event.data || typeof event.data !== 'object') return undefined
  if (event.type === 'user/message') return event.data.source
  return event.data.message?.source
}

export function isOwnCarrierSource(source) {
  if (!source || typeof source !== 'object') return false
  return source.kind === SOURCE_KIND || (source.kind === 'plugin' && source.plugin === PLUGIN_ID)
}

export function isSilentCarrierEvent(event) {
  if (!event) return false
  const source = carrierSourceOf(event)
  if (!source || typeof source !== 'object') return false
  if (isOwnCarrierSource(source)) return true
  if (event.type === 'developer/message') {
    const content = event.data?.message?.content
    return Array.isArray(content) && content.length === 0
  }
  if (event.type === 'user/message' && typeof source.kind === 'string' && source.kind.startsWith('plugin:')) {
    const content = event.data?.content
    if (Array.isArray(content)) {
      const text = content.map((b) => (b?.type === 'text' ? b.text : '')).join('').replace(/\u200b/g, '').trim()
      return text.length === 0
    }
  }
  return false
}

/**
 * Map every event seq to its enclosing turn number.
 */
export function buildTurnIndex(events) {
  const turnOf = new Map()
  let currentTurn = undefined
  for (const event of events) {
    if (!event) continue
    if (event.type === 'turn/start') {
      currentTurn = event.data?.turn
      turnOf.set(event.seq, currentTurn)
      continue
    }
    if (event.type === 'turn/end') {
      const endTurn = event.data?.turn ?? currentTurn
      turnOf.set(event.seq, endTurn)
      if (currentTurn === undefined || event.data?.turn === currentTurn) {
        currentTurn = undefined
      }
      continue
    }
    const explicit = typeof event.data?.turn === 'number' ? event.data.turn : undefined
    turnOf.set(event.seq, explicit !== undefined ? explicit : currentTurn)
  }
  return turnOf
}

/**
 * Inspect whether a turn or compaction is currently open in the log.
 */
export function inspectBusyState(events) {
  let openTurn = null
  let compacting = false
  let latestEndSeed = -1
  for (const event of events) {
    if (!event) continue
    if (event.type === 'session/end-seed') latestEndSeed = event.seq
  }
  for (const event of events) {
    if (!event) continue
    if (event.type === 'turn/start') openTurn = event.data?.turn ?? -1
    else if (event.type === 'turn/end') openTurn = null
    else if (event.type === 'compaction/start' && event.seq > latestEndSeed) compacting = true
    else if (event.type === 'compaction/end' && event.seq > latestEndSeed) compacting = false
  }
  return {
    busy: openTurn !== null || compacting,
    openTurn,
    compacting,
  }
}

/**
 * Compute tool-call / tool-result pairing balance across every cut of `surfaceNodes`.
 * Cut `i` is immediately BEFORE `surfaceNodes[i]`; cut `surfaceNodes.length` is after the tail.
 */
export function computeCutBalance(bySeq, surfaceNodes) {
  const cutBalanced = [true]
  let openCalls = 0
  for (const seq of surfaceNodes) {
    const event = bySeq.get(seq)
    if (event?.type === 'assistant/message') {
      const content = event.data?.message?.content
      if (Array.isArray(content)) {
        for (const block of content) {
          if (block?.type === 'tool-call') openCalls += 1
        }
      }
    } else if (event?.type === 'tool/result') {
      openCalls = Math.max(0, openCalls - 1)
    }
    cutBalanced.push(openCalls === 0)
  }
  return cutBalanced
}

/**
 * Reconstruct all seqs shadowed by this plugin's replacement events (including chained replacements).
 */
export function collectHiddenLedger(events, folded = foldSurface(events)) {
  const bySeq = new Map(events.map((e) => [e.seq, e]))
  // Map replacement seq -> shadowed seqs for every replacement in history
  const shadowedByReplacement = new Map()
  for (const rep of folded.replacements) {
    shadowedByReplacement.set(rep.seq, rep.shadowed)
  }

  const hiddenSeqs = new Set()
  const records = []

  const collectRecursive = (seqs, sink) => {
    for (const s of seqs) {
      const ev = bySeq.get(s)
      if (ev && isOwnCarrierSource(carrierSourceOf(ev))) {
        const inner = shadowedByReplacement.get(s)
        if (inner) collectRecursive(inner, sink)
      } else {
        sink.push(s)
      }
    }
  }

  for (const rep of folded.replacements) {
    const carrier = bySeq.get(rep.seq)
    const source = carrierSourceOf(carrier)
    if (!isOwnCarrierSource(source)) continue
    const leafSeqs = []
    collectRecursive(rep.shadowed, leafSeqs)
    for (const s of leafSeqs) hiddenSeqs.add(s)
    records.push({
      carrierSeq: rep.seq,
      mode: source?.mode ?? 'turn',
      turn: source?.turn ?? null,
      shadowedSeqs: leafSeqs,
      time: carrier?.time ?? 0,
    })
  }

  return {
    hiddenSeqs: [...hiddenSeqs].sort((a, b) => a - b),
    records,
  }
}

/**
 * List active (still on surface) conversation items grouped by turn for UI and agent tool inspection.
 */
export function listActiveCandidates(events, surfaceNodesInput) {
  const folded = surfaceNodesInput ? null : foldSurface(events)
  const surfaceNodes = surfaceNodesInput ?? folded.nodes
  const surfaceSet = new Set(surfaceNodes)
  const bySeq = new Map(events.map((e) => [e.seq, e]))
  const turnOf = buildTurnIndex(events)
  const headSeq = surfaceNodes[0]
  const headEvent = headSeq !== undefined ? bySeq.get(headSeq) : undefined
  const protectedHeadSeq = headEvent?.type === 'system/message' ? headSeq : undefined

  const turnsMap = new Map()
  const ensureTurn = (turnNum) => {
    let entry = turnsMap.get(turnNum)
    if (!entry) {
      entry = {
        turn: turnNum,
        userMessages: [],
        assistantMessages: [],
        surfaceSeqs: [],
      }
      turnsMap.set(turnNum, entry)
    }
    return entry
  }

  for (const seq of surfaceNodes) {
    if (seq === protectedHeadSeq) continue
    const event = bySeq.get(seq)
    if (!event || isSilentCarrierEvent(event)) continue
    if (event.type === 'user/message' && event.data?.source?.kind === 'compact-checkpoint') continue
    if (event.type === 'system/message' || event.type === 'developer/message') continue

    const turn = turnOf.get(seq)
    if (typeof turn !== 'number') continue
    const bucket = ensureTurn(turn)
    bucket.surfaceSeqs.push(seq)

    if (event.type === 'user/message') {
      const isHuman = event.data?.source?.kind === 'user'
      bucket.userMessages.push({
        seq,
        messageId: messageIdOf(event),
        kind: isHuman ? 'user' : String(event.data?.source?.kind ?? 'context'),
        preview: textPreviewOf(event, 80),
        fullText: isHuman ? fullTextOf(event) : '',
        time: event.time,
      })
    } else if (event.type === 'assistant/message') {
      const preview = textPreviewOf(event, 80)
      bucket.assistantMessages.push({
        seq,
        step: event.data?.step ?? null,
        messageId: messageIdOf(event),
        preview,
        time: event.time,
      })
    }
  }

  const turns = [...turnsMap.values()]
    .filter((t) => t.surfaceSeqs.length > 0)
    .sort((a, b) => a.turn - b.turn)
    .map((t) => {
      const primaryUser = t.userMessages.find((m) => m.kind === 'user') ?? t.userMessages[0] ?? null
      const lastAssistant = [...t.assistantMessages].reverse().find((m) => m.preview.length > 0)
        ?? t.assistantMessages.at(-1)
        ?? null
      return {
        turn: t.turn,
        promptSeq: primaryUser?.seq ?? t.surfaceSeqs[0],
        promptPreview: primaryUser?.preview ?? '',
        promptText: primaryUser?.fullText || primaryUser?.preview || '',
        replyPreview: lastAssistant?.preview ?? '',
        closingMessageId: lastAssistant?.messageId ?? null,
        hasUserPrompt: Boolean(primaryUser && primaryUser.kind === 'user'),
        hasReply: t.surfaceSeqs.some((s) => s !== primaryUser?.seq),
        nodeCount: t.surfaceSeqs.length,
        userMessages: t.userMessages,
        surfaceSeqs: t.surfaceSeqs,
      }
    })

  // Map messageId -> seq for quick client lookup
  const messageIdMap = {}
  for (const seq of surfaceNodes) {
    const ev = bySeq.get(seq)
    if (!ev) continue
    const id = messageIdOf(ev)
    if (id) messageIdMap[id] = { seq, turn: turnOf.get(seq) ?? null, type: ev.type }
  }

  return {
    turns,
    messageIdMap,
    surfaceSet: [...surfaceSet],
  }
}

/**
 * Plan a validated, contiguous, tool-pairing-balanced surface replacement range.
 *
 * Supported modes:
 * - `message`: remove a single `user/message` (e.g. a mistyped steering/prompt or injected context)
 * - `reply`: remove all assistant/tool/context nodes in a turn after its last human prompt (keeps user prompt)
 * - `turn`: remove an entire turn (human prompt + injected context + assistant steps + tool results)
 * - `from-here`: remove the target turn/message and everything after it on the surface
 */
export function planErase(events, surfaceNodes, request) {
  const mode = request?.mode
  if (!['message', 'reply', 'turn', 'from-here'].includes(mode)) {
    throw new EraseError('invalid-mode', `Unsupported erase mode: ${String(mode)}`, 400)
  }
  if (!Array.isArray(surfaceNodes) || surfaceNodes.length === 0) {
    throw new EraseError('empty-surface', 'Session has no active context nodes to erase.', 409)
  }

  const bySeq = new Map(events.map((e) => [e.seq, e]))
  const nodeIndex = new Map(surfaceNodes.map((seq, idx) => [seq, idx]))
  const turnOf = buildTurnIndex(events)
  const headSeq = surfaceNodes[0]
  const headIsSystem = bySeq.get(headSeq)?.type === 'system/message'
  const minAllowedIdx = headIsSystem ? 1 : 0

  // Resolve target seq or turn
  let targetSeq = typeof request.seq === 'number' && Number.isSafeInteger(request.seq) ? request.seq : undefined
  if (targetSeq === undefined && typeof request.messageId === 'string' && request.messageId.length > 0) {
    for (const ev of events) {
      if (messageIdOf(ev) === request.messageId) {
        targetSeq = ev.seq
        break
      }
    }
  }

  let targetTurn = typeof request.turn === 'number' && Number.isSafeInteger(request.turn) ? request.turn : undefined
  if (targetTurn === undefined && targetSeq !== undefined) {
    targetTurn = turnOf.get(targetSeq)
  }

  if (mode === 'message') {
    if (targetSeq === undefined) {
      throw new EraseError('target-not-found', 'Message seq or messageId is required for message mode.', 400)
    }
    const idx = nodeIndex.get(targetSeq)
    if (idx === undefined) {
      throw new EraseError('already-erased', 'This message is no longer in the active model context.', 409)
    }
    if (idx < minAllowedIdx) {
      throw new EraseError('protected-head', 'The system prompt header cannot be erased.', 400)
    }
    const ev = bySeq.get(targetSeq)
    if (!ev || ev.type !== 'user/message') {
      throw new EraseError('invalid-target', 'Single-message erase only applies to user/context messages; use reply or turn mode for assistant outputs.', 400)
    }
    const cutBalanced = computeCutBalance(bySeq, surfaceNodes)
    if (!cutBalanced[idx] || !cutBalanced[idx + 1]) {
      throw new EraseError('unbalanced-tool-pair', 'Removing this message alone would split an open tool call/result pair; erase the whole turn instead.', 409)
    }
    return {
      mode,
      turn: targetTurn ?? null,
      startIdx: idx,
      endIdx: idx,
      startSeq: targetSeq,
      endSeq: targetSeq,
      shadowedSeqs: [targetSeq],
    }
  }

  if (mode === 'reply') {
    if (targetTurn === undefined) {
      throw new EraseError('target-not-found', 'Could not resolve a turn for reply erase.', 400)
    }
    let lastHumanIdx = -1
    const turnMemberIdxs = []
    for (let i = minAllowedIdx; i < surfaceNodes.length; i++) {
      const seq = surfaceNodes[i]
      const ev = bySeq.get(seq)
      if (!ev || ev.type === 'system/message' || ev.type === 'developer/message') continue
      if (isSilentCarrierEvent(ev)) continue
      if (turnOf.get(seq) !== targetTurn) continue
      if (ev.type === 'user/message' && ev.data?.source?.kind === 'user') {
        lastHumanIdx = i
      } else {
        turnMemberIdxs.push(i)
      }
    }
    const replyIdxs = turnMemberIdxs.filter((i) => i > lastHumanIdx)
    if (replyIdxs.length === 0) {
      throw new EraseError('nothing-to-erase', `Turn ${targetTurn} has no active assistant reply in context.`, 409)
    }
    let startIdx = Math.max(minAllowedIdx, replyIdxs[0])
    let endIdx = replyIdxs[replyIdxs.length - 1]
    const cutBalanced = computeCutBalance(bySeq, surfaceNodes)
    while (startIdx > minAllowedIdx && !cutBalanced[startIdx]) startIdx -= 1
    while (endIdx + 1 < surfaceNodes.length && !cutBalanced[endIdx + 1]) endIdx += 1
    const shadowedSeqs = surfaceNodes.slice(startIdx, endIdx + 1)
    return {
      mode,
      turn: targetTurn,
      startIdx,
      endIdx,
      startSeq: shadowedSeqs[0],
      endSeq: shadowedSeqs[shadowedSeqs.length - 1],
      shadowedSeqs,
    }
  }

  if (mode === 'turn') {
    if (targetTurn === undefined) {
      throw new EraseError('target-not-found', 'Turn number or message seq is required for turn erase.', 400)
    }
    const memberIdxs = []
    for (let i = minAllowedIdx; i < surfaceNodes.length; i++) {
      const seq = surfaceNodes[i]
      const ev = bySeq.get(seq)
      if (!ev || ev.type === 'system/message') continue
      if (isSilentCarrierEvent(ev)) continue
      if (turnOf.get(seq) !== targetTurn) continue
      // Keep developer/message tool updates untouched if they sit at the boundary; if inside, check below
      if (ev.type === 'developer/message') continue
      memberIdxs.push(i)
    }
    if (memberIdxs.length === 0) {
      throw new EraseError('already-erased', `Turn ${targetTurn} has no active messages in model context.`, 409)
    }
    let startIdx = Math.max(minAllowedIdx, memberIdxs[0])
    let endIdx = memberIdxs[memberIdxs.length - 1]
    const cutBalanced = computeCutBalance(bySeq, surfaceNodes)
    while (startIdx > minAllowedIdx && !cutBalanced[startIdx]) startIdx -= 1
    while (endIdx + 1 < surfaceNodes.length && !cutBalanced[endIdx + 1]) endIdx += 1
    const shadowedSeqs = surfaceNodes.slice(startIdx, endIdx + 1)
    return {
      mode,
      turn: targetTurn,
      startIdx,
      endIdx,
      startSeq: shadowedSeqs[0],
      endSeq: shadowedSeqs[shadowedSeqs.length - 1],
      shadowedSeqs,
    }
  }

  // mode === 'from-here'
  let startIdx = undefined
  if (targetSeq !== undefined && nodeIndex.has(targetSeq)) {
    startIdx = nodeIndex.get(targetSeq)
    // If targetSeq is inside a turn and caller asked for turn-level or targetSeq is user prompt, include earlier turn nodes if turn was also specified
    if (targetTurn !== undefined) {
      for (let i = minAllowedIdx; i < startIdx; i++) {
        const ev = bySeq.get(surfaceNodes[i])
        if (ev && ev.type !== 'system/message' && ev.type !== 'developer/message' && !isSilentCarrierEvent(ev) && turnOf.get(surfaceNodes[i]) === targetTurn) {
          startIdx = i
          break
        }
      }
    }
  } else if (targetTurn !== undefined) {
    for (let i = minAllowedIdx; i < surfaceNodes.length; i++) {
      const seq = surfaceNodes[i]
      const ev = bySeq.get(seq)
      if (!ev || ev.type === 'system/message' || ev.type === 'developer/message' || isSilentCarrierEvent(ev)) continue
      if (turnOf.get(seq) === targetTurn) {
        startIdx = i
        break
      }
    }
  }

  if (startIdx === undefined) {
    throw new EraseError('already-erased', 'Target turn or message is no longer in the active model context.', 409)
  }
  startIdx = Math.max(minAllowedIdx, startIdx)
  const endIdx = surfaceNodes.length - 1
  if (startIdx > endIdx) {
    throw new EraseError('nothing-to-erase', 'Nothing to erase from this position.', 409)
  }
  const cutBalanced = computeCutBalance(bySeq, surfaceNodes)
  while (startIdx > minAllowedIdx && !cutBalanced[startIdx]) startIdx -= 1
  const shadowedSeqs = surfaceNodes.slice(startIdx, endIdx + 1)
  return {
    mode: 'from-here',
    turn: targetTurn ?? turnOf.get(shadowedSeqs[0]) ?? null,
    startIdx,
    endIdx,
    startSeq: shadowedSeqs[0],
    endSeq: shadowedSeqs[shadowedSeqs.length - 1],
    shadowedSeqs,
  }
}
