/**
 * Host-half tests for `@local/dsh-session-delete`.
 *
 * No Cordis import: `apply(ctx)` only touches injected services, so a plain
 * fake context exercises the real handler and the real route registration.
 * Run with `node test/host.test.mjs`.
 */

import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const { apply } = await import('../index.js')

/**
 * Build one fake home with a session tree, plus a fake Cordis context.
 *
 * @param options.liveIds - sessions the live store holds (loaded in-process,
 *   idle: no activity).
 * @param options.busyIds - sessions the activity waterfall reports running work for.
 * @param options.sessions - persisted session ids, target first.
 * @param options.cwds - optional per-session stored `cwd`.
 * @param options.parents - optional per-session `parentSession` override.
 * @param options.workspaces - registered workspaces `{ id, path, title?, sessionIds }`.
 */
async function fixture({ liveIds = [], busyIds = [], sessions = [], cwds = {}, parents = {}, workspaces = [] } = {}) {
  const home = await mkdtemp(join(tmpdir(), 'dsh-session-delete-'))
  const sessionsRoot = join(home, 'sessions')
  const projectRoot = join(sessionsRoot, '--tmp-project--')
  const projectionRoot = join(home, 'storages', 'session_projcache', 'sessions')
  await mkdir(projectRoot, { recursive: true })
  await mkdir(projectionRoot, { recursive: true })

  for (const id of sessions) {
    await mkdir(join(projectRoot, id), { recursive: true })
    await writeFile(join(projectRoot, id, 'session.v4.jsonl.zstd'), '')
    await writeFile(join(projectionRoot, `${id}.json`), '{}')
  }

  /** Headers: the original fixture's subagent chain, plus any workspace fixtures. */
  const parentMap = { child: 'session-main', grandchild: 'child', ...parents }
  const headers = {}
  for (const id of sessions) {
    const header = { id }
    if (parentMap[id] !== undefined) {
      header.parentSession = parentMap[id]
      header.origin = 'subagent'
    }
    if (cwds[id] !== undefined) header.cwd = cwds[id]
    headers[id] = header
  }

  const archived = []
  const routes = []
  const workspaceRows = workspaces.map((workspace) => ({
    id: workspace.id,
    path: workspace.path,
    title: workspace.title ?? workspace.id,
    sessionIds: [...(workspace.sessionIds ?? [])],
  }))
  const deletedWorkspaces = []
  const ctx = {
    logger: { warn: () => {} },
    get(name) {
      if (name === 'sessions') {
        return { get: (id) => (liveIds.includes(id) ? { header: { id } } : undefined) }
      }
      return undefined
    },
    waterfall(event, args) {
      assert.equal(event, 'workspace/session-activity')
      return busyIds.includes(args.sessionId) ? Promise.resolve([{ kind: 'turn', sessionId: args.sessionId }]) : Promise.resolve([])
    },
    sessionPersistence: {
      // Mirror real persistence: the listing is the on-disk corpus, so a
      // deleted session disappears from it.
      list: async () =>
        sessions
          .filter((id) => existsSync(join(projectRoot, id)))
          .map((id) => ({ header: headers[id] })),
    },
    workspaceRegistry: {
      list: () => workspaceRows.map((row) => ({ ...row, sessionIds: [...row.sessionIds] })),
      delete: async (id) => {
        const at = workspaceRows.findIndex((row) => row.id === id)
        if (at < 0) return false
        workspaceRows.splice(at, 1)
        deletedWorkspaces.push(id)
        return true
      },
      archiveSession: async (id, options) => {
        archived.push({ id, options })
      },
    },
    connection: {
      fetch: {
        register: (route) => {
          routes.push(route)
          return () => {}
        },
      },
    },
    effect(fn) {
      fn()
      return () => {}
    },
  }

  // `apply` resolves DSH_HOME when it runs, so point it at the fixture first.
  const previousHome = process.env.DSH_HOME
  process.env.DSH_HOME = home
  apply(ctx)
  process.env.DSH_HOME = previousHome
  return { home, routes, archived, projectRoot, projectionRoot, workspaceRows, deletedWorkspaces }
}

