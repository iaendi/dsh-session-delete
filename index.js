/**
 * Host half of `@local/dsh-session-delete`.
 *
 * The Harness ships archive only: the sidebar menu never removes a session
 * from disk, and the registry has no "forget a session" operation. This plugin
 * adds one guarded operation over the host's own services plus a tiny `fetch`
 * endpoint on the authenticated `/api` carrier, so the browser half can ask
 * for a real deletion:
 *
 * 1. refuse a session with running work — the same `workspace/session-activity`
 *    waterfall the shipped archive dialog consults (turn, subagent, job,
 *    schedule); a session that is merely still loaded in the process is
 *    reported back as `session-open` and deletable on an explicit `force`,
 *    which is how junk sessions retained by other features get cleaned up;
 * 2. archive it through the Workspace registry — the official durable write —
 *    so the row leaves the sidebar immediately;
 * 3. remove the session directory (and every subagent session beneath it) and
 *    its projection-cache record.
 *
 * Deliberately no `workspace.json` surgery while the process runs: the registry
 * owns that document, and a stale session id in it is harmless — the registry
 * filters membership by the persisted header index on the next start, and the
 * client list is rebuilt from session persistence anyway.
 *
 * Zero package imports: the plugin is loaded from a profile node_modules
 * symlink whose real path lives outside the profile, so only node builtins and
 * injected Cordis services are guaranteed to resolve.
 *
 * @module
 */

import { existsSync } from 'node:fs'
import { readdir, realpath, rm } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'

/** Cordis plugin name. */
export const name = 'session-delete'

/** Services required before the endpoint can answer. */
export const inject = ['connection', 'sessionPersistence', 'workspaceRegistry']

/** Exact `/api` path the browser half posts to; registered as a shared Fetch route. */
const ENDPOINT = '/api/plugin/session-delete'

/**
 * Unauthenticated liveness probe (`GET /plugin/session-delete`). It exposes no
 * session data and exists so a profile reload can be confirmed without the
 * Web page: 200 means the Host half is composed and active.
 */
const STATUS_ROUTE = '/plugin/session-delete'

/**
 * Session ids are used as a path segment, so only the characters the
 * persistence layer leaves unescaped are accepted. Harness ids are
 * `session-<uuid>` (top-level) or `<uuid>` (subagent), both covered.
 */
const SAFE_SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,180}$/

/** Resolve the Harness home the same way the shipped plugins do. */
function resolveHome() {
  const configured = process.env.DSH_HOME
  return configured !== undefined && configured.length > 0 ? configured : join(homedir(), '.dsh')
}

/** One JSON response; never cached, never sniffed. */
function json(status, payload) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  })
}

/** A business failure the dialog renders verbatim. */
function fail(code, message, extra = {}) {
  return json(200, { ok: false, error: { code, message }, ...extra })
}

/**
 * Locate one session directory. Project grouping depends on the recorded
 * `cwd`, so the scan walks every project directory instead of re-deriving the
 * persistence layer's path escaping.
 *
 * @param root - `<home>/sessions`.
 * @param id - a validated session id.
 * @returns the directory path, or undefined when the session was never
 *   materialized (a created-but-unwritten session) or was already deleted.
 */
async function findSessionDir(root, id) {
  if (!existsSync(root)) return undefined
  let entries
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch {
    return undefined
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const candidate = join(root, entry.name, id)
    if (existsSync(candidate)) return candidate
  }
  return undefined
}

/**
 * Every session directory under `sessionsRoot`, keyed by session id. One walk
 * for a bulk workspace deletion is much cheaper than probing every project
 * directory per session.
 *
 * @param root - `<home>/sessions`.
 * @returns a map from session id to its directory path.
 */
