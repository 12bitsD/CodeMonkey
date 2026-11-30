# 认证与邮件找回功能暂停记录

日期：2026-11-24

## 当前状态

认证与邮件找回功能按用户要求暂停，暂不继续部署。

- 本地实现已完成：429 中文提示、数据库持久化限流、真实代理 IP、邮件找回、一次性重置令牌、会话版本撤销、前端找回与重置页面。
- 本地发布包：`C:\Users\Victor\AppData\Local\Temp\learningmaster-auth-20261104.tar.gz`
- 发布包 SHA-256：`d574bac77af275bfa80fbb1f2353998cba47ab2107bd4757b46fa6e6128aa8d4`
- 操作指南：`ConceptTree/AUTH-UPDATE-GUIDE-CN.md`
- 尚未执行线上数据库迁移、SES SMTP 配置或线上部署。

## 恢复时的前置步骤

1. 在当前业务数据库执行 `backend/sql/2026-11-04_auth_security.sql`。
2. 配置并验证腾讯云 SES SMTP 与发件域名。
3. 更新服务器 `.env`，不得把真实凭据提交到 Git 或聊天。
4. 使用原安全部署脚本，只更新 `concepttree-backend` 和 `concepttree-frontend`。
5. 验证邮件送达、重置后旧 JWT 失效、令牌一次性使用和 429 文案。

本记录只用于暂停与恢复，不代表线上已经具备这些功能。
