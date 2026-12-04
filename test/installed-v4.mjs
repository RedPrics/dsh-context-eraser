// Run with the installed DSH Electron executable in ELECTRON_RUN_AS_NODE mode.
import assert from 'node:assert/strict'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { executeSessionErase } from '../src/index.js'

const root = path.dirname(process.env.DSH_INSTALL_DIR)
const load = name => import(pathToFileURL(path.join(root, name, 'lib', 'index.js')).href)
const { sessionFormatCatalog: codec } = await load('dsh-session-format-catalog')
const { Session } = await load('dsh-session')
const id = 'session-codec-regression'
const session = Session.create(id, undefined, { version: 4, id, createdAt: Date.now(), isSeeded: false, delegationDepth: 0 })
const append = { surfaceOp: 'append' }
const model = { kind: 'model', provider: 'fixture', model: 'fixture' }
for (let turn = 1; turn <= 3; turn++) {
  session.append('turn/start', { turn })
  session.append('step/start', { turn, step: 1 })
  session.append('user/message', { id: `u${turn}`, role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: `prompt ${turn}` }] }, append)
  session.append('assistant/message', { turn, step: 1, stream: [], message: { id: `a${turn}`, role: 'assistant', source: model, content: [{ type: 'text', text: `reply ${turn}` }] } }, append)
  session.append('step/end', { turn, step: 1 })
  session.append('turn/end', { turn, reason: { kind: 'completed' } })
}
const restore = () => {
  const reader = codec.createRestore(codec.encodeCurrentHeader(session.header, 0), { recovery: 'strict', validation: 'current' })
  for (const event of session.snapshotEvents()) reader.decodeRow(JSON.parse(JSON.stringify(codec.encodeCurrentEvent(event))))
  const result = reader.finish()
  return Session.fromRestore(id, result.events, result.header, result.inheritedEventCount, 'detached')
}
assert.throws(() => codec.encodeCurrentEvent({
  type: 'developer/message', seq: session.seq, time: Date.now(),
  data: { turn: 3, step: 0, message: { id: 'invalid-carrier', role: 'developer', source: { kind: 'plugin:dsh-context-eraser' }, content: [] } },
  surfaceOp: { op: 'replace', startSeq: 12, endSeq: 13 }, sourceEventSeqs: [12, 13],
}), /developer\/message step must be positive/)
const services = { sessions: { get: key => key === id ? session : undefined, flush: async () => { restore(); return true } } }
const ctx = { get: key => services[key] }
for (const turn of [2, 3]) {
  const result = await executeSessionErase(ctx, { sessionId: id, mode: 'turn', turn, stopIfRunning: false })
  assert.equal(result.flushed, true)
  assert.equal(result.shadowedSeqs.length, 2)
}
session.append('turn/start', { turn: 4 })
session.append('step/start', { turn: 4, step: 1 })
session.append('user/message', { id: 'u4', role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: 'next prompt' }] }, append)
const restored = restore()
assert.deepEqual(restored.deriveMessages().filter(m => m.source.kind !== 'plugin:dsh-context-eraser').map(m => m.id), ['u1', 'a1', 'u4'])
console.log('Installed V4 codec: two consecutive erases and next prompt round-trip successfully')