async function collectSessionDirs(root) {
  const dirs = new Map()
  if (!existsSync(root)) return dirs
  let projects
  try {
    projects = await readdir(root, { withFileTypes: true })
  } catch {
    return dirs
  }
  for (const project of projects) {
    if (!project.isDirectory()) continue
    const projectDir = join(root, project.name)
    let entries
    try {
      entries = await readdir(projectDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      if (entry.isDirectory()) dirs.set(entry.name, join(projectDir, entry.name))
    }
  }
  return dirs
}

/**
 * Normalize one directory spelling for containment checks: Windows
 * separators become `/` and trailing slashes are dropped. Mirrors the
 * sidebar's own `folderPath` so plugin nesting matches the workspace tree.
 *
 * @param path - a workspace or session directory path.
 * @returns the normalized spelling.
 */
function folderPath(path) {
  return (/^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\') ? path.replaceAll('\\', '/') : path).replace(/\/+$/, '')
}

/** Whether `path` names the same directory as `root` or lives inside it. */
function sameOrDescendantPath(path, root) {
  const child = folderPath(path)
  const base = folderPath(root)
  if (base === '') return child.startsWith('/')
  return child === base || child.startsWith(`${base}/`)
}

/** Whether `path` lives strictly inside `root` (not `root` itself). */
function isDescendantPath(path, root) {
  const child = folderPath(path)
  const base = folderPath(root)
  if (child === base) return false
  if (base === '') return child.startsWith('/')
  return child.startsWith(`${base}/`)
}

/**
 * The workspace subtree rooted at `rootId`: the target plus every registered
 * workspace whose canonical path is nested inside the target's directory.
 * Ordering is deepest first with the target last, so the tree collapses
 * bottom-up and the target disappears only once its children are gone.
 *
 * @param workspaces - every registered workspace (`id`, `path`, `sessionIds`).
 * @param rootId - the workspace the user acted on.
 * @returns the subtree, or an empty array when the target is unknown.
 */
function workspaceSubtree(workspaces, rootId) {
  const root = workspaces.find((workspace) => workspace.id === rootId)
  if (root === undefined) return []
  const members = workspaces.filter(
    (workspace) => workspace.id === rootId || isDescendantPath(workspace.path, root.path),
  )
  return members.sort((a, b) => {
    if (a.id === rootId) return 1
    if (b.id === rootId) return -1
    return folderPath(b.path).length - folderPath(a.path).length
  })
}

/**
 * Every session id to delete: the target followed by its subagent descendants
 * (a subagent header names its parent in `parentSession`, which may itself be
 * a subagent session, so this is a transitive walk).
 *
 * @param root - the target session id.
 * @param headers - every persisted session header.
 * @returns the closure in breadth-first order, root first.
 */
function deletionClosure(root, headers) {
  const children = new Map()
  for (const header of headers) {
    const parent = header.parentSession
    if (typeof parent !== 'string') continue
    const list = children.get(parent)
    if (list === undefined) children.set(parent, [header.id])
    else list.push(header.id)
  }
  const ordered = []
  const seen = new Set()
  const queue = [root]
  while (queue.length > 0) {
    const id = queue.shift()
    if (seen.has(id)) continue
    seen.add(id)
    ordered.push(id)
    for (const child of children.get(id) ?? []) if (!seen.has(child)) queue.push(child)
  }
  return ordered
}

/**
 * Register the deletion endpoint.
 *
 * @param ctx - the host plugin context.
 */
export function apply(ctx) {
  const home = resolveHome()
  const sessionsRoot = join(home, 'sessions')
  const projectionRoot = join(home, 'storages', 'session_projcache', 'sessions')

  /**
   * Answer one deletion request.
   *
   * @param request - the authenticated fetch request carrying `{ sessionId }`.
   * @returns the JSON outcome; business refusals keep status 200 with `ok: false`.
   */
  const handle = async (request) => {
    let body
    try {
      body = await request.json()
    } catch {
      return json(400, { ok: false, error: { code: 'bad-request', message: 'invalid JSON body' } })
    }
    if (body !== null && typeof body === 'object' && 'workspaceId' in body) {
      return await handleWorkspaceDelete(body)
    }
    const sessionId = body?.sessionId
    if (typeof sessionId !== 'string' || !SAFE_SESSION_ID.test(sessionId)) {
      return json(400, { ok: false, error: { code: 'bad-session-id', message: 'invalid session id' } })
    }
    const force = body?.force === true

    const sessions = ctx.get('sessions')
    const isLive = (id) => sessions?.get?.(id) !== undefined

    /**
     * What the Harness itself considers running work for this session: the same
     * waterfall the shipped archive dialog consults (`turn`, `subagent`, `job`,
     * `schedule`). A session merely loaded in the process reports nothing, so
     * "still held open by the app" and "actually working" stay distinguishable.
     */
    let activity = []
    try {
      activity = await ctx.waterfall('workspace/session-activity', { sessionId }, () => Promise.resolve([]))
    } catch (error) {
      ctx.logger?.warn?.(`session-delete: activity probe failed for ${sessionId}: ${String(error)}`)
    }
    if (activity.length > 0) {
      const kinds = [...new Set(activity.map((entry) => entry.kind))]
      return fail(
        'session-busy',
        `The session is running work (${kinds.join(', ')}); stop it before deleting the session.`,
        { kinds },
      )
    }

    if (isLive(sessionId) && !force) {
      return fail(
        'session-open',
        'The session is still loaded in this DSH process (an open conversation or a retained agent). Nothing is running; confirm a forced delete to remove it anyway.',
        { idle: true, live: true },
      )
    }

    let headers
    try {
      headers = (await ctx.sessionPersistence.list()).map((snapshot) => snapshot.header)
    } catch (error) {
      ctx.logger?.warn?.(`session-delete: cannot list sessions: ${String(error)}`)
      return json(500, { ok: false, error: { code: 'list-failed', message: String(error) } })
    }

    if (!headers.some((header) => header.id === sessionId)) {
      return fail('session-missing', 'Session persistence holds no such session; it may already be gone.')
    }

    const closure = deletionClosure(sessionId, headers)
    const liveChild = closure.find((id) => id !== sessionId && isLive(id))
    if (liveChild !== undefined && !force) {
      return fail(
        'child-open',
        'A subagent session of this conversation is still loaded in this DSH process; confirm a forced delete to remove the subtree anyway.',
        { idle: true, live: true },
      )
    }
    const forced = force && (isLive(sessionId) || liveChild !== undefined)

    // Hide the row through the official durable path before the files vanish,
    // so the sidebar does not keep rendering a session whose log is gone.
    let archived = false
    try {
      await ctx.workspaceRegistry.archiveSession(sessionId, { stopActivity: true })
      archived = true
    } catch (error) {
      ctx.logger?.warn?.(`session-delete: archive of ${sessionId} failed, continuing: ${String(error)}`)
    }

    const removed = []
    const failures = []
    for (const id of closure) {
      const dir = await findSessionDir(sessionsRoot, id)
      if (dir !== undefined) {
        try {
          await rm(dir, { recursive: true, force: true })
          removed.push(id)
        } catch (error) {
          failures.push({ sessionId: id, message: String(error) })
        }
      }
      try {
        await rm(join(projectionRoot, `${id}.json`), { force: true })
      } catch (error) {
        ctx.logger?.warn?.(`session-delete: projection cache of ${id} not removed: ${String(error)}`)
      }
    }

    if (failures.length > 0) {
      return json(200, {
        ok: false,
        error: {
          code: 'partial',
          message: `Removed ${String(removed.length)} of ${String(closure.length)} session records.`,
        },
        removed,
        archived,
        forced,
        failures,
      })
    }
    return json(200, { ok: true, removed, archived, forced })
  }

  /**
   * Plan one whole-subtree deletion: the workspace hierarchy plus every
   * session it accounts for. Session scope is the union of:
   * - every `sessionIds` member of the target and its descendant workspaces;
   * - every persisted session whose cwd lives inside one of those workspace
   *   directories (legacy / leftover rows not attached to any workspace —
   *   otherwise they would survive under "未分组" and the action would not
   *   have deleted "all sessions" of the tree);
   * - every transitive subagent session (`parentSession`) of the above.
   *
   * @param workspaceId - the target workspace id.
   * @returns the plan, or undefined when the workspace is unknown.
   */
  const planWorkspaceDeletion = async (workspaceId) => {
    const workspaces = ctx.workspaceRegistry.list()
    const subtree = workspaceSubtree(workspaces, workspaceId)
    if (subtree.length === 0) return undefined

    const headers = (await ctx.sessionPersistence.list()).map((snapshot) => snapshot.header)
    const headerById = new Map(headers.map((header) => [header.id, header]))

    const seeds = new Set()
    for (const workspace of subtree) {
      for (const id of workspace.sessionIds) {
        if (typeof id === 'string' && SAFE_SESSION_ID.test(id)) seeds.add(id)
      }
    }
    const cwdCache = new Map()
    for (const header of headers) {
      if (seeds.has(header.id)) continue
      if (typeof header.cwd !== 'string' || header.cwd.length === 0) continue
      let cwd = cwdCache.get(header.cwd)
      if (cwd === undefined) {
        // Workspace paths are stored canonicalized; canonicalize the session
        // cwd too so a symlinked spelling still matches. Vanished directories
        // fall back to their recorded spelling.
        cwd = await realpath(header.cwd).catch(() => header.cwd)
        cwdCache.set(header.cwd, cwd)
      }
      if (subtree.some((workspace) => sameOrDescendantPath(cwd, workspace.path))) seeds.add(header.id)
    }

    const children = new Map()
    for (const header of headers) {
      const parent = header.parentSession
      if (typeof parent !== 'string') continue
      if (typeof header.id !== 'string' || !SAFE_SESSION_ID.test(header.id)) continue
      const list = children.get(parent)
      if (list === undefined) children.set(parent, [header.id])
      else list.push(header.id)
    }
    const sessionIds = []
    const seen = new Set()
    const queue = [...seeds]
    while (queue.length > 0) {
      const id = queue.shift()
      if (seen.has(id)) continue
      seen.add(id)
      sessionIds.push(id)
      for (const child of children.get(id) ?? []) if (!seen.has(child)) queue.push(child)
    }
    return { workspaces: subtree, headerById, sessionIds }
  }

  /**
   * Answer one whole-workspace-subtree deletion request (`{ workspaceId, force? }`).
   * Same state ladder as a single session: running work anywhere refuses the
   * whole operation even with force; merely loaded-but-idle sessions require
   * the explicit forced second step; nothing is mutated until all checks pass.
   *
   * @param body - the parsed request body.
   * @returns the JSON outcome.
   */
  const handleWorkspaceDelete = async (body) => {
    const workspaceId = body?.workspaceId
    if (typeof workspaceId !== 'string' || !SAFE_SESSION_ID.test(workspaceId)) {
      return json(400, { ok: false, error: { code: 'bad-workspace-id', message: 'invalid workspace id' } })
    }
    const force = body?.force === true

    let plan
    try {
      plan = await planWorkspaceDeletion(workspaceId)
    } catch (error) {
      ctx.logger?.warn?.(`session-delete: cannot plan workspace ${workspaceId}: ${String(error)}`)
      return json(500, { ok: false, error: { code: 'list-failed', message: String(error) } })
    }
    if (plan === undefined) {
      return fail('workspace-missing', 'The workspace registry holds no such workspace; it may already be gone.')
    }

    const sessions = ctx.get('sessions')
    const isLive = (id) => sessions?.get?.(id) !== undefined

    const busy = []
    for (const id of plan.sessionIds) {
      let activity = []
      try {
        activity = await ctx.waterfall('workspace/session-activity', { sessionId: id }, () => Promise.resolve([]))
      } catch (error) {
        ctx.logger?.warn?.(`session-delete: activity probe failed for ${id}: ${String(error)}`)
      }
      if (activity.length > 0) {
        busy.push({ sessionId: id, kinds: [...new Set(activity.map((entry) => entry.kind))] })
      }
    }
    if (busy.length > 0) {
      const kinds = [...new Set(busy.flatMap((entry) => entry.kinds))]
      return fail(
        'sessions-busy',
        `${String(busy.length)} session(s) in this workspace subtree are running work (${kinds.join(', ')}); stop it before deleting.`,
        { kinds, busy },
      )
    }

    const openIds = plan.sessionIds.filter((id) => isLive(id))
    if (openIds.length > 0 && !force) {
      return fail(
        'workspace-open',
        'Some sessions in this workspace subtree are still loaded in this DSH process. Nothing is running; confirm a forced delete to remove the subtree anyway.',
        { idle: true, live: true, openCount: openIds.length },
      )
    }
    const forced = force && openIds.length > 0

    // Hide the top-level rows through the official durable path first, like
    // the single-session flow. Subagent sessions are not sidebar rows and are
    // removed only through the file deletion below.
    let archived = true
    for (const id of plan.sessionIds) {
      if (typeof plan.headerById.get(id)?.parentSession === 'string') continue
      try {
        await ctx.workspaceRegistry.archiveSession(id, { stopActivity: true })
      } catch (error) {
        archived = false
        ctx.logger?.warn?.(`session-delete: archive of ${id} failed, continuing: ${String(error)}`)
      }
    }

    const dirs = await collectSessionDirs(sessionsRoot)
    const removed = []
    const failures = []
    for (const id of plan.sessionIds) {
      const dir = dirs.get(id)
      if (dir !== undefined) {
        try {
          await rm(dir, { recursive: true, force: true })
          removed.push(id)
        } catch (error) {
          failures.push({ sessionId: id, message: String(error) })
        }
      }
      try {
        await rm(join(projectionRoot, `${id}.json`), { force: true })
      } catch (error) {
        ctx.logger?.warn?.(`session-delete: projection cache of ${id} not removed: ${String(error)}`)
      }
    }

    const removedWorkspaces = []
    const workspaceFailures = []
    for (const workspace of plan.workspaces) {
      try {
        const deleted = await ctx.workspaceRegistry.delete(workspace.id)
        if (deleted === true) removedWorkspaces.push(workspace.id)
      } catch (error) {
        workspaceFailures.push({ workspaceId: workspace.id, message: String(error) })
      }
    }

    const subagentCount = removed.filter(
      (id) => typeof plan.headerById.get(id)?.parentSession === 'string',
    ).length

    if (failures.length > 0 || workspaceFailures.length > 0) {
      return json(200, {
        ok: false,
        error: {
          code: 'partial',
          message: `Removed ${String(removedWorkspaces.length)} of ${String(plan.workspaces.length)} workspaces and ${String(removed.length)} of ${String(plan.sessionIds.length)} session records.`,
        },
        removedWorkspaces,
        removed,
        subagentCount,
        archived,
        forced,
        failures,
        workspaceFailures,
      })
    }
    return json(200, { ok: true, removedWorkspaces, removed, subagentCount, archived, forced })
  }

  ctx.effect(() => {
    // 0.3.0's HTTP bridge only buffers a body when the exact route declares it;
    // without requestBody the POST body is dropped and request.json() fails.
    const dispose = ctx.connection.fetch.register({
      path: ENDPOINT,
      methods: ['POST'],
      requestBody: 'buffered',
      fetch: handle,
    })
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, 'session-delete: /api Fetch route')

  ctx.effect(() => {
    const web = ctx.get('webServer')
    if (web === undefined) return undefined
    const dispose = web.register({
      kind: 'exact',
      path: STATUS_ROUTE,
      // 0.3.0 WebServer routes default to `auth: 'required'`; the probe is public.
      auth: 'anonymous',
      handler: (request, response) => {
        const body = JSON.stringify({ plugin: name, version: '0.3.0' })
        response.writeHead(200, {
          'content-type': 'application/json; charset=utf-8',
          'cache-control': 'no-store',
          'content-length': String(Buffer.byteLength(body)),
        })
        response.end(request.method === 'HEAD' ? undefined : body)
      },
    })
    return () => {
      if (typeof dispose === 'function') dispose()
    }
  }, 'session-delete: status probe')
}