/** Post one deletion request through the registered route. */
async function callDelete(routes, sessionId, options = {}) {
  const route = routes.find((entry) => entry.path === '/api/plugin/session-delete')
  assert.ok(route, 'the plugin must register /api/plugin/session-delete')
  assert.deepEqual(route.methods, ['POST'])
  // DSH 0.3.0's bridge only buffers a body when the exact route declares it.
  assert.equal(route.requestBody, 'buffered')
  const body = options.force === true ? { sessionId, force: true } : { sessionId }
  const response = await route.fetch(
    new Request('http://127.0.0.1/api/plugin/session-delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  return { status: response.status, body: await response.json() }
}

/** Post one workspace-subtree deletion request through the registered route. */
async function callWorkspaceDelete(routes, workspaceId, options = {}) {
  const route = routes.find((entry) => entry.path === '/api/plugin/session-delete')
  assert.ok(route, 'the plugin must register /api/plugin/session-delete')
  assert.deepEqual(route.methods, ['POST'])
  assert.equal(route.requestBody, 'buffered')
  const body = options.force === true ? { workspaceId, force: true } : { workspaceId }
  const response = await route.fetch(
    new Request('http://127.0.0.1/api/plugin/session-delete', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  )
  return { status: response.status, body: await response.json() }
}

// --- 1. deleting a session removes it, its subagent subtree, and its caches ---
{
  const fx = await fixture({ sessions: ['session-main', 'child', 'grandchild', 'session-other'] })
  const { status, body } = await callDelete(fx.routes, 'session-main')
  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.deepEqual([...body.removed].sort(), ['child', 'grandchild', 'session-main'])
  assert.equal(body.archived, true)
  assert.equal(body.forced, false, 'an idle, unloaded session is not a forced delete')
  assert.deepEqual(fx.archived, [{ id: 'session-main', options: { stopActivity: true } }])

  for (const gone of ['session-main', 'child', 'grandchild']) {
    assert.equal(existsSync(join(fx.projectRoot, gone)), false, `${gone} directory must be gone`)
    assert.equal(existsSync(join(fx.projectionRoot, `${gone}.json`)), false, `${gone} cache must be gone`)
  }
  assert.equal(existsSync(join(fx.projectRoot, 'session-other')), true, 'unrelated sessions stay')
  await rm(fx.home, { recursive: true, force: true })
}

// --- 2. a session loaded in the process but idle asks for a forced delete ---
{
  const fx = await fixture({ sessions: ['session-main'], liveIds: ['session-main'] })
  const refused = await callDelete(fx.routes, 'session-main')
  assert.equal(refused.body.ok, false)
  assert.equal(refused.body.error.code, 'session-open')
  assert.equal(refused.body.idle, true, 'the refusal must say the session is merely loaded')
  assert.equal(existsSync(join(fx.projectRoot, 'session-main')), true)
  assert.deepEqual(fx.archived, [], 'a refused delete must not archive')

  const forced = await callDelete(fx.routes, 'session-main', { force: true })
  assert.equal(forced.body.ok, true)
  assert.equal(forced.body.forced, true)
  assert.deepEqual(forced.body.removed, ['session-main'])
  assert.equal(existsSync(join(fx.projectRoot, 'session-main')), false)
  await rm(fx.home, { recursive: true, force: true })
}

// --- 3. running work is refused even with force ---
{
  const fx = await fixture({ sessions: ['session-main'], busyIds: ['session-main'] })
  for (const force of [false, true]) {
    const { body } = await callDelete(fx.routes, 'session-main', { force })
    assert.equal(body.ok, false, `force=${String(force)} must still refuse running work`)
    assert.equal(body.error.code, 'session-busy')
    assert.deepEqual(body.kinds, ['turn'])
  }
  assert.equal(existsSync(join(fx.projectRoot, 'session-main')), true)
  assert.deepEqual(fx.archived, [], 'a busy session must not be archived or touched')
  await rm(fx.home, { recursive: true, force: true })
}

// --- 4. a loaded subagent session needs the same explicit force ---
{
  const fx = await fixture({ sessions: ['session-main', 'child'], liveIds: ['child'] })
  const refused = await callDelete(fx.routes, 'session-main')
  assert.equal(refused.body.ok, false)
  assert.equal(refused.body.error.code, 'child-open')

  const forced = await callDelete(fx.routes, 'session-main', { force: true })
  assert.equal(forced.body.ok, true)
  assert.equal(forced.body.forced, true)
  assert.deepEqual([...forced.body.removed].sort(), ['child', 'session-main'])
  await rm(fx.home, { recursive: true, force: true })
}

// --- 5. an unknown session id is a business refusal, not a crash ---
{
  const fx = await fixture({ sessions: ['session-main'] })
  const { body } = await callDelete(fx.routes, 'session-ghost')
  assert.equal(body.ok, false)
  assert.equal(body.error.code, 'session-missing')
  await rm(fx.home, { recursive: true, force: true })
}

// --- 6. path-traversal ids never reach the filesystem ---
{
  const fx = await fixture({ sessions: ['session-main'] })
  for (const bad of ['../etc', 'a/b', '', '~x']) {
    const { status, body } = await callDelete(fx.routes, bad)
    assert.equal(status, 400)
    assert.equal(body.error.code, 'bad-session-id')
  }
  await rm(fx.home, { recursive: true, force: true })
}

// --- 7. deleting an already-deleted session reports the missing state ---
{
  const fx = await fixture({ sessions: ['session-main'] })
  await callDelete(fx.routes, 'session-main')
  const again = await callDelete(fx.routes, 'session-main')
  assert.equal(again.body.error.code, 'session-missing')
  await rm(fx.home, { recursive: true, force: true })
}

// --- 8. deleting a workspace subtree removes nested workspaces and every session under it ---
{
  const fx = await fixture({
    sessions: [
      'session-main',
      'kid-main',
      'session-child-ws',
      'kid-child',
      'session-grand-ws',
      'session-ungrouped',
      'session-sibling',
      'session-other',
    ],
    parents: { 'kid-main': 'session-main', 'kid-child': 'session-child-ws' },
    cwds: {
      'session-main': '/projects/alpha',
      'kid-main': '/projects/alpha',
      'session-child-ws': '/projects/alpha/packages/app',
      'kid-child': '/projects/alpha/packages/app',
      'session-grand-ws': '/projects/alpha/packages/app/nested',
      'session-ungrouped': '/projects/alpha/scratch',
      'session-sibling': '/projects/alpha-other',
      'session-other': '/elsewhere',
    },
    workspaces: [
      { id: 'ws-root', path: '/projects/alpha', title: 'alpha', sessionIds: ['session-main'] },
      { id: 'ws-child', path: '/projects/alpha/packages/app', title: 'app', sessionIds: ['session-child-ws'] },
      { id: 'ws-grand', path: '/projects/alpha/packages/app/nested', title: 'nested', sessionIds: ['session-grand-ws'] },
      { id: 'ws-sibling', path: '/projects/alpha-other', title: 'alpha-other', sessionIds: ['session-sibling'] },
      { id: 'ws-other', path: '/elsewhere', title: 'elsewhere', sessionIds: ['session-other'] },
    ],
  })
  const { status, body } = await callWorkspaceDelete(fx.routes, 'ws-root')
  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.deepEqual([...body.removedWorkspaces].sort(), ['ws-child', 'ws-grand', 'ws-root'])
  assert.deepEqual(
    [...body.removed].sort(),
    ['kid-child', 'kid-main', 'session-child-ws', 'session-grand-ws', 'session-main', 'session-ungrouped'],
    'subtree workspaces, their sessions, subagents and cwd-under-tree leftovers are all removed',
  )
  assert.equal(body.subagentCount, 2)
  assert.equal(body.archived, true)
  assert.equal(body.forced, false)
  assert.deepEqual([...fx.deletedWorkspaces].sort(), ['ws-child', 'ws-grand', 'ws-root'])
  assert.deepEqual([...fx.workspaceRows.map((row) => row.id)].sort(), ['ws-other', 'ws-sibling'])
  assert.deepEqual(
    [...fx.archived.map((entry) => entry.id)].sort(),
    ['session-child-ws', 'session-grand-ws', 'session-main', 'session-ungrouped'],
    'top-level rows are archived; subagent sessions are only removed as files',
  )
  for (const id of body.removed) {
    assert.equal(existsSync(join(fx.projectRoot, id)), false, `${id} directory must be gone`)
    assert.equal(existsSync(join(fx.projectionRoot, `${id}.json`)), false, `${id} cache must be gone`)
  }
  for (const kept of ['session-sibling', 'session-other']) {
    assert.equal(existsSync(join(fx.projectRoot, kept)), true, `${kept} is outside the subtree and stays`)
  }
  await rm(fx.home, { recursive: true, force: true })
}

// --- 9. running work anywhere in the subtree refuses the whole operation, even with force ---
{
  const fx = await fixture({
    sessions: ['session-main', 'session-cws'],
    cwds: { 'session-main': '/projects/root', 'session-cws': '/projects/root/app' },
    busyIds: ['session-cws'],
    workspaces: [
      { id: 'ws-root', path: '/projects/root', sessionIds: ['session-main'] },
      { id: 'ws-child', path: '/projects/root/app', sessionIds: ['session-cws'] },
    ],
  })
  for (const force of [false, true]) {
    const { status, body } = await callWorkspaceDelete(fx.routes, 'ws-root', { force })
    assert.equal(status, 200)
    assert.equal(body.ok, false, `force=${String(force)} must still refuse running work`)
    assert.equal(body.error.code, 'sessions-busy')
    assert.deepEqual(body.kinds, ['turn'])
    assert.equal(body.busy.length, 1)
    assert.equal(body.busy[0].sessionId, 'session-cws')
  }
  assert.equal(fx.workspaceRows.length, 2, 'a refused delete must not touch workspaces')
  assert.equal(fx.archived.length, 0, 'a busy subtree must not be archived')
  for (const id of ['session-main', 'session-cws']) {
    assert.equal(existsSync(join(fx.projectRoot, id)), true, `${id} stays on disk`)
  }
  await rm(fx.home, { recursive: true, force: true })
}

// --- 10. loaded-but-idle sessions in the subtree require the explicit forced step ---
{
  const fx = await fixture({
    sessions: ['session-main', 'session-cws'],
    cwds: { 'session-main': '/projects/root', 'session-cws': '/projects/root/app' },
    liveIds: ['session-cws'],
    workspaces: [
      { id: 'ws-root', path: '/projects/root', sessionIds: ['session-main'] },
      { id: 'ws-child', path: '/projects/root/app', sessionIds: ['session-cws'] },
    ],
  })
  const refused = await callWorkspaceDelete(fx.routes, 'ws-root')
  assert.equal(refused.body.ok, false)
  assert.equal(refused.body.error.code, 'workspace-open')
  assert.equal(refused.body.idle, true)
  assert.equal(refused.body.live, true)
  assert.equal(refused.body.openCount, 1)
  assert.equal(fx.workspaceRows.length, 2, 'nothing is removed without force')
  assert.equal(fx.archived.length, 0, 'nothing is archived without force')
  assert.equal(existsSync(join(fx.projectRoot, 'session-cws')), true)

  const forced = await callWorkspaceDelete(fx.routes, 'ws-root', { force: true })
  assert.equal(forced.body.ok, true)
  assert.equal(forced.body.forced, true)
  assert.deepEqual([...forced.body.removedWorkspaces].sort(), ['ws-child', 'ws-root'])
  assert.deepEqual([...forced.body.removed].sort(), ['session-cws', 'session-main'])
  assert.equal(fx.workspaceRows.length, 0)
  for (const id of ['session-main', 'session-cws']) {
    assert.equal(existsSync(join(fx.projectRoot, id)), false)
  }
  await rm(fx.home, { recursive: true, force: true })
}

// --- 11. unknown / malformed workspace ids are handled without touching disk ---
{
  const fx = await fixture({ sessions: ['session-main'], workspaces: [{ id: 'ws-root', path: '/projects/root', sessionIds: [] }] })
  const missing = await callWorkspaceDelete(fx.routes, 'ws-ghost')
  assert.equal(missing.body.ok, false)
  assert.equal(missing.body.error.code, 'workspace-missing')
  for (const bad of ['../etc', 'a/b', '', '~x']) {
    const { status, body } = await callWorkspaceDelete(fx.routes, bad)
    assert.equal(status, 400)
    assert.equal(body.error.code, 'bad-workspace-id')
  }
  assert.equal(fx.workspaceRows.length, 1, 'malformed / missing ids never mutate the registry')
  await rm(fx.home, { recursive: true, force: true })
}

// --- 12. an empty workspace subtree is still removed, reporting zero sessions ---
{
  const fx = await fixture({
    sessions: ['session-other'],
    cwds: { 'session-other': '/elsewhere' },
    workspaces: [
      { id: 'ws-empty', path: '/projects/empty', sessionIds: [] },
      { id: 'ws-other', path: '/elsewhere', sessionIds: ['session-other'] },
    ],
  })
  const { status, body } = await callWorkspaceDelete(fx.routes, 'ws-empty')
  assert.equal(status, 200)
  assert.equal(body.ok, true)
  assert.deepEqual(body.removedWorkspaces, ['ws-empty'])
  assert.deepEqual(body.removed, [])
  assert.equal(body.subagentCount, 0)
  assert.deepEqual(fx.workspaceRows.map((row) => row.id), ['ws-other'])
  assert.equal(existsSync(join(fx.projectRoot, 'session-other')), true)
  await rm(fx.home, { recursive: true, force: true })
}

console.log('host tests: 12 scenarios passed')
