# @local/dsh-session-delete

给 DSH Web 侧栏加**真正的删除**：

- 会话 `...` 菜单：**删除会话…**，把会话日志（包括它派生的子代理会话）从磁盘上删掉；
- 工作区右键菜单：**删除全部会话…**，删除该工作区、全部下级工作区（按目录包含关系），以及这些工作区目录下的全部会话。

DSH 0.1.7 只提供「归档」：归档只是把会话 id 写进 `~/.dsh/storages/workspace.json` 的
`archivedSessionIds`，日志仍在磁盘上、归档行还必须先取消归档才能打开。这个插件补上缺失的
删除动作。

## 行为

侧栏某条会话 → `...` 菜单：

- **删除会话…**：确认后删除。

DSH 0.3 的侧栏已自带「复制 Session ID」，所以本插件不再提供复制行，只补删除。
「删除会话…」末尾的省略号是菜单惯例：点开它还会弹确认对话框，不是加载状态。

### 工作区菜单：删除全部会话…

DSH 原生「删除工作区」只把工作区从列表里移除：文件夹和会话记录都保留，会话退到「未分组」，
下级工作区也原样留着。新增的 **删除全部会话…** 在它旁边，确认后一次清掉整棵子树：

- **工作区**：目标工作区 + 路径嵌套在它下面的全部已注册工作区（与侧栏「按工作区树分组」的父级判定一致：
  `cwd` 以 `<父路径>/` 开头且不等于父路径；`/a/b-other` 不算 `/a/b` 的下级）。
- **会话**：取下面三者的并集：
  1. 子树内各工作区登记的 `sessionIds`；
  2. 持久化 header 的 `cwd` 落在子树任一目录下的会话（包括历史上没挂到工作区的「未分组」会话）；
  3. 以上会话经 `parentSession` 传递派生出的全部子代理会话。
- **不动的东西**：磁盘上的项目文件夹保留（只删工作区注册与会话日志/投影缓存），附件与其他工作区的会话不受影响。

安全档位与单条会话删除一致：先算出完整计划并逐个探测 `workspace/session-activity`；子树里只要有
任何一个会话还有任务在跑（turn / subagent / job / schedule），**整次操作拒绝**，`force` 也不会放行，
且此时未做任何修改。若子树里有会话只是被当前进程加载（空闲），第一次请求返回
`workspace-open`（`idle: true`），确认框进入第二步「强制删除」，带 `force: true` 再复检活动后才执行。
执行顺序：先归档全部顶层会话（与单条删除一致；子代理会话不走归档）→ 删除全部会话目录与投影缓存 → 自底向上删除工作区注册；侧栏的工作区列表通过
workspace 状态流自动更新，会话列表由浏览器侧 `sessions.refresh()` 重拉刷新。

删除的判定分三档，避免把"加载中"误判成"在跑"：

| 状态 | 判定依据 | 行为 |
|---|---|---|
| 有任务在跑 | `workspace/session-activity` 瀑布（turn / subagent / job / schedule） | 拒绝，并列出在跑的种类 |
| 被进程占用但没有任务 | `sessions.get(id)` 存在，且活动瀑布为空 | 第一次拒绝并给出「强制删除」第二步 |
| 空闲 | 上面两者都不成立 | 直接删除 |

用户在确认框里点「强制删除」后（请求带 `force: true`），宿主复检活动瀑布，仍为空才继续。

删除流程：

1. id 只接受 `[A-Za-z0-9][A-Za-z0-9._:-]*`，不允许路径穿越。
2. 走官方路径 `workspaceRegistry.archiveSession(id, { stopActivity: true })` 把它归档——侧栏
   立刻不再显示，且这一步是持久的。
3. 删除 `<DSH_HOME>/sessions/<项目目录>/<会话 id>/`（递归，含旧格式日志与锁文件）以及
   `<DSH_HOME>/storages/session_projcache/sessions/<会话 id>.json`。
4. 顺着 header 的 `parentSession` 级联删除它派生出的所有子代理会话。
5. 浏览器侧调用 `sessions.refresh()` 重新拉列表，行立即消失。

删除后 `workspace.json` 里可能残留一个已归档的会话 id：这是无害的——注册表在启动时按持久化
header 索引过滤成员，会话列表本身也从持久化重建，所以不会再有这一行。

## 结构

| 文件 | 作用 |
|---|---|
| `index.js` | 宿主半：注册 `POST /api/plugin/session-delete`（`{ sessionId, force? }` 删除单条；`{ workspaceId, force? }` 删除整棵工作区子树；都走 `/api` 的 Host/Origin 围栏 + 浏览器会话 Cookie 鉴权）和 `GET /plugin/session-delete` 存活探针 |
| `client.js` | 浏览器半：`sidebar.workspaces.session.menu.item` 一行（删除单条）、`contextMenus` 的 `workspace.deleteAllSessions` 动作（工作区右键「删除全部会话…」）+ `shell.overlay` 确认对话框（含强制删除第二步）；无构建步骤，React 取自浏览器模块表 |
| `cordis.patch.yml` | 作为 bundle 安装时插入的 Loader 行 |
| `test/host.test.mjs` | 宿主逻辑测试（假 ctx，真实文件系统） |
| `test/client.test.mjs` | 浏览器半结构测试（React 桩） |

