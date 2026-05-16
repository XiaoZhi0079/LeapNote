# NoteHelper 设计文档

日期：2026-05-11  
状态：供实现前复核

## 1. 产品定位

NoteHelper 是一个 Windows 桌面工具，用于“目标锚点追踪 + 事件流画板”。

它解决三件事：

- 记住当前追踪的目标。
- 看见事件流当前走到哪一步。
- 在控制台、浮动卡片、画板之间快速切换并继续处理。

## 2. 技术栈

- 桌面端：`Tauri 2`
- 前端：`React + TypeScript + Vite`
- 本地存储：`SQLite`
- 画板：优先 `React Flow / XYFlow`
- 云同步边界：`Cloudflare Workers + D1`
- 平台范围：第一版只考虑 `Windows`

## 3. UI 基准

本地目录 `示例图/` 中的三张图片是第一版前端视觉基准：

- `控制台示例图.png`
- `卡片示例图.png`
- `画板示例图.png`

视觉关键词：

- 安静、清晰、轻量、聚焦
- 桌面便利贴
- 玻璃质感
- 高可读

界面特征：

- 三个窗口都使用浅色半透明面板、深青色文字、青绿色主操作。
- 标题栏使用居中标题，右侧三色窗口点。
- 控制台包含搜索框、卡片列表、底部虚线新建入口。
- 当前选中的卡片有浅青色背景和右侧快捷按钮。
- 浮动卡片突出标题、目标、当前节点、进度和“打开画板”主按钮。
- 画板包含顶部工具栏、缩放控件、点阵背景、状态节点、连线标签和右下角 AI 流程摘要。

建议基础色：

| 角色 | 颜色 |
| --- | --- |
| 主色 | `#0D9488` |
| 主色浅层 | `#14B8A6` |
| 强调操作 | `#F97316` |
| 背景 | `#F0FDFA` |
| 主文字 | `#134E4A` |
| 普通文字 | `#334155` |
| 弱文字 | `#64748B` |
| 边框 | `#CCFBF1` |
| 白色面板 | `rgba(255, 255, 255, 0.82)` |

字体优先使用：

```text
Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif
```

## 4. 范围

必须包含：

- 控制台窗口：创建、搜索、编辑、删除、恢复、打开卡片。
- 浮动卡片窗口：显示目标、当前节点、状态、进度、置顶和画板入口。
- 画板窗口：创建、编辑、拖拽、删除节点；创建、编辑、删除连线；编辑连线标签。
- 节点和连线状态颜色。
- 手动指定当前节点，并同步显示到浮动卡片。
- 画板缩放。
- 本地持久化。
- 云同步架构预留。
- 回收站与 30 天永久删除规则。
- AI 流程摘要面板。

不包含：

- Web / macOS / Linux 客户端一致性。
- 账号登录体系。
- 长文本编辑器、富文本或 Markdown 编辑。
- 手绘白板。
- 框选、多选、组合、自动布局。
- 撤销重做。
- 统计、日历、任务系统。

## 5. 架构分层

```text
UI 层
  ├─ ConsoleWindow
  ├─ FloatingCardWindow
  └─ BoardWindow

应用层
  ├─ routeWindow
  ├─ windowBridge
  ├─ NoteHelperStore
  └─ Tauri commands

领域层
  ├─ card mutations
  ├─ board mutations
  ├─ selectors
  └─ validation

持久化层
  ├─ SQLite local repository
  ├─ sync outbox
  ├─ sync cursor
  └─ local-only window state

云同步层
  ├─ Workers sync API
  └─ D1 storage
```

原则：

- UI 不直接访问存储实现。
- 领域逻辑使用纯函数。
- 本地编辑先写 SQLite，再进入同步队列。
- 云同步通过 repository 和 sync service 进入。
- `WindowState` 只存在本机，不进入云端。

## 6. 核心对象

`Card` 是控制台和浮动卡片展示的目标对象，包含标题、目标、状态、颜色状态、当前节点、时间戳和同步元数据。

`BoardNode` 是画板上的事件节点，包含所属卡片、文本、坐标、颜色状态、时间戳和同步元数据。

`BoardEdge` 是节点之间的连线，包含所属卡片、起点、终点、分支标签、颜色状态、时间戳和同步元数据。

`WindowState` 记录窗口打开状态、置顶、位置、尺寸和缩放比例，只保存在本地。

