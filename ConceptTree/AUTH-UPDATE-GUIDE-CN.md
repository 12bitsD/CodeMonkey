# LearningMaster 认证与找回密码更新指南

## 更新内容

- 429 统一显示“尝试次数过多，请稍后再试”。
- 登录限流改为 PostgreSQL 持久化，按账户与真实客户端 IP 计数。
- 新增忘记密码、邮件链接、一次性 30 分钟令牌、密码重置和旧会话撤销。
- 邮件使用腾讯云 SES 或其他事务邮件服务商的 SMTP。

## 操作顺序

必须先执行 SQL，再部署后端，否则新限流代码会因表不存在而报错。

### 1. 执行增量 SQL

在 LearningMaster 当前使用的 Supabase/PostgreSQL 数据库中执行发布包里的：

`backend/sql/2026-11-04_auth_security.sql`

这是新增表和新增用户字段的增量迁移，不删除现有用户或学习数据。可以继续使用之前执行 Admin SQL 的数据库控制台。

### 2. 配置腾讯云 SES

在腾讯云 SES 中完成：

1. 配置并验证发件域名或发件地址。
2. 创建 SMTP 用户名和密码。
3. 按服务商要求配置 SPF/DKIM。
4. 从 SES 官方控制台复制 SMTP 主机、端口和凭据，不要凭记忆填写。

编辑服务器 `/root/CodeMonkey/ConceptTree/.env`，在文件末尾加入或更新：

```dotenv
SMTP_HOST=从 SES 控制台复制
SMTP_PORT=465
SMTP_USERNAME=从 SES 控制台复制
SMTP_PASSWORD=从 SES 控制台复制
SMTP_USE_TLS=true
MAIL_FROM=已验证的发件地址
PASSWORD_RESET_BASE_URL=https://codemonkey666.space/reset-password
TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128,172.16.0.0/12
```

不要把真实凭据写进 Git、聊天或发布包。如果使用 587 等 STARTTLS 端口，以 SES 控制台说明为准；465 会使用 SSL，其他端口在 `SMTP_USE_TLS=true` 时使用 STARTTLS。

### 3. 上传并部署

本地发布包：

`C:\Users\Victor\AppData\Local\Temp\learningmaster-auth-20261104.tar.gz`

通过腾讯云「文件管理」上传到：

`/tmp/learningmaster-auth-20261104.tar.gz`

OrcaTerm 执行：

```bash
rm -rf /tmp/learningmaster-auth-update
mkdir -p /tmp/learningmaster-auth-update
tar -xzf /tmp/learningmaster-auth-20261104.tar.gz -C /tmp/learningmaster-auth-update
bash /tmp/learningmaster-auth-update/deploy-learningmaster.sh preflight
bash /tmp/learningmaster-auth-update/deploy-learningmaster.sh deploy /tmp/learningmaster-auth-20261104.tar.gz
```

当前使用 root 时不需要 sudo。部署仍只重建 `concepttree-backend` 和 `concepttree-frontend`，不会操作其他网站或 PostgreSQL 容器。

### 4. 验收

1. 打开 `https://codemonkey666.space/auth`，确认登录页出现“忘记密码？”。
2. 打开找回页，输入自己的已验证测试邮箱。
3. 无论邮箱是否注册，页面都显示相同提示。
4. 收到邮件后在 30 分钟内打开链接，设置两次相同的新密码。
5. 确认旧密码失效、新密码可登录、其他设备旧会话被登出。
6. 同一链接再次使用应提示失效。
7. 使用测试账户验证 429 文案，不要对管理员账户连续撞密码。

如部署失败，使用脚本输出的 `.deploy-backups/<时间>` 按原指南仅回滚 LearningMaster。数据库迁移是新增结构，回滚代码时不需要删除新表。