## 安装

```bash
dsh plugin --profile web add github:iaendi/dsh-session-delete
```

`dsh plugin add` 会把包写进 `~/.dsh/profiles/web/package.json` 的 `dependencies`，并因为包内声明了
`dsh.bundle.patch` 自动加进 `dsh.profile.bundles`。

**0.1.7-rc.2 没有 profile 配置热重载**（`patchReload: live` 这个键此版本没有任何代码消费），
所以安装/更新后需要重启 `dsh web`。重启前可用探针确认：

```bash
curl -s http://127.0.0.1:63555/plugin/session-delete
# 200 {"plugin":"session-delete","version":"0.3.0"}  → 宿主半已加载
```

## 卸载

```bash
dsh plugin --profile web remove @local/dsh-session-delete
```

卸载只移除插件本身，已经被删掉的会话不会回来（这正是它的用途）。

## 测试

```bash
node test/host.test.mjs     # 12 scenarios passed
node test/client.test.mjs   # passed
```

宿主测试覆盖：单条级联删除、占用但空闲 → 必须先 force、有任务在跑 → force 也拒绝（并回传 kinds）、
被占用的子代理 → 同样要 force、未知会话、路径穿越、重复删除；以及工作区子树删除（嵌套工作区、
子代理、目录下未归组会话一并删除，路径前缀相似的兄弟目录与其他工作区保持不动、`subagentCount`）、
子树内有任务在跑 → 即使 force 也整体拒绝且零改动、子树内会话仅被加载 → `workspace-open` → 强制删除第二步、
未知/非法工作区 id、空工作区子树。
浏览器测试覆盖：模块注册、两处槽位注册（删除行在归档之前）、zh/en 字典 key 对齐、英文系统下
仍渲染中文、`session-open` 升级为强制删除第二步且第二次请求带
`force: true`、`session-busy` 不提供强制删除、成功/强制成功的文案与刷新提示；以及工作区右键动作
（受 `workspace/delete` 权限门控、子树计数只算嵌套工作区）、确认框文案、`workspace-open` 升级强制删除、
`sessions-busy` 带上数量与种类且不提供强制删除。

## 已知边界

- 只删会话日志与投影缓存，不清理 `~/.dsh/attachments` 里的内容寻址附件（共享 blob，按会话
  回收需要另做引用计数）。
- 会话在 `...` 菜单里可见即可删；有任务在跑时拒绝，被进程占用时走「强制删除」第二步。
- 强制删除不会把会话对象从运行中的进程里摘掉（没有公开 API），只是删磁盘记录：内存里的那条
  会话还活着，但列表不再给出它，重启后彻底消失。
- 依赖 0.1.7 的私有形状：`ctx.connection.fetch`、`workspaceRegistry.archiveSession`、
  会话日志目录布局。升级 DSH 后如果这些变了，先跑测试。
- 「删除全部会话…」按**路径包含**判断下级工作区（和侧栏树一致），不是手工维护的父子关系；会话范围
  还包含 header `cwd` 落在这些目录下但没挂到任何工作区的会话，因此删除后「未分组」里也不会再残留
  该目录树的会话。项目文件夹本身不删。

## 本地化（中文 / English）

界面文案不读系统语言，而是走 **DSH 的 Client locale 服务**：

- `client.js` 在 `apply` 里 `locale.register('session-delete', { zh, en })`，两份字典 key 完全一致；
- 两个槽位注册都带 `locale: 'session-delete'`，组件拿框架注入的 `t` 渲染文案，语言在设置里一改就实时重渲染；
- 宿主返回的错误带 `code`，浏览器侧按 `error.<code>` 查字典，所以「会话正在使用中」这类提示也是中文，不会漏出英文原文；
- `locale/zh.json`、`locale/en.json` 提供插件卡片上的标题与说明。

所以 macOS 是英文、DSH 设成中文时，菜单和弹窗仍然是中文（这正是最初版本用
`navigator.language` 判断语言的 bug，已修正并有测试锁住）。

## DSH 0.3.0 兼容（2026-12-15）

- `connection.fetch.register` 必须显式声明 `requestBody: 'buffered'`：0.3.0 的 HTTP 桥只在精确路由声明了
  body 模式时才缓冲请求体，否则 POST 体被丢弃、`request.json()` 抛错，宿主返回 `400 bad-request`，
  而旧版客户端又把非 2xx 统一显示成「HTTP 400」。已修复；客户端现在也会保留宿主返回的错误码与原因。
- WebServer 路由在 0.3.0 默认 `auth: 'required'`，存活探针显式 `auth: 'anonymous'`。
- 0.3.0 原生会话菜单已自带「复制会话 ID」（通过 `contextMenus` 服务），本插件不再贡献重复的复制行。
