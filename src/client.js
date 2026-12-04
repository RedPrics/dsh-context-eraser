// Browser module for dsh-context-eraser.
// Registers header button, turn-tail pills, reply action, modal overlay, and `/erase`.
window.__ModuleLoader__.load({
  id: 'dsh-context-eraser',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement

    const NS = 'dsh-context-eraser'
    const API_STATE = 'api/dsh-context-eraser/state'
    const API_ERASE = 'api/dsh-context-eraser/erase'

    const zh = {
      'cmd.label': '擦除对话记录',
      'cmd.desc': '删除某条输错的消息、AI 回复或整轮对话，使其不再影响后续上下文',
      'header.btn': '管理/擦除上下文',
      'tail.eraseTurn': '擦除第 {turn} 轮',
      'tail.erasePrompt': '仅删提问',
      'tail.eraseFromHere': '删此轮及之后',
      'assistant.eraseReply': '擦除此轮回复（保留提问）',
      'dialog.title': '管理并擦除对话上下文',
      'dialog.subtitle': '被擦除的内容将立即从模型后续上下文与当前界面中移除（底层只追加日志保留原文）。',
      'dialog.empty': '当前会话暂无可擦除的上下文记录。',
      'dialog.loading': '正在读取会话上下文…',
      'dialog.refresh': '刷新',
      'dialog.close': '关闭',
      'dialog.cancel': '取消',
      'dialog.confirm': '确认擦除',
      'dialog.confirming': '正在擦除…',
      'dialog.turnBadge': '第 {turn} 轮',
      'dialog.userLabel': '提问：',
      'dialog.replyLabel': '回复：',
      'dialog.noText': '（无文本内容）',
      'dialog.mode.turn': '擦除整轮',
      'dialog.mode.turn.desc': '删除这一轮的提问、思考、工具调用与回复，后续轮次保留。',
      'dialog.mode.message': '仅删提问（悬空回复警告）',
      'dialog.mode.message.desc': '注意：如果有 AI 回复，建议选「擦除整轮」；仅在回复尚未生成或为空时单独删提问，否则无提问的孤立回复容易干扰部分模型。',
      'dialog.mode.reply': '仅删回复',
      'dialog.mode.reply.desc': '保留你的提问，删除本轮 AI 的思考、工具调用与回复。',
      'dialog.mode.fromHere': '删此轮及之后',
      'dialog.mode.fromHere.desc': '从这一轮开始截断到末尾，移除之后所有跑偏的上下文。',
      'dialog.refill': '擦除后将该提问放回输入框重新编辑',
      'dialog.busyWarn': '当前回合正在运行，确认擦除将先自动停止当前生成。',
      'dialog.hiddenStat': '已擦除隐藏 {count} 个上下文节点',
      'dialog.error': '操作失败：{message}',
      'dialog.unsaved': '擦除已进入内存，但未确认写入磁盘。请勿重复操作；重开 DSH 后检查该会话。',
      'confirm.title': '确认擦除对话记录',
    }

    const en = {
      'cmd.label': 'Erase context messages',
      'cmd.desc': 'Remove a mistyped message, assistant reply, or turn from model context',
      'header.btn': 'Erase context messages',
      'tail.eraseTurn': 'Erase turn #{turn}',
      'tail.erasePrompt': 'Erase prompt',
      'tail.eraseFromHere': 'Erase from here',
      'assistant.eraseReply': 'Erase assistant reply (keep prompt)',
      'dialog.title': 'Manage & erase conversation context',
      'dialog.subtitle': 'Erased items are removed from subsequent model context and hidden from the transcript (append-only log stays intact).',
      'dialog.empty': 'No active conversation turns to erase in this session.',
      'dialog.loading': 'Loading session context…',
      'dialog.refresh': 'Refresh',
      'dialog.close': 'Close',
      'dialog.cancel': 'Cancel',
      'dialog.confirm': 'Erase',
      'dialog.confirming': 'Erasing…',
      'dialog.turnBadge': 'Turn #{turn}',
      'dialog.userLabel': 'Prompt: ',
      'dialog.replyLabel': 'Reply: ',
      'dialog.noText': '(no text)',
      'dialog.mode.turn': 'Erase turn',
      'dialog.mode.turn.desc': 'Remove this turn’s prompt, tool calls, and reply; keep later turns.',
      'dialog.mode.message': 'Prompt only',
      'dialog.mode.message.desc': 'Remove only this user prompt message from model context.',
      'dialog.mode.reply': 'Reply only',
      'dialog.mode.reply.desc': 'Keep your prompt and remove the assistant reply and tool steps.',
      'dialog.mode.fromHere': 'From here onward',
      'dialog.mode.fromHere.desc': 'Remove this turn and every subsequent turn after it.',
      'dialog.refill': 'Restore prompt text into composer after erasing',
      'dialog.busyWarn': 'A turn is currently running; confirming will stop it first.',
      'dialog.hiddenStat': '{count} context node(s) currently erased',
      'dialog.error': 'Erase failed: {message}',
      'dialog.unsaved': 'The erase was applied in memory but not confirmed on disk. Do not retry; restart DSH and check the session.',
      'confirm.title': 'Confirm context erase',
    }

    function fallbackLang() {
      if (typeof navigator === 'undefined') return 'zh'
      const lang = String(navigator.language || 'zh').toLowerCase()
      return lang.startsWith('en') ? 'en' : 'zh'
    }

    function tr(seat, key, vars) {
      let template
      if (typeof seat === 'function') {
        try {
          const res = seat(key, vars)
          if (typeof res === 'string' && res !== '' && res !== key) return res
        } catch {
          // fallback below
        }
      }
      const dict = fallbackLang() === 'en' ? en : zh
      template = dict[key] ?? key
      if (!vars) return template
      return template.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m))
    }

    const STYLE_TEXT = `
.dce-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: calc(28px + var(--dsh-content-font-delta, 0px));
  height: calc(28px + var(--dsh-content-font-delta, 0px));
  padding: 6px;
  border: none;
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  cursor: pointer;
  transition: background-color 120ms ease, color 120ms ease;
}
.dce-icon-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-primary));
}
.dce-icon-btn:focus-visible,
.dce-header-btn:focus-visible,
.dce-pill-btn:focus-visible,
.dce-btn:focus-visible {
  outline: 2px solid var(--dsw-alias-state-business-primary);
  outline-offset: 2px;
}
.dce-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-md, 8px);
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font: inherit;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  white-space: nowrap;
}
.dce-header-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-label-primary);
}
.dce-tail-bar {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: -8px;
  opacity: 0.72;
  transition: opacity 120ms ease;
}
.dce-tail-bar:hover,
.dce-tail-bar:focus-within {
  opacity: 1;
}
.dce-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 22px;
  padding: 0 8px;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-sm, 6px);
  background: transparent;
  color: var(--dsw-alias-label-tertiary);
  font: inherit;
  font-size: 12px;
  line-height: 16px;
  cursor: pointer;
}
.dce-pill-btn:hover {
  background: var(--dsw-alias-interactive-bg-hover);
  color: var(--dsw-alias-state-error-primary, var(--dsw-alias-label-primary));
  border-color: var(--dsw-alias-border-l2, var(--dsw-alias-border-l3));
}
.dce-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9999;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: var(--dsw-alias-bg-mask);
  box-sizing: border-box;
}
.dce-modal {
  width: min(620px, 100%);
  max-height: min(82vh, 680px);
  display: flex;
  flex-direction: column;
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-panel, 14px);
  background: var(--dsw-alias-bg-elevated, var(--dsw-alias-bg-base));
  color: var(--dsw-alias-label-primary);
  box-shadow: var(--dsw-elevation-prominent);
  overflow: hidden;
}
.dce-modal-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding: 18px 20px 12px;
  border-bottom: 0.5px solid var(--dsw-alias-border-l3);
}
.dce-modal-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 22px;
}
.dce-modal-sub {
  margin: 4px 0 0;
  font-size: 12px;
  line-height: 18px;
  color: var(--dsw-alias-label-tertiary);
}
.dce-modal-body {
  flex: 1 1 auto;
  overflow-y: auto;
  padding: 14px 20px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.dce-turn-card {
  border: 0.5px solid var(--dsw-alias-border-l3);
  border-radius: var(--dsw-radius-lg, 10px);
  background: var(--dsw-alias-bg-layer-1, var(--dsw-alias-bg-base));
  padding: 12px 14px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dce-turn-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dce-turn-badge {
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-state-business-primary);
}
.dce-turn-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dce-turn-line {
  font-size: 13px;
  line-height: 19px;
  color: var(--dsw-alias-label-secondary);
  overflow-wrap: anywhere;
}
.dce-turn-label {
  color: var(--dsw-alias-label-tertiary);
  font-weight: 500;
}
.dce-modal-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 12px 20px 16px;
  border-top: 0.5px solid var(--dsw-alias-border-l3);
}
.dce-btn {
  height: 32px;
  padding: 0 14px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-border-l3);
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}
.dce-btn:hover:not(:disabled) {
  background: var(--dsw-alias-interactive-bg-hover);
}
.dce-btn:disabled {
  opacity: 0.45;
  cursor: default;
}
.dce-btn-danger {
  color: var(--dsw-alias-state-error-primary);
  border-color: var(--dsw-alias-state-error-primary);
}
.dce-confirm-box {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 4px 0;
}
.dce-check-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--dsw-alias-label-secondary);
  cursor: pointer;
}
.dce-error-banner {
  padding: 8px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-state-error-primary);
  color: var(--dsw-alias-state-error-primary);
  font-size: 12px;
  line-height: 18px;
}
.dce-warn-banner {
  padding: 8px 12px;
  border-radius: var(--dsw-radius-md, 8px);
  border: 0.5px solid var(--dsw-alias-border-l3);
  color: var(--dsw-alias-label-secondary);
  font-size: 12px;
  line-height: 18px;
}
[data-dce-hidden="1"] {
  display: none !important;
}
`

    function TrashGlyph({ size = 15 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M6.2 2.5h3.6M2.8 4.5h10.4M4.4 4.5l.6 7.6a1.5 1.5 0 0 0 1.5 1.4h3a1.5 1.5 0 0 0 1.5-1.4l.6-7.6M6.7 7v3.6M9.3 7v3.6', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }))
    }

    function EraserGlyph({ size = 14 }) {
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', { d: 'M9.6 2.8a1.5 1.5 0 0 1 2.1 0l1.5 1.5a1.5 1.5 0 0 1 0 2.1L6.9 12.7H3.5L2.3 11.5a1.5 1.5 0 0 1 0-2.1L9.6 2.8Z', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      h('path', { d: 'M6.5 12.7h6.7', stroke: 'currentColor', strokeWidth: 1.25, strokeLinecap: 'round' }))
    }

    /** Extract all durable seq numbers associated with a ChatNode. */
    function seqsOfChatNode(node) {
      if (!node || typeof node !== 'object') return []
      const out = []
      if (typeof node.anchorSeq === 'number' && Number.isSafeInteger(node.anchorSeq)) {
        out.push(node.anchorSeq)
      }
      const data = node.data
      if (data && typeof data === 'object') {
        if (typeof data.seq === 'number' && Number.isSafeInteger(data.seq)) out.push(data.seq)
        if (typeof data.finalNode?.seq === 'number') out.push(data.finalNode.seq)
        if (typeof data.root?.resultSeq === 'number') out.push(data.root.resultSeq)
        if (typeof data.root?.seq === 'number') out.push(data.root.seq)
      }
      return out
    }

    /** Per-session reactive store driving UI dialogs and transcript hiding. */
    class SessionEraseStore {
      constructor(sessionId, refillComposer) {
        this.sessionId = sessionId
        this.refillComposer = refillComposer
        this.listeners = new Set()
        this.inflight = null
        this.state = {
          loaded: false,
          loading: false,
          busy: false,
          lastSeq: -1,
          hiddenSet: new Set(),
          surfaceSet: new Set(),
          turns: [],
          messageIdMap: {},
          modalOpen: false,
          confirmRequest: null, // { mode, turn, seq, messageId, promptPreview, replyPreview }
          refillChecked: true,
          submitting: false,
          error: null,
          revision: 0,
        }
      }

      getSnapshot = () => this.state

      subscribe = (fn) => {
        this.listeners.add(fn)
        return () => { this.listeners.delete(fn) }
      }

      patch(next) {
        this.state = { ...this.state, ...next, revision: this.state.revision + 1 }
        for (const fn of [...this.listeners]) {
          try { fn() } catch { /* ignore */ }
        }
      }

      applyServerState(val) {
        if (!val || typeof val !== 'object') return
        this.patch({
          loaded: true,
          loading: false,
          busy: Boolean(val.busy),
          lastSeq: typeof val.lastSeq === 'number' ? val.lastSeq : -1,
          hiddenSet: new Set(Array.isArray(val.hiddenSeqs) ? val.hiddenSeqs : []),
          surfaceSet: new Set(Array.isArray(val.surfaceSet) ? val.surfaceSet : []),
          turns: Array.isArray(val.turns) ? val.turns : [],
          messageIdMap: val.messageIdMap && typeof val.messageIdMap === 'object' ? val.messageIdMap : {},
        })
      }

      async refresh(force = false) {
        if (this.inflight && !force) return this.inflight
        this.patch({ loading: true, error: null })
        const url = `${API_STATE}?sessionId=${encodeURIComponent(this.sessionId)}`
        const req = fetch(url, { method: 'GET', headers: { accept: 'application/json' } })
          .then(async (res) => {
            const body = await res.json().catch(() => null)
            if (!res.ok || !body?.ok) {
              throw new Error(body?.error?.message || `HTTP ${res.status}`)
            }
            this.applyServerState(body.value)
          })
          .catch((err) => {
            this.patch({ loading: false, error: err instanceof Error ? err.message : String(err) })
          })
          .finally(() => {
            if (this.inflight === req) this.inflight = null
          })
        this.inflight = req
        return req
      }

      openManager() {
        this.patch({ modalOpen: true, confirmRequest: null, error: null })
        void this.refresh(true)
      }

      openConfirm(target) {
        const refillDefault = target.mode === 'message' || target.mode === 'turn'
        this.patch({
          modalOpen: true,
          confirmRequest: target,
          refillChecked: Boolean(refillDefault && target.promptPreview),
          error: null,
        })
        void this.refresh(true)
      }

      closeModal() {
        if (this.state.submitting) return
        this.patch({ modalOpen: false, confirmRequest: null, error: null })
      }

      async executeConfirm() {
        const req = this.state.confirmRequest
        if (!req || this.state.submitting) return
        const shouldRefill = this.state.refillChecked && typeof req.promptText === 'string' && req.promptText.trim() !== ''
        const refillText = req.promptText || req.promptPreview || ''
        this.patch({ submitting: true, error: null })
        try {
          const res = await fetch(API_ERASE, {
            method: 'POST',
            headers: { 'content-type': 'application/json', accept: 'application/json' },
            body: JSON.stringify({
              sessionId: this.sessionId,
              mode: req.mode,
              ...(typeof req.turn === 'number' ? { turn: req.turn } : {}),
              ...(typeof req.seq === 'number' ? { seq: req.seq } : {}),
              ...(typeof req.messageId === 'string' ? { messageId: req.messageId } : {}),
              stopIfRunning: true,
            }),
          })
          const body = await res.json().catch(() => null)
          if (!res.ok || !body?.ok) {
            throw new Error(body?.error?.message || `HTTP ${res.status}`)
          }
          if (body.value?.state) {
            this.applyServerState(body.value.state)
          } else {
            await this.refresh(true)
          }
          if (body.value?.flushed !== true) {
            this.patch({ submitting: false, confirmRequest: null, error: tr(undefined, 'dialog.unsaved') })
            return
          }
          this.patch({ submitting: false, modalOpen: false, confirmRequest: null, error: null })
          if (shouldRefill && refillText) {
            this.refillComposer(this.sessionId, refillText)
          }
        } catch (err) {
          this.patch({
            submitting: false,
            error: err instanceof Error ? err.message : String(err),
          })
        }
      }
    }

    function useStoreState(store) {
      return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
    }

    /** Hide erased DOM rows cleanly inside the active session conversation container. */
    function syncTranscriptDom(sessionId, chatSnapshot, hiddenSet) {
      if (typeof document === 'undefined' || !chatSnapshot?.nodes) return
      const roots = [...document.querySelectorAll('[data-conversation-session]')]
        .filter((el) => el.getAttribute('data-conversation-session') === sessionId)
      const scopeRoots = roots.length > 0 ? roots : [document]

      for (const root of scopeRoots) {
        const rows = [...root.querySelectorAll('[data-chat-flow-key]')]
        if (rows.length === 0) continue

        const visibleContentTurns = new Set()
        const visibleReplyTurns = new Set()
        const rowDecisions = []

        for (const row of rows) {
          if (row.hasAttribute('data-step-process') || row.hasAttribute('data-chat-group-key')) continue
          const flowKey = row.getAttribute('data-chat-flow-key') || ''
          const nodeKey = row.getAttribute('data-chat-node-key') || flowKey
          const kind = row.getAttribute('data-chat-flow-kind') || ''
          const turnAttr = row.getAttribute('data-chat-turn')
          const node = chatSnapshot.nodes.get(nodeKey) || chatSnapshot.nodes.get(flowKey)
          const nodeSourceKind = node?.data?.source?.kind
          const isCarrierRow = kind === 'context' && nodeSourceKind === 'plugin:dsh-context-eraser'
          const seqs = seqsOfChatNode(node)
          const directlyHidden = isCarrierRow || (hiddenSet.size > 0 && seqs.length > 0 && seqs.some((s) => hiddenSet.has(s)))

          const isContentKind = kind === 'user' || kind === 'steering' || kind === 'context' || kind === 'assistant-step' || kind === 'tool-call'
          const isReplyKind = kind === 'assistant-step' || kind === 'tool-call'
          if (isContentKind && !directlyHidden && turnAttr !== null && turnAttr !== '') {
            visibleContentTurns.add(turnAttr)
          }
          if (isReplyKind && !directlyHidden && turnAttr !== null && turnAttr !== '') {
            visibleReplyTurns.add(turnAttr)
          }
          rowDecisions.push({ row, kind, turnAttr, directlyHidden, node })
        }

        for (const item of rowDecisions) {
          const closingSeq = item.node?.data?.closing?.finalNode?.seq
          const closingHidden = typeof closingSeq === 'number' && hiddenSet.has(closingSeq)
          const isTurnChrome = item.kind === 'turn-tail' || item.kind === 'turn-process' || item.kind === 'turn-error' || item.kind === 'model-retry'
          const orphanTurnChrome = isTurnChrome && item.turnAttr !== null && item.turnAttr !== '' && !visibleContentTurns.has(item.turnAttr)
          const orphanReplyChrome = (item.kind === 'turn-process' && item.turnAttr !== null && item.turnAttr !== '' && !visibleReplyTurns.has(item.turnAttr))
            || (item.kind === 'turn-tail' && closingHidden && !visibleReplyTurns.has(item.turnAttr))
          const shouldHide = item.directlyHidden || orphanTurnChrome || orphanReplyChrome
          if (shouldHide) {
            if (item.row.getAttribute('data-dce-hidden') !== '1') {
              item.row.setAttribute('data-dce-hidden', '1')
            }
          } else if (item.row.hasAttribute('data-dce-hidden')) {
            item.row.removeAttribute('data-dce-hidden')
          }
        }

        // Hide process groups ([data-step-process]) when all their child member rows are hidden
        const processGroups = [...root.querySelectorAll('[data-step-process], [data-chat-group-key]')]
        for (const group of processGroups) {
          const memberRows = [...group.querySelectorAll('[data-chat-node-key]')]
          const allMembersHidden = memberRows.length > 0 && memberRows.every((m) => m.getAttribute('data-dce-hidden') === '1')
          if (allMembersHidden) {
            if (group.getAttribute('data-dce-hidden') !== '1') {
              group.setAttribute('data-dce-hidden', '1')
            }
          } else if (group.hasAttribute('data-dce-hidden')) {
            group.removeAttribute('data-dce-hidden')
          }
        }
      }
    }

    function clearAllHiddenMarkers() {
      if (typeof document === 'undefined') return
      for (const el of document.querySelectorAll('[data-dce-hidden]')) {
        el.removeAttribute('data-dce-hidden')
      }
    }

    /** Header utility button: always accessible in active sessions. */
    function HeaderEraserButton(props) {
      const state = useStoreState(props.store)
      const label = tr(props.t, 'header.btn')
      const count = state.hiddenSet.size
      return h('button', {
        type: 'button',
        className: 'dce-header-btn',
        title: label,
        'aria-label': label,
        onClick: () => props.store.openManager(),
      },
      h(EraserGlyph, { size: 14 }),
      h('span', null, count > 0 ? `${label} (${count})` : label))
    }

    /** Assistant reply action button in `conversation.chat.assistant-actions`. */
    function AssistantEraseAction(props) {
      const state = useStoreState(props.store)
      const info = state.messageIdMap?.[props.messageId]
      // Hide button if already shadowed out of surface (e.g. by compaction or erase)
      if (state.loaded && (!info || !state.surfaceSet.has(info.seq))) {
        return null
      }
      const label = tr(props.t, 'assistant.eraseReply')
      return h('button', {
        type: 'button',
        className: 'dce-icon-btn',
        title: label,
        'aria-label': label,
        onClick: () => {
          const turnItem = info?.turn != null
            ? state.turns.find((item) => item.turn === info.turn)
            : undefined
          props.store.openConfirm({
            mode: 'reply',
            turn: info?.turn ?? undefined,
            messageId: props.messageId,
            promptPreview: turnItem?.promptPreview ?? '',
            replyPreview: turnItem?.replyPreview ?? '',
          })
        },
      }, h(TrashGlyph, { size: 15 }))
    }

    /** Completed turn footer quick-erase pills in `conversation.chat.turnTail`. */
    function TurnTailEraseBar(props) {
      const state = useStoreState(props.store)
      const turnNumber = props.turn?.turn
      if (typeof turnNumber !== 'number') return null
      const turnInfo = state.turns.find((item) => item.turn === turnNumber)
      if (state.loaded && !turnInfo) return null

      const promptPreview = turnInfo?.promptPreview ?? ''
      const promptText = turnInfo?.promptText ?? promptPreview
      const replyText = turnInfo?.replyPreview ?? ''

      return h('div', { className: 'dce-tail-bar' },
        h('button', {
          type: 'button',
          className: 'dce-pill-btn',
          onClick: () => props.store.openConfirm({
            mode: 'turn',
            turn: turnNumber,
            promptPreview,
            promptText,
            replyPreview: replyText,
          }),
        }, h(EraserGlyph, { size: 12 }), h('span', null, tr(props.t, 'tail.eraseTurn', { turn: turnNumber }))),
        (turnInfo?.hasUserPrompt && !turnInfo?.hasReply) ? h('button', {
          type: 'button',
          className: 'dce-pill-btn',
          onClick: () => props.store.openConfirm({
            mode: 'message',
            turn: turnNumber,
            seq: turnInfo.promptSeq,
            promptPreview,
            promptText,
          }),
        }, h('span', null, tr(props.t, 'tail.erasePrompt'))) : null,
        h('button', {
          type: 'button',
          className: 'dce-pill-btn',
          onClick: () => props.store.openConfirm({
            mode: 'from-here',
            turn: turnNumber,
            promptPreview,
            promptText,
            replyPreview: replyText,
          }),
        }, h('span', null, tr(props.t, 'tail.eraseFromHere'))),
      )
    }

    /** Overlay component: syncs DOM visibility and renders the Manager / Confirm Modal. */
    function SessionEraseOverlay(props) {
      const { store, useChat, t } = props
      const state = useStoreState(store)
      const chatSnapshot = typeof useChat === 'function' ? useChat((s) => s) : undefined
      const turnCount = chatSnapshot?.timeline?.turnOrder?.length ?? 0

      React.useEffect(() => {
        void store.refresh(false)
      }, [store, turnCount])

      React.useEffect(() => {
        if (!chatSnapshot) return undefined
        syncTranscriptDom(store.sessionId, chatSnapshot, state.hiddenSet)
        if (typeof MutationObserver === 'undefined') return undefined
        let rafId = null
        const observer = new MutationObserver(() => {
          if (rafId !== null) return
          rafId = requestAnimationFrame(() => {
            rafId = null
            syncTranscriptDom(store.sessionId, chatSnapshot, store.getSnapshot().hiddenSet)
          })
        })
        const roots = [...document.querySelectorAll('[data-conversation-session]')]
          .filter((el) => el.getAttribute('data-conversation-session') === store.sessionId)
        const target = roots[0] || document.body
        observer.observe(target, { childList: true, subtree: true })
        return () => {
          observer.disconnect()
          if (rafId !== null) cancelAnimationFrame(rafId)
        }
      }, [store, chatSnapshot, state.hiddenSet, state.revision])

      React.useEffect(() => {
        if (!state.modalOpen) return undefined
        const onKeyDown = (ev) => {
          if (ev.key === 'Escape') {
            ev.preventDefault()
            ev.stopPropagation()
            if (state.confirmRequest && !state.submitting) {
              store.patch({ confirmRequest: null, error: null })
            } else {
              store.closeModal()
            }
          }
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => window.removeEventListener('keydown', onKeyDown, true)
      }, [state.modalOpen, state.confirmRequest, state.submitting, store])

      if (!state.modalOpen) return null

      const req = state.confirmRequest
      const modeTitleKey = req
        ? req.mode === 'message' ? 'dialog.mode.message'
          : req.mode === 'reply' ? 'dialog.mode.reply'
            : req.mode === 'from-here' ? 'dialog.mode.fromHere'
              : 'dialog.mode.turn'
        : 'dialog.title'
      const modeDescKey = `${modeTitleKey}.desc`

      const modalTree = h('div', {
        className: 'dce-backdrop',
        role: 'presentation',
        onMouseDown: (ev) => {
          if (ev.target === ev.currentTarget) store.closeModal()
        },
      },
      h('div', {
        className: 'dce-modal',
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': tr(t, req ? 'confirm.title' : 'dialog.title'),
      },
      h('div', { className: 'dce-modal-header' },
        h('div', null,
          h('h2', { className: 'dce-modal-title' }, tr(t, req ? 'confirm.title' : 'dialog.title')),
          h('p', { className: 'dce-modal-sub' }, tr(t, 'dialog.subtitle'))),
        h('button', {
          type: 'button',
          className: 'dce-btn',
          disabled: state.submitting,
          onClick: () => store.closeModal(),
        }, tr(t, 'dialog.close'))),

      h('div', { className: 'dce-modal-body' },
        state.error ? h('div', { className: 'dce-error-banner', role: 'alert' }, tr(t, 'dialog.error', { message: state.error })) : null,
        state.busy ? h('div', { className: 'dce-warn-banner' }, tr(t, 'dialog.busyWarn')) : null,

        req
          ? h('div', { className: 'dce-confirm-box' },
            h('div', { className: 'dce-turn-card' },
              h('div', { className: 'dce-turn-top' },
                h('span', { className: 'dce-turn-badge' },
                  req.turn != null ? `${tr(t, 'dialog.turnBadge', { turn: req.turn })} · ${tr(t, modeTitleKey)}` : tr(t, modeTitleKey))),
              h('div', { className: 'dce-turn-line' }, tr(t, modeDescKey)),
              req.promptPreview ? h('div', { className: 'dce-turn-line' },
                h('span', { className: 'dce-turn-label' }, tr(t, 'dialog.userLabel')),
                req.promptPreview) : null,
              req.replyPreview && req.mode !== 'message' ? h('div', { className: 'dce-turn-line' },
                h('span', { className: 'dce-turn-label' }, tr(t, 'dialog.replyLabel')),
                req.replyPreview) : null),
            (req.mode === 'turn' || req.mode === 'message' || req.mode === 'from-here') && req.promptPreview
              ? h('label', { className: 'dce-check-row' },
                h('input', {
                  type: 'checkbox',
                  checked: state.refillChecked,
                  disabled: state.submitting,
                  onChange: (ev) => store.patch({ refillChecked: ev.target.checked }),
                }),
                h('span', null, tr(t, 'dialog.refill')))
              : null)
          : state.loading && state.turns.length === 0
            ? h('div', { className: 'dce-turn-line' }, tr(t, 'dialog.loading'))
            : state.turns.length === 0
              ? h('div', { className: 'dce-turn-line' }, tr(t, 'dialog.empty'))
              : [...state.turns].reverse().map((item) => h('div', { key: item.turn, className: 'dce-turn-card' },
                h('div', { className: 'dce-turn-top' },
                  h('span', { className: 'dce-turn-badge' }, tr(t, 'dialog.turnBadge', { turn: item.turn })),
                  h('div', { className: 'dce-turn-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dce-pill-btn',
                      onClick: () => store.openConfirm({
                        mode: 'turn',
                        turn: item.turn,
                        promptPreview: item.promptPreview,
                        promptText: item.promptText || item.promptPreview,
                        replyPreview: item.replyPreview,
                      }),
                    }, tr(t, 'dialog.mode.turn')),
                    (item.hasUserPrompt && !item.hasReply) ? h('button', {
                      type: 'button',
                      className: 'dce-pill-btn',
                      onClick: () => store.openConfirm({
                        mode: 'message',
                        turn: item.turn,
                        seq: item.promptSeq,
                        promptPreview: item.promptPreview,
                        promptText: item.promptText || item.promptPreview,
                      }),
                    }, tr(t, 'dialog.mode.message')) : null,
                    item.hasReply ? h('button', {
                      type: 'button',
                      className: 'dce-pill-btn',
                      onClick: () => store.openConfirm({
                        mode: 'reply',
                        turn: item.turn,
                        promptPreview: item.promptPreview,
                        replyPreview: item.replyPreview,
                      }),
                    }, tr(t, 'dialog.mode.reply')) : null,
                    h('button', {
                      type: 'button',
                      className: 'dce-pill-btn',
                      onClick: () => store.openConfirm({
                        mode: 'from-here',
                        turn: item.turn,
                        promptPreview: item.promptPreview,
                        promptText: item.promptText || item.promptPreview,
                        replyPreview: item.replyPreview,
                      }),
                    }, tr(t, 'dialog.mode.fromHere')))),
                h('div', { className: 'dce-turn-line' },
                  h('span', { className: 'dce-turn-label' }, tr(t, 'dialog.userLabel')),
                  item.promptPreview || tr(t, 'dialog.noText')),
                item.replyPreview ? h('div', { className: 'dce-turn-line' },
                  h('span', { className: 'dce-turn-label' }, tr(t, 'dialog.replyLabel')),
                  item.replyPreview) : null))),

      h('div', { className: 'dce-modal-footer' },
        h('span', { className: 'dce-modal-sub' },
          state.hiddenSet.size > 0 ? tr(t, 'dialog.hiddenStat', { count: state.hiddenSet.size }) : ''),
        req
          ? h('div', { className: 'dce-turn-actions' },
            h('button', {
              type: 'button',
              className: 'dce-btn',
              disabled: state.submitting,
              onClick: () => store.patch({ confirmRequest: null, error: null }),
            }, tr(t, 'dialog.cancel')),
            h('button', {
              type: 'button',
              className: 'dce-btn dce-btn-danger',
              disabled: state.submitting,
              onClick: () => { void store.executeConfirm() },
            }, state.submitting ? tr(t, 'dialog.confirming') : tr(t, 'dialog.confirm')))
          : h('button', {
            type: 'button',
            className: 'dce-btn',
            disabled: state.loading,
            onClick: () => { void store.refresh(true) },
          }, tr(t, 'dialog.refresh')))))

      return typeof document !== 'undefined' && typeof ReactDOM?.createPortal === 'function'
        ? ReactDOM.createPortal(modalTree, document.body)
        : modalTree
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-context-eraser: locale')

        ctx.effect(() => {
          if (typeof document === 'undefined') return () => {}
          const styleEl = document.createElement('style')
          styleEl.dataset.plugin = NS
          styleEl.textContent = STYLE_TEXT
          document.head.appendChild(styleEl)
          return () => {
            styleEl.remove()
            clearAllHiddenMarkers()
          }
        }, 'dsh-context-eraser: styles')

        const stores = new Map()
        const refillComposer = (sessionId, text) => {
          try {
            const conversation = ctx.get('conversation')
            const sessions = ctx.get('sessions')
            const scope = sessions?.scope?.(sessionId)
            if (conversation?.input && scope) {
              const input = conversation.input.for(scope)
              input.setDraft(text)
              input.focus?.()
              return
            }
          } catch {
            // fallback
          }
        }

        const storeFor = (sessionId) => {
          let s = stores.get(sessionId)
          if (!s) {
            s = new SessionEraseStore(sessionId, refillComposer)
            stores.set(sessionId, s)
          }
          return s
        }

        ctx.effect(() => () => {
          stores.clear()
        }, 'dsh-context-eraser: stores')

        ctx.on('connection/reset', () => {
          for (const s of stores.values()) {
            if (s.getSnapshot().loaded) void s.refresh(true)
          }
        })

        // 1. Session header button
        ctx.slots.inject('conversation.session.header.utilities', () =>
          ctx.slots.register({
            name: 'conversation.session.header.utilities',
            id: 'context-eraser-header',
            order: 15,
            locale: NS,
            inject: (sessionId) => ({ store: storeFor(sessionId) }),
          }, HeaderEraserButton))

        // 2. Assistant reply action strip trash icon
        ctx.slots.inject('conversation.chat.assistant-actions', () =>
          ctx.slots.register({
            name: 'conversation.chat.assistant-actions',
            id: 'context-eraser-reply',
            order: 35,
            locale: NS,
            inject: (sessionId) => ({ store: storeFor(sessionId) }),
          }, AssistantEraseAction))

        // 3. Turn tail quick-erase pills
        ctx.slots.inject('conversation.chat.turnTail', () =>
          ctx.slots.register({
            name: 'conversation.chat.turnTail',
            id: 'context-eraser-tail',
            order: 20,
            locale: NS,
            inject: (sessionId) => ({ store: storeFor(sessionId) }),
          }, TurnTailEraseBar))

        // 4. Per-session overlay (DOM visibility sync + Modal)
        ctx.slots.inject('conversation.input.overlay', () =>
          ctx.slots.register({
            name: 'conversation.input.overlay',
            id: 'context-eraser-overlay',
            order: 9,
            locale: NS,
            inject: (sessionId) => ({ store: storeFor(sessionId) }),
          }, SessionEraseOverlay))

        // 5. `/erase` slash command in composer
        ctx.inject(['commandUi'], (scope) => {
          const tBound = ctx.locale.bind(NS)
          scope.effect(() => scope.commandUi.register({
            name: 'erase',
            label: () => tr(tBound, 'cmd.label'),
            description: () => tr(tBound, 'cmd.desc'),
            icon: EraserGlyph,
            available: () => true,
            ui: {
              kind: 'action',
              run: (session) => {
                storeFor(session.sessionId).openManager()
              },
            },
          }), 'dsh-context-eraser: /erase command')
        })
      },
    }
  },
})
