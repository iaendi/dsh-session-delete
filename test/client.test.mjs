/**
 * Browser-half tests for `@local/dsh-session-delete`.
 *
 * The real React lives in the Web shell's browser module table, so this test
 * supplies a minimal React stub and a fake module loader. It proves that the
 * delete row and the dialog register with the locale seat, that the zh
 * dictionary drives the label (the Harness preference, not the OS language),
 * and that a session the host reports as merely loaded turns into the
 * forced-delete step.
 *
 * Run with `node test/client.test.mjs`.
 */

import assert from 'node:assert/strict'

/** Minimal React surface the plugin uses. */
function createReactStub() {
  return {
    createElement(type, props, ...children) {
      return {
        type,
        props: { ...(props ?? {}), children: children.length <= 1 ? children[0] : children },
      }
    },
    Fragment: 'Fragment',
    useRef(initial) {
      return { current: initial }
    },
    useState(initial) {
      return [initial, () => {}]
    },
    useEffect() {},
    useSyncExternalStore(_subscribe, getSnapshot) {
      return getSnapshot()
    },
  }
}

/** Collect the text content of a stub element tree. */
function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  return textOf(node.props?.children)
}

/** Depth-first search for the first element matching a predicate. */
function find(node, predicate) {
  if (node === null || node === undefined || typeof node !== 'object') return undefined
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, predicate)
      if (hit !== undefined) return hit
    }
    return undefined
  }
  if (predicate(node)) return node
  return find(node.props?.children, predicate)
}

/** The role="menuitem" button whose label matches `label`. */
function menuItem(node, label) {
  return find(
    node,
    (element) =>
      element.type === 'button' &&
      element.props?.role === 'menuitem' &&
      textOf(element).includes(label),
  )
}

/** Locale `t` built the way the Client locale service resolves a namespace. */
function makeT(dict) {
  return (key, params) => {
    const template = dict[key] ?? key
    if (params === undefined) return template
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      name in params ? String(params[name]) : match,
    )
  }
}

/** Fake browser globals for module evaluation and `apply`. */
const created = []
globalThis.window = {
  __ModuleLoader__: { load: (definition) => created.push(definition) },
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (handle) => clearTimeout(handle),
}
globalThis.document = {
  querySelector: () => null,
  createElement: () => ({ dataset: {}, textContent: '', remove() {} }),
  head: { appendChild() {} },
  body: undefined,
}

await import('../client.js')

assert.equal(created.length, 1, 'client.js must register exactly one module')
const [definition] = created
assert.equal(definition.id, '@local/dsh-session-delete')

const React = createReactStub()
const module = definition.factory(() => React)

assert.deepEqual(module.inject, ['slots', 'sessions', 'locale', 'contextMenus', 'workspaces', 'remoteAccess'])

