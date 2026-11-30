# Admin 后台

状态：✅ 已实施

## 目标

提供独立的只读运营 Dashboard，不与普通用户首页或学习统计混用。

## 权限合同

- `users.role` 仅允许 `user` / `admin`，默认 `user`。
- 所有 `/api/admin/*` 接口必须同时验证 JWT 与数据库中的管理员角色。
- `ADMIN_USER_IDS` 用于部署时引导管理员；即使数据库角色迁移尚未完成，显式配置的 ID 也可作为引导白名单。
- 不提供公开注册管理员、前端自助提权或角色修改接口。
- 非管理员返回 403 `FORBIDDEN`，未登录返回 401。

## 只读接口

- `GET /api/admin/overview`：用户与管理员数量、计划总数及进行中/暂停/归档/完成状态、节点总数与已掌握节点、笔记、累计/今日/本周学习记录、本周新增用户与笔记，以及近 7/30 天趋势。所有汇总字段必须在 Dashboard 独立展示，不得以省略或隐藏方式删除指标。
- `GET /api/admin/users?query=&page=&pageSize=`：用户及计划统计，统一分页结构。
- `GET /api/admin/plans?query=&page=&pageSize=`：全部学习计划、所有者、状态、进度与最近学习。
- `GET /api/admin/nodes?query=&page=&pageSize=`：全部知识节点、所属计划、领域与状态。
- `GET /api/admin/notes?query=&page=&pageSize=`：全部学习笔记、所属计划/节点与更新时间。
- `GET /api/admin/activity?query=&page=&pageSize=`：全部学习行为、节点、所有者与时间。
- `GET /api/admin/traces?query=&method=&status=&pageSize=`：当前实例最近请求，包含 requestId、触发用户 ID/邮箱、具体事件、plan/node/session 案例上下文、方法、路径、状态码、耗时和时间；内存队列最多保留 500 条，不冒充分布式追踪。支持按用户、事件和案例字段搜索。

成功响应为 `{success, data}`，失败响应为 `{success, error}`。

## 前端

- `/admin` 使用独立 Admin Dashboard，不显示在普通用户主导航中。
- 左侧完整导航包含运营概览、用户管理、学习计划、知识节点、学习笔记、学习记录、Trace 请求追踪；每项都连接真实只读数据页面，支持搜索与分页，不设置空菜单。
- 使用会话缓存优先；缓存命中时菜单切换不得重新请求，缓存缺失或每 30 秒定时后台刷新时才访问后端。
- 无权限时展示明确提示，不显示普通用户数据代替管理数据。

## 验收

- 普通用户和未登录请求无法访问 Admin 数据。
- 管理员可读取跨用户聚合，SQL 不拼接用户搜索输入。
- 数据库迁移可重复执行，角色默认值与约束正确。
- 前后端测试、ESLint、生产构建通过。
