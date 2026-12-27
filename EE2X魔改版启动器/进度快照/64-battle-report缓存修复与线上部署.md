# 进度快照 64 - battle-report 缓存修复与线上部署

## 已完成内容

- 已读取上一份最新快照：
  - `63-自动补交流程修复.md`
- 已完成本阶段源码备份：
  - `backup\16-battle-report缓存修复前备份`
- 已确认 `00:33:06` 这条战报并没有丢：
  - 启动器本地结算记录存在
  - 服务端历史数据存在
  - battle-report 最新 10 场数据里也存在
- 已定位本次问题根因：
  - 不是因为“之前已经解析过”
  - 而是 `4002 -> /api/admin/history` 与 `/api/admin/reports` 接口链路之前允许浏览器长期缓存旧 JSON
- 已完成代码修复与线上部署：
  - `remote_work\ee2x_user-admin\server.js`
  - 已部署到远端 `/opt/ee2x/ee2x_user-admin/server.js`
  - 已重启 `ee2x-user-admin`

## 当前修改到哪个模块

当前完成模块：

- battle-report 战报页面缓存修复与线上部署模块

当前状态：

- 模块已完成

## 具体修改的代码前后对比

### 1. 新增统一禁缓存头函数

修改前：

- 没有 battle-report 历史接口专用禁缓存函数

修改后：

```js
function setNoStoreHeaders(res) {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
}
```

作用：

- 防止 battle-report 页继续长期复用旧历史 JSON

### 2. `/api/admin/reports` 增加禁缓存头

修改前：

```js
app.get('/api/admin/reports', async (req, res) => {
  try {
    const reports = await getQuery("SELECT * FROM battle_reports ORDER BY created_at DESC");
    res.json({ success: true, reports });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
```

修改后：

```js
app.get('/api/admin/reports', async (req, res) => {
  try {
    setNoStoreHeaders(res);
    const reports = await getQuery("SELECT * FROM battle_reports ORDER BY created_at DESC");
    res.json({ success: true, reports });
  } catch (err) {
    res.status(500).json({ success: false, message: err.message });
  }
});
```

作用：

- 顶部播报内容不再被旧缓存黏住

### 3. `/api/admin/history` 增加禁缓存头

修改前：

```js
app.get('/api/admin/history', (req, res) => {
    const history = readJsonSafe(HISTORY_PATH, { matches: [], tierChanges: [] });
    ...
    res.json(history);
});
```

修改后：

```js
app.get('/api/admin/history', (req, res) => {
    setNoStoreHeaders(res);
    const history = readJsonSafe(HISTORY_PATH, { matches: [], tierChanges: [] });
    ...
    res.json(history);
});
```

作用：

- 战报列表每次刷新都能拿到更新后的历史数据

## 本次线上核查结论

- `4002` 前台页面并不是直接跑 `ee2x_user-admin`
- 实际链路为：
  - `4002`：`/opt/ee2x/rank` 的前台页
  - `/api`：代理到 `localhost:3001`
  - `3001`：`ee2x_user-admin/server.js`
- battle-report 页面前端代码当前会读取：
  - `/api/admin/history`
  - `/api/admin/reports`
- 页面本身没有把 `00:33:06` 这条记录过滤掉

## 部署验证结果

- 已确认 `ee2x-user-admin` 服务重启成功
- 已确认接口返回头生效：

```text
Cache-Control: no-store, no-cache, must-revalidate, proxy-revalidate
Pragma: no-cache
Expires: 0
```

- 已确认最新 10 场战报里包含：
  - `id=1782032916401`
  - `duration=00:33:06`

## 待办清单（未完成）

- 让用户在浏览器里重新刷新 `http://115.231.35.105:4002/battle-report` 观察页面是否已显示 `00:33:06`
- 如果页面仍异常，再继续排查浏览器本地缓存或 battle-report 渲染层问题

## 下一步要做什么

- 优先让页面重新刷新一次验证实际显示结果
- 若仍不显示，我下一步直接继续做 battle-report 页面级强制刷新或前端无缓存请求兜底

## 验收标准

- `battle-report` 页面刷新后能看到 `00:33:06` 这条战报
- `/api/admin/history` 与 `/api/admin/reports` 不再长期返回可缓存历史结果
- 线上服务重启正常，接口可用

## 验收结果

- 数据层确认正常
- 根因确认完成
- 缓存修复已上线
- 当前等待页面刷新后的最终显示验证