// --- apply registers dictionaries, the delete row and the dialog ---
const registrations = []
const menuRegistrations = []
let dictionaries
const localeService = {
  register: (ns, dicts) => {
    assert.equal(ns, 'session-delete')
    dictionaries = dicts
    return () => {}
  },
  bind: () => (key, params) => makeT(dictionaries.zh)(key, params),
}
let refreshed = 0
const workspaceItems = [
  { workspaceId: 'ws-root', path: '/projects/alpha', title: 'alpha', sessionIds: ['session-main'] },
  { workspaceId: 'ws-child', path: '/projects/alpha/packages/app', title: 'app', sessionIds: ['session-cws'] },
  { workspaceId: 'ws-grand', path: '/projects/alpha/packages/app/nested', title: 'nested', sessionIds: [] },
  { workspaceId: 'ws-sibling', path: '/projects/alpha-other', title: 'other', sessionIds: [] },
]
let workspaceDeleteAllowed = true
const contextMenusService = {
  register: (input) => {
    menuRegistrations.push(input)
    return () => {}
  },
}
const workspacesService = {
  list: { getSnapshot: () => ({ items: workspaceItems, archivedSessionIds: [], pinnedSessionIds: [] }) },
}
const remoteAccessService = {
  source: (_kind, _id, action) => ({ getSnapshot: () => workspaceDeleteAllowed && action === 'workspace/delete' }),
}
const ctx = {
  locale: localeService,
  get: (name) =>
    name === 'sessions'
      ? {
          refresh: async () => {
            refreshed += 1
          },
        }
      : name === 'locale'
        ? localeService
        : name === 'contextMenus'
          ? contextMenusService
          : name === 'workspaces'
            ? workspacesService
            : name === 'remoteAccess'
              ? remoteAccessService
              : undefined,
  effect(fn) {
    fn()
    return () => {}
  },
  slots: {
    inject(_owner, factory) {
      factory()
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
}

module.apply(ctx)

assert.equal(registrations.length, 2, 'one menu row and one overlay entry')
assert.equal(menuRegistrations.length, 1, 'one workspace context-menu action')
const deleteRow = registrations[0]
const dialog = registrations[1]
const workspaceMenu = menuRegistrations[0]
assert.equal(workspaceMenu.id, 'workspace.deleteAllSessions')
assert.equal(workspaceMenu.target, 'workspace')
assert.equal(workspaceMenu.order, 310)

// --- dictionaries cover both shipped languages, key-for-key ---
const zhKeys = Object.keys(dictionaries.zh).sort()
assert.deepEqual(Object.keys(dictionaries.en).sort(), zhKeys, 'zh and en must stay in sync')
for (const required of [
  'menu',
  'title',
  'desc',
  'note',
  'forceDesc',
  'force',
  'cancel',
  'confirm',
  'busy',
  'failed',
  'close',
  'done',
  'doneChildren',
  'forcedHint',
  'error.session-busy',
  'error.session-open',
  'error.child-open',
  'error.session-missing',
  'error.bad-session-id',
  'error.workspace-open',
  'error.workspace-missing',
  'error.bad-workspace-id',
  'error.sessions-busy',
  'error.partial',
  'error.generic',
  'menu.deleteAll',
  'ws.title',
  'ws.desc',
  'ws.forceDesc',
  'ws.confirm',
  'ws.done',
  'ws.doneChildren',
  'ws.forcedHint',
]) {
  assert.ok(zhKeys.includes(required), `missing dictionary key ${required}`)
}
assert.match(dictionaries.zh.menu, /删除会话/)

// --- registrations: the delete row uses the locale seat ---
assert.equal(deleteRow.options.name, 'sidebar.workspaces.session.menu.item')
assert.equal(deleteRow.options.id, 'delete-session')
assert.equal(deleteRow.options.order, 500)
assert.equal(deleteRow.options.locale, 'session-delete')

assert.equal(dialog.options.name, 'shell.overlay')
assert.equal(dialog.options.locale, 'session-delete')
assert.equal(typeof dialog.options.inject().refreshSessions, 'function')
const refreshSessions = dialog.options.inject().refreshSessions

const t = makeT(dictionaries.zh)
const SESSION_ID = 'session-df51faf3-7018-4624-83d7-b294b0c8b74d'
const SESSION_TITLE = 'MBA课程批量转录2'

// --- the delete row is still Chinese and closes the ... menu ---
let menuClosed = false
const deleteTree = deleteRow.component({
  sessionId: SESSION_ID,
  displayTitle: SESSION_TITLE,
  t,
  useMenuOpenState: () => [
    true,
    (next) => {
      menuClosed = next === false
    },
  ],
})
assert.match(textOf(deleteTree), /删除会话…/)
const deleteButton = menuItem(deleteTree, '删除会话')
deleteButton.props.onClick()
assert.equal(menuClosed, true, 'clicking delete closes the ... menu')

// --- the dialog renders Chinese copy and both actions ---
const dialogTree = dialog.component({ t, refreshSessions })
assert.match(textOf(dialogTree), /永久删除该会话？/)
assert.match(textOf(dialogTree), /MBA课程批量转录2/)
assert.match(textOf(dialogTree), /取消/)
assert.match(textOf(dialogTree), /永久删除/)
assert.equal(dialogTree.props.role, 'dialog')

// --- a session the process still holds escalates to the forced step ---
const bodies = []
globalThis.fetch = async (_url, init) => {
  const body = JSON.parse(init.body)
  bodies.push(body)
  if (body.force !== true) {
    return {
      ok: true,
      json: async () => ({
        ok: false,
        error: { code: 'session-open', message: 'The session is still loaded in this DSH process…' },
        idle: true,
        live: true,
      }),
    }
  }
  return { ok: true, json: async () => ({ ok: true, removed: [SESSION_ID], archived: true, forced: true }) }
}

const confirmButton = find(
  dialogTree,
  (node) => typeof node.props?.className === 'string' && node.props.className.includes('dsh-sd-danger'),
)
await confirmButton.props.onClick()
assert.deepEqual(bodies[0], { sessionId: SESSION_ID }, 'the first attempt must not force')

const forceTree = dialog.component({ t, refreshSessions })
const forceText = textOf(forceTree)
assert.match(forceText, /仍被当前 DSH 进程占用/, 'the forced step explains why')
assert.match(forceText, /强制删除/)
assert.match(forceText, /永久删除该会话？/, 'the dialog keeps its title')

const forceButton = find(
  forceTree,
  (node) =>
    typeof node.props?.className === 'string' &&
    node.props.className.includes('dsh-sd-danger') &&
    textOf(node).includes('强制删除'),
)
assert.ok(forceButton, 'the forced step exposes 强制删除')
await forceButton.props.onClick()
assert.deepEqual(bodies[1], { sessionId: SESSION_ID, force: true }, 'the second attempt forces')
assert.equal(refreshed, 1, 'a successful delete refreshes the session list')

const doneTree = dialog.component({ t, refreshSessions })
const doneText = textOf(doneTree)
assert.match(doneText, /已删除 1 条会话记录/)
assert.match(doneText, /刷新后就会同步/, 'a forced delete mentions the refresh hint')

// --- running work stays an error: no force offer ---
globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({
    ok: false,
    error: { code: 'session-busy', message: 'The session is running work (turn)…' },
    kinds: ['turn'],
  }),
})
dialog.component({ t, refreshSessions }) // re-open through the delete row below
deleteRow.component({
  sessionId: SESSION_ID,
  displayTitle: SESSION_TITLE,
  t,
  useMenuOpenState: () => [true, () => {}],
}).props.children[1].props.onClick()
const busyTree = dialog.component({ t, refreshSessions })
await find(
  busyTree,
  (node) => typeof node.props?.className === 'string' && node.props.className.includes('dsh-sd-danger'),
).props.onClick()
const busyText = textOf(dialog.component({ t, refreshSessions }))
assert.match(busyText, /还有任务在跑（turn）/, 'busy work is localized with its kinds')
assert.doesNotMatch(busyText, /强制删除/, 'running work never offers a forced delete')

