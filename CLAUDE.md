# NoteHelper - Claude Code 项目指南

## 项目简介

NoteHelper 是一个 Windows 桌面应用，功能包括：目标锚点追踪、浮动提醒卡片、事件流画板。基于 Tauri 2 + React 18 + TypeScript 构建。

## 技术栈

- **桌面框架**: Tauri 2 (Rust 后端)
- **前端**: React 18 + TypeScript 5 + Vite 6
- **画板 UI**: @xyflow/react (React Flow) v12
- **图标**: Lucide React
- **本地存储**: SQLite (Tauri 模式) / localStorage (浏览器预览)
- **云同步 (已设计，未启用)**: Cloudflare Workers + D1
- **测试**: Vitest + jsdom + @testing-library/react

## 常用命令

```bash
npm run dev          # 启动 Vite 开发服务器 (端口 1420)
npm run build        # TypeScript 类型检查 + Vite 构建
npm run test         # 运行测试 (单次)
npm run test:watch   # 运行测试 (监听模式)
npm run tauri dev    # 启动 Tauri 开发模式
npm run tauri build  # 构建 Tauri 桌面应用
```

## 项目结构

```
src/
  app/               # 应用层：路由、状态管理、Tauri 桥接
    App.tsx           # 顶层路由 (console / detached-card / board)
    NoteHelperStore.tsx  # React Context 全局状态管理
    windowBridge.ts   # Tauri invoke 封装 + 浏览器降级
  domain/             # 领域层：类型、纯函数、仓库接口
    types.ts          # 核心数据类型 (Card, BoardNode, BoardEdge)
    mutations.ts      # 纯状态变更函数
    selectors.ts      # 状态查询辅助函数
    repository.ts     # 仓库接口定义
    tauriSqliteRepository.ts  # Tauri SQLite 实现
    localSqliteRepository.ts  # localStorage 降级实现
    syncService.ts    # 同步服务 (已设计，未启用)
  components/         # UI 组件
    console/          # 主控制台窗口
    detached-card/    # 浮动卡片窗口
    board/            # 画板窗口 (React Flow)
    shared/           # 共享窗口外壳组件
  styles/             # CSS 样式文件
  test/               # 测试配置
src-tauri/            # Rust/Tauri 后端
  src/
    commands.rs       # Tauri 命令 (打开窗口、置顶、拖拽、关闭)
    windows.rs        # 窗口管理 (创建、聚焦、DWM 圆角)
    lib.rs            # Tauri 构建器、插件注册
```

## 架构要点

### 窗口路由
使用 URL 查询参数决定渲染哪个窗口视图：
- `?window=detached-card&cardId=...` → 浮动卡片
- `?window=board&cardId=...` → 画板
- 无参数 → 主控制台

### 状态管理
- 单一 React Context 持有全部状态 (cards, nodes, edges)
- 所有变更通过 `domain/mutations.ts` 中的纯函数
- 状态变更自动持久化，每 1.2 秒轮询外部变更

### 仓库模式
`NoteHelperRepository` 接口抽象存储：
- `TauriSqliteRepository` - 使用 `@tauri-apps/plugin-sql` 存储到 SQLite
- `BrowserLocalRepository` - 使用 localStorage 作为浏览器预览降级方案

### 多窗口机制
Rust 端通过 `WebviewWindowBuilder` 打开新窗口，每个窗口加载同一个 `index.html` 但使用不同查询参数。Windows 平台使用 `DwmSetWindowAttribute` 实现原生圆角。

## 开发规范

### 代码风格
- TypeScript 严格模式 (ES2022 target)
- React 函数组件 + Hooks
- 领域逻辑纯函数，与 UI 分离
- CSS 使用自定义属性 (tokens.css 中定义)

### 命名约定
- 组件文件: PascalCase (ConsoleWindow.tsx)
- 工具/领域文件: camelCase (mutations.ts)
- CSS 文件: kebab-case (detached-card.css)
- 类型/接口: PascalCase

### 测试
- 测试框架: Vitest + jsdom
- 测试库: @testing-library/react + @testing-library/jest-dom
- 测试配置: vite.config.ts 中的 test 字段
- 测试文件: 与源文件同目录或 `src/test/`

### 状态变更流程
1. UI 触发 action (定义在 NoteHelperStore.tsx)
2. Action 调用 domain/mutations.ts 中的纯函数
3. 纯函数返回新状态
4. Store 更新状态并自动持久化

## 相关文档

- `docs/superpowers/specs/` - 产品设计规格
- `docs/superpowers/plans/` - 实现计划
- `docs/cloudflare/` - 云同步 API 设计 (已设计，未启用)
- `README.md` - 项目说明和开发环境配置
