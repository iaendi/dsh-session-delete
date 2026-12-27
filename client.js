/**
 * Browser half of `@local/dsh-session-delete`: one sidebar session-menu row
 * (permanently delete the session), one workspace-menu row (delete the
 * workspace subtree together with all of its sessions) plus the confirmation
 * dialog that posts to the host's `/api/plugin/session-delete` route. DSH 0.3
 * ships its own "copy session id" row, so this plugin no longer contributes
 * one.
 *
 * Written as a plain `__ModuleLoader__` factory (no build step): React comes
 * from the browser module table, the host's Client packages are never imported,
 * and styling stays on `--dsw-alias-*` theme tokens so light/dark both work.
 *
 * All visible copy registers into the Client locale service under {@link NS}
 * and is read through the framework-injected `t` seat, so the plugin follows
 * the Harness language setting — not the operating-system language — and
 * re-renders when that setting changes.
 */
window.__ModuleLoader__.load({
  id: '@local/dsh-session-delete',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    /** Exact host route the dialog posts to. */
    const ENDPOINT = '/api/plugin/session-delete'

    /** Marker used for the plugin's single `<style>` tag. */
    const STYLE_TAG_ID = '@local/dsh-session-delete/styles'

    /** Client locale namespace owned by this plugin. */
    const NS = 'session-delete'

    /** Dictionaries registered into the Client locale service. */
    const DICT = {
      zh: {
        menu: '删除会话…',
        'menu.deleteAll': '删除全部会话…',
        title: '永久删除该会话？',
        'ws.title': '删除全部会话？',
        'ws.desc':
          '将删除该工作区及其全部下级工作区（共 {workspaces} 个），并永久删除这些工作区目录下的全部会话记录——包括子代理会话，以及位于这些目录下但尚未归入工作区的会话。磁盘上的项目文件夹会保留，此操作无法撤销。',
        'ws.forceDesc':
          '部分会话仍被当前 DSH 进程占用（通常是有窗口开着它们），但现在没有任务在跑。可以强制删除：这些会话的磁盘记录与工作区注册会被彻底清掉，还开着它们的窗口刷新后就会失去这些会话。',
        'ws.confirm': '全部删除',
        'ws.done': '已删除 {workspaces} 个工作区、{removed} 条会话记录。',
        'ws.doneChildren':
          '已删除 {workspaces} 个工作区、{removed} 条会话记录，其中 {children} 条是子代理会话。',
        'ws.forcedHint': '部分会话当时仍被进程占用；如果还有窗口开着它们，刷新后就会同步。',
        desc: '该会话的完整记录会从磁盘删除，包括它派生的子代理会话。会话不会再出现在侧栏中，此操作无法撤销。',
        note: '删除前会先自动归档；还有任务在跑的会话不会被删除。',
        forceDesc:
          '这条会话仍被当前 DSH 进程占用（通常是有窗口开着它，或某个功能没有释放），但现在没有任务在跑。可以强制删除：磁盘记录会被彻底清掉，还开着它的窗口刷新后就会失去这条会话。',
        force: '强制删除',
        cancel: '取消',
        confirm: '永久删除',
        busy: '正在删除…',
        failed: '删除失败',
        close: '关闭',
        done: '已删除 {removed} 条会话记录。',
        doneChildren: '已删除 {removed} 条会话记录，其中 {children} 条是子代理会话。',
        forcedHint: '它当时仍被进程占用；如果还有窗口开着这条会话，刷新后就会同步。',
        'error.session-busy': '这条会话还有任务在跑（{kinds}），先停止它再删除。',
        'error.session-open': '这条会话仍被当前 DSH 进程占用，无法删除。',
        'error.child-open': '这条会话派生的子代理会话仍被当前 DSH 进程占用，无法删除。',
        'error.session-missing': '磁盘上已经找不到这条会话了，可能刚被删除过。',
        'error.bad-session-id': '会话标识不合法，已取消。',
        'error.workspace-open': '该工作区下的部分会话仍被当前 DSH 进程占用，无法删除。',
        'error.workspace-missing': '这个工作区已经不存在了，可能刚被删除过。',
        'error.bad-workspace-id': '工作区标识不合法，已取消。',
        'error.sessions-busy': '还有 {count} 个会话的任务在跑（{kinds}），先停止它们再删除。',
        'error.partial': '只删掉了一部分会话记录：{message}',
        'error.generic': '删除失败：{message}',
      },
      en: {
        menu: 'Delete session…',
        'menu.deleteAll': 'Delete all sessions…',
        title: 'Delete this session permanently?',
        'ws.title': 'Delete all sessions?',
        'ws.desc':
          'This removes the workspace and every workspace nested under it ({workspaces} in total), and permanently deletes every session stored under those directories — including subagent sessions and sessions not currently attached to any workspace. Project folders on disk are kept. This cannot be undone.',
        'ws.forceDesc':
          'Some sessions are still held by the DSH process — usually a window has them open — but nothing is running right now. They can be force-deleted: their disk records and workspace registrations go away for good, and any window still showing them loses them after a refresh.',
        'ws.confirm': 'Delete all',
        'ws.done': 'Removed {workspaces} workspaces and {removed} session records.',
        'ws.doneChildren':
          'Removed {workspaces} workspaces and {removed} session records, {children} of them subagent sessions.',
        'ws.forcedHint': 'Some sessions were still held by the process; any window showing them syncs after a refresh.',
        desc: 'Its full log is removed from disk, including every subagent session it spawned. The session stops appearing in the sidebar and this cannot be undone.',
        note: 'The session is archived first; sessions with running work are refused.',
        forceDesc:
          'This session is still held by the DSH process — usually a window has it open, or a feature never released it — but nothing is running right now. It can be force-deleted: the disk records go away for good, and any window still showing it loses it after a refresh.',
        force: 'Force delete',
        cancel: 'Cancel',
        confirm: 'Delete permanently',
        busy: 'Deleting…',
        failed: 'Delete failed',
        close: 'Close',
        done: 'Removed {removed} session records.',
        doneChildren: 'Removed {removed} session records, {children} of them subagent sessions.',
        forcedHint: 'It was still held by the process; any window showing it syncs after a refresh.',
        'error.session-busy': 'The session still has running work ({kinds}); stop it before deleting the session.',
        'error.session-open': 'The session is still held by this DSH process and cannot be deleted.',
        'error.child-open': 'A subagent session beneath it is still held by this DSH process and cannot be deleted.',
        'error.session-missing': 'Session persistence holds no such session; it may already be gone.',
        'error.bad-session-id': 'That session id is not valid; nothing was deleted.',
        'error.workspace-open': 'Some sessions under this workspace are still held by this DSH process and cannot be deleted.',
        'error.workspace-missing': 'The workspace registry holds no such workspace; it may already be gone.',
        'error.bad-workspace-id': 'That workspace id is not valid; nothing was deleted.',
        'error.sessions-busy': '{count} sessions still have running work ({kinds}); stop them before deleting.',
        'error.partial': 'Only part of the session records could be removed: {message}',
        'error.generic': 'Delete failed: {message}',
      },
    }

    /**
     * Copy used only when no locale service is present (a profile without the
     * locale plugin). The normal path never consults `navigator.language`: the
     * Harness preference is the authority there.
     */
    const FALLBACK = DICT.zh

    /**
     * The framework-injected `t` when a slot entry declares `locale: NS`, or a
     * dictionary lookup so the component still renders without it.
     */
    function translator(t) {
      if (typeof t === 'function') return t
      return (key, params) => {
        const template = FALLBACK[key] ?? key
        if (params === undefined) return template
        return template.replace(/\{(\w+)\}/g, (match, name) =>
          name in params ? String(params[name]) : match,
        )
      }
    }

    /** Normalize a directory spelling for containment checks (matches the sidebar's folderPath). */
    function folderPath(path) {
      return (/^[A-Za-z]:[/\\]/.test(path) || path.startsWith('\\\\') ? path.replaceAll('\\', '/') : path).replace(/\/+$/, '')
    }

    /**
     * The workspace subtree the sidebar renders at `rootId`: the target plus
     * every registered workspace path nested inside its directory.
     */
    function workspaceSubtree(items, rootId) {
      const root = items.find((item) => item.workspaceId === rootId)
      if (root === undefined) return []
      const base = folderPath(root.path)
      return items.filter((item) => {
        if (item.workspaceId === rootId) return true
        const path = folderPath(item.path)
        if (path === base) return false
        return base === '' ? path.startsWith('/') : path.startsWith(`${base}/`)
      })
    }

    /** One pending dialog request, shared by the menu rows and the overlay entry. */
    let request = null
    /** Subscribers of the request store. */
    const listeners = new Set()

    /** Stable snapshot read for `useSyncExternalStore`. */
    function getRequest() {
      return request
    }

    /** Subscribe one component to the request store. */
    function subscribeRequest(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    }

    /** Publish the next request snapshot. */
    function setRequest(next) {
      request = next
      for (const listener of [...listeners]) listener()
    }

    /** Open the confirmation dialog for one sidebar row. */
    function openDialog(entry) {
      setRequest({
        kind: 'session',
        ...entry,
        phase: 'confirm',
        error: null,
        errorCode: null,
        errorParams: null,
        removed: null,
      })
    }

    /** Open the confirmation dialog for a whole workspace subtree. */
    function openWorkspaceDialog(entry) {
      setRequest({
        kind: 'workspace',
        ...entry,
        phase: 'confirm',
        error: null,
        errorCode: null,
        errorParams: null,
        removed: null,
        removedWorkspaces: null,
        subagentCount: 0,
      })
    }

    /** Close the dialog unless the deletion is in flight. */
    function closeDialog() {
      if (request !== null && request.phase === 'busy') return
      setRequest(null)
    }

    /** Minimal trash glyph; the row supplies the color. */
    function trashIcon() {
      return h(
        'svg',
        {
          width: 14,
          height: 14,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.7,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          focusable: 'false',
          'aria-hidden': 'true',
        },
        h('path', { d: 'M4 7h16' }),
        h('path', { d: 'M10 4h4' }),
        h('path', { d: 'M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12' }),
        h('path', { d: 'M10 11v6' }),
        h('path', { d: 'M14 11v6' }),
      )
    }

    /** The destructively styled menu row. */
    function DeleteSessionMenuItem(props) {
      const t = translator(props.t)
      const useStateHook = props.useMenuOpenState ?? (() => undefined)
      const menuState = useStateHook()
      return h(
        'div',
        { className: 'dsh-sd-wrap' },
        h('div', { className: 'dsh-sd-sep', role: 'separator' }),
        h(
          'button',
          {
            type: 'button',
            role: 'menuitem',
            className: 'dsh-sd-item dsh-sd-danger',
            onClick: () => {
              if (Array.isArray(menuState) && typeof menuState[1] === 'function') menuState[1](false)
              openDialog({
                sessionId: props.sessionId,
                title: props.displayTitle ?? props.sessionId,
              })
            },
          },
          h('span', { className: 'dsh-sd-icon' }, trashIcon()),
          h('span', { className: 'dsh-sd-label' }, t('menu')),
        ),
      )
    }

    /** Localized failure line for one host error, falling back to the raw message. */
    function errorText(t, current) {
      const code = current.errorCode
      if (typeof code === 'string') {
        const key = `error.${code}`
        const params = current.errorParams ?? { message: current.error ?? '' }
        const localized = t(key, params)
        // The locale service returns the key itself for a missing entry.
        if (localized !== key) return localized
      }
      return t('error.generic', { message: current.error ?? t('failed') })
    }

    /**
     * The confirmation dialog, including the forced-delete second step for a
     * session the process still holds.
     *
     * @param props.t - framework locale seat (`locale: NS` on the registration).
     * @param props.refreshSessions - re-pull the host session list so the
     *   removed row leaves the sidebar without a page reload.
     */
    function SessionDeleteDialog(props) {
      const t = translator(props.t)
      const current = React.useSyncExternalStore(subscribeRequest, getRequest, getRequest)
      const confirmRef = React.useRef(null)
      const open = current !== null
      const phase = current?.phase

      React.useEffect(() => {
        if (!open) return undefined
        const onKeyDown = (event) => {
          if (event.key !== 'Escape') return
          event.stopPropagation()
          if (phase !== 'busy') closeDialog()
        }
        window.addEventListener('keydown', onKeyDown, true)
        return () => {
          window.removeEventListener('keydown', onKeyDown, true)
        }
      }, [open, phase])

      React.useEffect(() => {
        if (phase === 'confirm' || phase === 'force') confirmRef.current?.focus()
      }, [phase])

      if (current === null) return null
      const isWorkspace = current.kind === 'workspace'

      const submit = async (force) => {
        setRequest({ ...current, phase: 'busy', error: null, errorCode: null, errorParams: null })
        let payload
        try {
          const response = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(
              isWorkspace
                ? force
                  ? { workspaceId: current.workspaceId, force: true }
                  : { workspaceId: current.workspaceId }
                : force
                  ? { sessionId: current.sessionId, force: true }
                  : { sessionId: current.sessionId },
            ),
          })
          payload = await response.json().catch(() => null)
          if (!response.ok) {
            // Keep the host's own reason instead of masking it as a bare status:
            // a 0.3.0 bridge refusal carries a JSON error with a code.
            const detail = payload?.error
            payload = {
              ok: false,
              error: {
                code: typeof detail?.code === 'string' ? detail.code : null,
                message: typeof detail?.message === 'string' ? detail.message : `HTTP ${String(response.status)}`,
              },
            }
          }
        } catch (error) {
          setRequest({ ...current, phase: 'error', error: String(error?.message ?? error) })
          return
        }
        if (payload === null || payload.ok !== true) {
          const code = payload?.error?.code
          // A loaded-but-idle session is not a dead end: offer the forced step.
          if (
            !force &&
            (code === 'session-open' || code === 'child-open' || code === 'workspace-open') &&
            payload?.idle === true
          ) {
            setRequest({ ...current, phase: 'force', error: null, errorCode: null, errorParams: null })
            return
          }
          const kinds = Array.isArray(payload?.kinds) && payload.kinds.length > 0 ? payload.kinds.join(' / ') : null
          setRequest({
            ...current,
            phase: 'error',
            error: payload?.error?.message ?? null,
            errorCode: typeof code === 'string' ? code : null,
            errorParams:
              kinds !== null
                ? {
                    kinds,
                    count: Array.isArray(payload?.busy)
                      ? payload.busy.length
                      : typeof payload?.openCount === 'number'
                        ? payload.openCount
                        : 0,
                  }
                : null,
          })
          return
        }
        try {
          await props.refreshSessions()
        } catch {
          // A refresh failure must not turn a completed deletion into an error.
        }
        setRequest({
          ...current,
          phase: 'done',
          error: null,
          errorCode: null,
          errorParams: null,
          removed: payload.removed,
          removedWorkspaces: payload.removedWorkspaces,
          subagentCount: payload.subagentCount,
          forced: payload.forced === true,
        })
      }

      const removed = current.removed
      const removedCount = Array.isArray(removed) ? removed.length : 0
      const children = Math.max(0, removedCount - 1)
      const removedWorkspacesCount = Array.isArray(current.removedWorkspaces)
        ? current.removedWorkspaces.length
        : 0
      const subagentCount = typeof current.subagentCount === 'number' ? current.subagentCount : 0
      const forcing = phase === 'force'
      const done = phase === 'done'
      const title = isWorkspace ? t('ws.title') : t('title')
      const descKey = forcing ? (isWorkspace ? 'ws.forceDesc' : 'forceDesc') : isWorkspace ? 'ws.desc' : 'desc'
      const descParams =
        !forcing && isWorkspace ? { workspaces: typeof current.workspaceCount === 'number' ? current.workspaceCount : 1 } : undefined
      const doneText = isWorkspace
        ? subagentCount > 0
          ? t('ws.doneChildren', { workspaces: removedWorkspacesCount, removed: removedCount, children: subagentCount })
          : t('ws.done', { workspaces: removedWorkspacesCount, removed: removedCount })
        : children > 0
          ? t('doneChildren', { removed: removedCount, children })
          : t('done', { removed: removedCount })

      return h(
        'div',
        {
          className: 'dsh-sd-backdrop',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': title,
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) closeDialog()
          },
        },
        h(
          'div',
          { className: 'dsh-sd-card' },
          h('div', { className: 'dsh-sd-title' }, title),
          done
            ? h(
                React.Fragment,
                null,
                h('p', { className: 'dsh-sd-desc' }, doneText),
                current.forced === true &&
                  h('p', { className: 'dsh-sd-note' }, t(isWorkspace ? 'ws.forcedHint' : 'forcedHint')),
              )
            : h('p', { className: 'dsh-sd-desc' }, t(descKey, descParams)),
          !done && h('div', { className: 'dsh-sd-quote', title: current.title }, current.title),
          !done && !forcing && h('p', { className: 'dsh-sd-note' }, t('note')),
          phase === 'busy' && h('div', { className: 'dsh-sd-status', role: 'status' }, t('busy')),
          phase === 'error' && h('div', { className: 'dsh-sd-error', role: 'alert' }, errorText(t, current)),
          h(
            'div',
            { className: 'dsh-sd-actions' },
            done
              ? h('button', { type: 'button', className: 'dsh-sd-btn', onClick: closeDialog }, t('close'))
              : h(
                  React.Fragment,
                  null,
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dsh-sd-btn',
                      disabled: phase === 'busy',
                      onClick: closeDialog,
                    },
                    t('cancel'),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      ref: confirmRef,
                      className: 'dsh-sd-btn dsh-sd-danger',
                      disabled: phase === 'busy',
                      onClick: () => submit(forcing),
                    },
                    t(forcing ? 'force' : isWorkspace ? 'ws.confirm' : 'confirm'),
                  ),
                ),
          ),
        ),
      )
    }

    /** Single plugin-owned stylesheet, injected once per activation. */
    const CSS = `
.dsh-sd-wrap{display:flex;flex-direction:column}
.dsh-sd-sep{height:1px;margin:4px 6px;background:var(--dsw-alias-border-l1)}
.dsh-sd-item{display:flex;align-items:center;gap:8px;width:100%;min-height:28px;padding:0 8px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:18px;cursor:pointer;text-align:left}
.dsh-sd-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sd-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dsh-sd-danger{color:var(--dsw-alias-state-error-primary)}
.dsh-sd-item.dsh-sd-danger:hover{background:var(--dsw-alias-interactive-bg-hover-danger)}
.dsh-sd-icon{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none}
.dsh-sd-label{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-sd-flash{color:var(--dsw-alias-state-success-primary)}
.dsh-sd-flash-failed{color:var(--dsw-alias-state-error-primary)}
.dsh-sd-backdrop{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:24px;background:var(--dsw-alias-bg-mask-1);pointer-events:auto}
.dsh-sd-card{width:min(440px,100%);padding:20px;border:1px solid var(--dsw-alias-border-l1);border-radius:12px;background:var(--dsw-alias-bg-layer-1);box-shadow:0 16px 40px rgba(0,0,0,.28);color:var(--dsw-alias-label-primary);pointer-events:auto}
.dsh-sd-title{margin:0 0 8px;font-size:16px;font-weight:600;line-height:24px}
.dsh-sd-desc{margin:0;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-sd-quote{margin:12px 0 0;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-layer-2);font-size:13px;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dsh-sd-note{margin:10px 0 0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary)}
.dsh-sd-error{margin-top:12px;font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary)}
.dsh-sd-status{margin-top:12px;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary)}
.dsh-sd-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:20px}
.dsh-sd-btn{height:32px;padding:0 14px;border:1px solid var(--dsw-alias-border-l2);border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.dsh-sd-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}
.dsh-sd-btn:disabled{opacity:.5;cursor:default}
.dsh-sd-btn.dsh-sd-danger{border-color:transparent;color:var(--dsw-alias-state-error-primary)}
.dsh-sd-btn.dsh-sd-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}
`

    return {
      inject: ['slots', 'sessions', 'locale', 'contextMenus', 'workspaces', 'remoteAccess'],
      apply(ctx) {
        const sessions = ctx.get('sessions')

        ctx.effect(() => ctx.locale.register(NS, DICT), 'session-delete: locale dictionaries')

        ctx.effect(() => {
          const existing = document.querySelector(`style[data-plugin-css="${STYLE_TAG_ID}"]`)
          if (existing !== null) return undefined
          const tag = document.createElement('style')
          tag.dataset.plugin = '@local/dsh-session-delete'
          tag.dataset.pluginCss = STYLE_TAG_ID
          tag.textContent = CSS
          document.head.appendChild(tag)
          return () => {
            tag.remove()
          }
        }, 'session-delete: stylesheet')

        const refreshSessions = async () => {
          if (sessions !== undefined && typeof sessions.refresh === 'function') await sessions.refresh()
        }

        ctx.slots.inject('sidebar.workspaces.session.menu.item', () =>
          ctx.slots.register(
            {
              name: 'sidebar.workspaces.session.menu.item',
              id: 'delete-session',
              order: 500,
              locale: NS,
            },
            DeleteSessionMenuItem,
          ),
        )

        const contextMenus = ctx.get('contextMenus')
        const workspaces = ctx.get('workspaces')
        const remoteAccess = ctx.get('remoteAccess')
        if (contextMenus !== undefined && workspaces !== undefined && remoteAccess !== undefined) {
          const boundT =
            typeof ctx.locale?.bind === 'function'
              ? ctx.locale.bind(NS)
              : (key, params) => translator(undefined)(key, params)
          ctx.effect(
            () =>
              contextMenus.register({
                id: 'workspace.deleteAllSessions',
                target: 'workspace',
                order: 310,
                resolve: ({ workspaceId, displayTitle }) => {
                  const source = remoteAccess.source?.('workspace', workspaceId, 'workspace/delete')
                  if (source === undefined || !source.getSnapshot()) return []
                  const snapshot = workspaces.list.getSnapshot()
                  const target = snapshot.items.find((row) => row.workspaceId === workspaceId)
                  if (target === undefined) return []
                  return [
                    {
                      id: 'deleteAllSessions',
                      label: boundT('menu.deleteAll'),
                      icon: { key: 'workspace.delete' },
                      danger: true,
                      run: () => {
                        openWorkspaceDialog({
                          workspaceId,
                          title: displayTitle ?? target.title,
                          path: target.path,
                          workspaceCount: workspaceSubtree(snapshot.items, workspaceId).length,
                        })
                      },
                    },
                  ]
                },
              }),
            'session-delete: workspace menu action',
          )
        }

        ctx.slots.inject('shell.overlay', () =>
          ctx.slots.register(
            {
              name: 'shell.overlay',
              id: 'session-delete-dialog',
              order: 500,
              locale: NS,
              inject: () => ({ refreshSessions }),
            },
            SessionDeleteDialog,
          ),
        )
      },
    }
  },
})