// --- without the locale seat the fallback still speaks the same language ---
const fallbackTree = deleteRow.component({
  sessionId: SESSION_ID,
  displayTitle: SESSION_TITLE,
  useMenuOpenState: () => [true, () => {}],
})
assert.match(textOf(fallbackTree), /删除会话/)

// --- a plain successful delete reports the zh count line ---
globalThis.fetch = async () => ({
  ok: true,
  json: async () => ({ ok: true, removed: ['session-abc', 'kid-1', 'kid-2'], archived: true, forced: false }),
})
deleteRow.component({
  sessionId: 'session-abc',
  displayTitle: 'x',
  t,
  useMenuOpenState: () => [true, () => {}],
}).props.children[1].props.onClick()
const plainTree = dialog.component({ t, refreshSessions })
await find(
  plainTree,
  (node) => typeof node.props?.className === 'string' && node.props.className.includes('dsh-sd-danger'),
).props.onClick()
assert.match(textOf(dialog.component({ t, refreshSessions })), /已删除 3 条会话记录，其中 2 条是子代理会话/)

// --- workspace action: menu row, subtree count, confirmation and forced step ---
{
  const denied = workspaceMenu.resolve({ workspaceId: 'ws-root', displayTitle: 'APP开发' })
  assert.equal(denied.length, 1)
  assert.equal(denied[0].label, '删除全部会话…')
  assert.equal(denied[0].danger, true)
  assert.equal(denied[0].id, 'deleteAllSessions')
  workspaceDeleteAllowed = false
  assert.deepEqual(workspaceMenu.resolve({ workspaceId: 'ws-root', displayTitle: 'APP开发' }), [])
  workspaceDeleteAllowed = true
  assert.deepEqual(workspaceMenu.resolve({ workspaceId: 'ws-ghost', displayTitle: 'ghost' }), [])

  denied[0].run()
  const wsTree = dialog.component({ t, refreshSessions })
  const wsText = textOf(wsTree)
  assert.match(wsText, /删除全部会话？/)
  assert.match(wsText, /APP开发/)
  assert.match(wsText, /共 3 个/, 'the subtree count includes the target and both nested workspaces, not the sibling')
  assert.match(wsText, /全部删除/)
  assert.match(wsText, /文件夹会保留/)

  const wsBodies = []
  globalThis.fetch = async (_url, init) => {
    const body = JSON.parse(init.body)
    wsBodies.push(body)
    if (body.force !== true) {
      return {
        ok: true,
        json: async () => ({
          ok: false,
          error: { code: 'workspace-open', message: 'Some sessions are still loaded…' },
          idle: true,
          live: true,
          openCount: 2,
        }),
      }
    }
    return {
      ok: true,
      json: async () => ({
        ok: true,
        removedWorkspaces: ['ws-root', 'ws-child', 'ws-grand'],
        removed: ['session-main', 'kid-main', 'session-cws'],
        subagentCount: 1,
        archived: true,
        forced: true,
      }),
    }
  }
  const wsConfirm = find(
    wsTree,
    (node) => typeof node.props?.className === 'string' && node.props.className.includes('dsh-sd-danger'),
  )
  await wsConfirm.props.onClick()
  assert.deepEqual(wsBodies[0], { workspaceId: 'ws-root' }, 'the first workspace attempt must not force')

  const wsForceTree = dialog.component({ t, refreshSessions })
  const wsForceText = textOf(wsForceTree)
  assert.match(wsForceText, /部分会话仍被当前 DSH 进程占用/)
  assert.match(wsForceText, /强制删除/)
  const wsForceButton = find(
    wsForceTree,
    (node) =>
      typeof node.props?.className === 'string' &&
      node.props.className.includes('dsh-sd-danger') &&
      textOf(node).includes('强制删除'),
  )
  assert.ok(wsForceButton, 'the workspace forced step exposes 强制删除')
  await wsForceButton.props.onClick()
  assert.deepEqual(wsBodies[1], { workspaceId: 'ws-root', force: true }, 'the second workspace attempt forces')
  const wsDoneText = textOf(dialog.component({ t, refreshSessions }))
  assert.match(wsDoneText, /已删除 3 个工作区、3 条会话记录，其中 1 条是子代理会话/)
  assert.match(wsDoneText, /部分会话当时仍被进程占用/)

  // running work in the subtree never offers the forced step
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({
      ok: false,
      error: { code: 'sessions-busy', message: '2 session(s) … running work (turn)' },
      kinds: ['turn'],
      busy: [
        { sessionId: 'a', kinds: ['turn'] },
        { sessionId: 'b', kinds: ['turn'] },
      ],
    }),
  })
  workspaceMenu.resolve({ workspaceId: 'ws-root', displayTitle: 'APP开发' })[0].run()
  const wsBusyTree = dialog.component({ t, refreshSessions })
  await find(
    wsBusyTree,
    (node) => typeof node.props?.className === 'string' && node.props.className.includes('dsh-sd-danger'),
  ).props.onClick()
  const wsBusyText = textOf(dialog.component({ t, refreshSessions }))
  assert.match(wsBusyText, /还有 2 个会话的任务在跑（turn）/)
  assert.doesNotMatch(wsBusyText, /强制删除/, 'running subtree work never offers a forced delete')
}

console.log('client tests: passed')