## 7. 数据模型

```ts
type CardStatus = 'active' | 'paused' | 'completed';
type ColorStatus = 'default' | 'pending' | 'active' | 'done' | 'blocked';

type SyncMeta = {
  deviceId: string | null;
  revision: number;
  updatedAt: string;
  deletedAt: string | null;
};

type WindowState = {
  isOpen: boolean;
  isAlwaysOnTop: boolean;
  x: number | null;
  y: number | null;
  width: number;
  height: number;
  zoom: number;
};

type Card = {
  id: string;
  title: string;
  goal: string;
  status: CardStatus;
  colorStatus: ColorStatus;
  currentNodeId: string | null;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

type BoardNode = {
  id: string;
  cardId: string;
  text: string;
  x: number;
  y: number;
  colorStatus: ColorStatus;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

type BoardEdge = {
  id: string;
  cardId: string;
  sourceNodeId: string;
  targetNodeId: string;
  label: string;
  colorStatus: ColorStatus;
  createdAt: string;
  updatedAt: string;
  sync: SyncMeta;
};

type NoteHelperState = {
  cards: Card[];
  nodes: BoardNode[];
  edges: BoardEdge[];
};
```

## 8. 同步设计

同步数据：

- `Card`
- `BoardNode`
- `BoardEdge`
- 删除标记
- 版本号
- 设备标识

本地数据：

- `WindowState`
- 窗口位置和尺寸
- 置顶状态
- 缩放状态
- 本地偏好

第一版合并策略：

- 使用 `revision`、`updatedAt` 和最后写入胜出。
- 不做字段级自动合并。

设备绑定：

- 第一版使用一次性同步密钥。
- 主设备生成同步密钥，其他设备输入后加入同一同步空间。

删除规则：

- 删除先进入回收站。
- 回收站项目跨设备可见，可恢复。
- 回收站项目保留 30 天，超过后允许永久删除。

Cloudflare API 和 D1 schema 的具体契约放在：

- `docs/cloudflare/sync-api.md`
- `docs/cloudflare/d1-schema.sql`

## 9. 多窗口行为

- 控制台负责管理卡片、搜索、编辑元信息、打开浮动卡片和画板。
- 浮动卡片负责显示标题、目标、当前节点、进度、状态，并提供置顶和画板入口。
- 画板负责节点、连线、标签、颜色、当前节点、缩放和 AI 流程摘要。
- 同一卡片同类型窗口只保留一个实例。
- 重复打开时聚焦已有窗口。
- 关闭浮动卡片或画板只收回窗口，不删除数据。

默认尺寸：

- 控制台：`320 x 420`
- 浮动卡片：`280 x 180`
- 画板窗口：`900 x 650`

## 10. 画板交互

保留：

- 节点创建、编辑、拖拽、删除。
- 连线创建、删除、标签编辑。
- 节点和连线状态颜色。
- 当前节点切换。
- 缩放控制。
- AI 流程摘要。

不包含：

- 框选、多选、组合。
- 撤销重做。
- 手绘。
- 自动布局。

## 11. AI 流程摘要

第一版需要在画板右下角展示 AI 流程摘要面板，视觉形态参考 `画板示例图.png`。

实现边界：

- 摘要输入来自当前卡片的节点、连线、当前节点和状态。
- 没有配置外部 AI 服务时，使用本地规则生成简短摘要。
- 后续可以通过独立服务接口接入真实模型，不让 UI 直接依赖具体供应商。

## 12. 测试策略

- 领域层纯函数测试：增删改查、当前节点、删除级联、摘要输入整理。
- 持久化测试：SQLite 读写、outbox、同步游标、回收站。
- 组件测试：控制台搜索、浮动卡片展示、画板节点和连线交互、摘要面板展示。
- Tauri 手工测试：窗口打开、聚焦、置顶、恢复。

## 13. 验收标准

- Windows 上能稳定打开控制台。
- 可以创建、搜索、编辑、删除、恢复卡片。
- 可以弹出浮动卡片并置顶。
- 可以打开独立画板。
- 可以在画板里编辑节点和连线。
- 当前节点能同步到浮动卡片。
- 画板能显示 AI 流程摘要。
- 关闭再打开后数据仍在。
- 本地数据与云同步边界清晰。
- 删除项目先进入跨设备可见回收站。
- 30 天后可永久删除。
