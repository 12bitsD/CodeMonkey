# 登录限流与邮件找回密码方案

日期：2026-11-03

## 当前实现与问题

- 登录和注册使用 `slowapi`，每个 IP 每 15 分钟最多 5 次，计数存储在进程内存。
- 后端位于 frontend nginx 之后，当前 key function 使用 socket IP，实际可能得到容器 IP，导致不同用户共享额度。
- 429 响应没有映射成用户可理解的文案，前端显示 `API Error`。
- 当前是自定义 JWT、PBKDF2 密码哈希和用户表，没有邮件发送、密码找回令牌或全端会话撤销能力。

## 官方实践依据

- OWASP Authentication Cheat Sheet：认证错误应保持通用；需要登录节流、监控和日志。账户锁定应兼顾拒绝服务风险，CAPTCHA 可作为补充而非唯一防线。
  https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html
- NIST SP 800-63B：验证方必须限制失败认证尝试。这里不照搬任何厂商的私有阈值。
  https://pages.nist.gov/800-63-3/sp800-63b.html
- Auth0 Suspicious IP Throttling：对高频失败登录/注册按 IP 返回 429，支持恢复速率和允许列表；代理场景需要正确传递最终用户 IP。
  https://auth0.com/docs/secure/attack-protection/suspicious-ip-throttling
- OWASP Forgot Password Cheat Sheet：找回请求对存在/不存在账户返回一致消息和一致时间；令牌必须安全随机、足够长、安全存储、一次性并过期；重置后让用户正常登录，并撤销旧会话；不得通过找回请求锁定账户。
  https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html
- Supabase Password-based Auth：生产环境的密码邮件流程需要 SMTP；默认邮件服务适合测试，生产建议自定义 SMTP。
  https://supabase.com/docs/guides/auth/passwords
- 腾讯云 SES 官方概述：支持控制台、API 和 SMTP，适合事务邮件。当前项目可以直接通过 SMTP 使用，不需要迁移到 Supabase Auth。
  https://cloud.tencent.com/document/product/1288/47445

以下为针对 LearningMaster 的设计建议，不是上述厂商的内部规则。

## 一、登录错误与限流

### 统一 429 响应

后端将限流异常统一为：

```json
{
  "success": false,
  "error": {
    "code": "RATE_LIMITED",
    "message": "尝试次数过多，请稍后再试"
  }
}
```

同时返回 `Retry-After`。前端优先显示后端 message，并兼容现有 slowapi 的 `detail` 响应；不再显示 `API Error`。如果能取得等待时间，可附加“请约 X 分钟后再试”，默认文案保持“尝试次数过多，请稍后再试”。

401 继续使用“邮箱或密码错误”，不区分邮箱不存在、密码错误或账户禁用，避免用户枚举。

### 修正真实客户端 IP

- 只信任来自受信反向代理的 `X-Forwarded-For`，取第一个客户端 IP。
- 非受信来源忽略该头，防止伪造。
- 后端只监听 localhost/容器内网，受信代理范围通过环境变量配置。
- 登录与注册分别计数；参数格式错误的请求不进入密码失败计数。

### 双维度渐进限流

建议初始阈值，上线后按日志调整：

| 维度 | 建议规则 | 目的 |
| --- | --- | --- |
| 邮箱规范化 + 客户端 IP | 15 分钟失败 5 次，暂停 5 分钟；继续失败逐步升至 15、30、60 分钟 | 防止针对单账户撞密码，避免一开始长期锁定 |
| 邮箱全局 | 1 小时失败 10 次，暂停 15 分钟；允许安全找回密码 | 防止攻击者换 IP，降低账户拒绝服务风险 |
| 客户端 IP | 15 分钟失败 30 次，暂停 30 分钟 | 防止密码喷洒和大量账户尝试 |
| 找回密码邮箱 | 每小时最多 3 封 | 防止邮件轰炸 |
| 找回密码 IP | 每小时最多 10 次请求 | 防止批量滥用 |
| 重置令牌提交 | 每 IP 每 15 分钟最多 5 次失败 | 防止令牌猜测 |

- 登录成功清除“邮箱 + IP”和“邮箱全局”的失败计数，但不清除 IP 高频攻击计数。
- 不默认永久封禁；长期封禁只用于人工确认的持续攻击。
- 持续异常再要求 CAPTCHA，不在首次登录增加摩擦。
- 计数持久化到数据库并使用原子更新，替代单机内存；当前单后端无需新增 Redis。

## 二、邮件找回密码

### 页面流程

1. 登录页增加“忘记密码？”。
2. 找回页输入邮箱，无论账户是否存在，都显示：“如果该邮箱已注册，我们会发送找回链接，请查收邮件。”
3. 邮件链接进入公开的重置页面，输入两次新密码。
4. 成功后显示“密码已更新，请使用新密码登录”，不自动登录。
5. 重置成功邮件只发送安全通知，不包含密码或新令牌。

### 接口

- `POST /api/auth/forgot-password`：接收邮箱，统一 200 响应；邮件异步发送，避免账户枚举和 SMTP 延迟阻塞。
- `POST /api/auth/reset-password`：接收令牌、新密码和确认密码；在一个数据库事务中校验并更新。
- 不为“校验令牌”增加不必要的公开接口，提交重置时一次性校验，减少令牌暴露和邮件扫描器误消费。

### 令牌与数据库

新增 `password_reset_tokens`：

- `id`
- `user_id`
- `token_hash`（只存 SHA-256 哈希，不存原始令牌）
- `created_at`
- `expires_at`
- `used_at`
- `requested_ip`

规则：

- 使用 `secrets.token_urlsafe(32)` 或更高强度随机值。
- 链接有效期 30 分钟、一次性使用。
- 新请求使用户此前未使用的找回令牌全部失效。
- 重置事务使用行锁，防止同一令牌被并发使用两次。
- 原始令牌不得写入应用日志、Trace、Analytics 或邮件通知以外的存储。
- 定期清理已过期且超过保留期的记录。

重置链接使用固定配置的生产域名和 HTTPS，例如：

`https://codemonkey666.space/reset-password#token=<原始令牌>`

令牌放在 URL fragment 中，避免随 HTTP 请求进入 nginx 日志。重置页使用 `Referrer-Policy: no-referrer`，不得从请求的 Host 头动态拼接收件链接。

### 撤销旧会话

为用户增加 `session_version`，JWT 增加对应版本声明。密码重置时递增版本，认证依赖校验版本，使旧 JWT 全部失效。第一版优先保证正确性，使用用户主键查询；如实测增加明显延迟，再设计可失效缓存，不能为了性能接受重置后旧会话长期有效。

### 邮件服务

优先腾讯云 SES SMTP：

- `SMTP_HOST`
- `SMTP_PORT`
- `SMTP_USERNAME`
- `SMTP_PASSWORD`
- `SMTP_USE_TLS`
- `MAIL_FROM`
- `PASSWORD_RESET_BASE_URL`

密钥只保存在服务器 `.env`，不进入 Git、发布包、浏览器或日志。配置发件域名及服务商要求的 SPF/DKIM，先向测试邮箱验证送达和垃圾箱表现，再开放入口。

本地和自动化测试使用 Mock SMTP 或 Mailpit，不发送真实邮件。

## 三、实施顺序

### 阶段 1：小范围修复

- 统一 429 响应和前端文案。
- 修正受信代理 IP 解析。
- 增加限流、找回和安全通知测试。

### 阶段 2：持久化渐进限流

- 增加认证失败计数表和原子操作。
- 实现账户/IP 双维度渐进策略、恢复时间和安全日志。
- Admin Trace 增加认证事件类型、匿名化 IP 和结果，不记录密码或令牌。

### 阶段 3：邮件找回

- 增加找回令牌表、会话版本、邮件服务和两个公开页面。
- 配置 SES SMTP 和发件域名。
- 先向管理员测试邮箱开放完整流程，再对所有用户开放。

### 阶段 4：按数据增强

- 对持续攻击增加 CAPTCHA、Admin 告警和人工封禁。
- 邮件发送改持久化 outbox/队列（若后台任务可靠性不足）。
- 评估 MFA，而不是用更复杂的密码规则替代 MFA。

## 四、验收测试

- 429 始终显示“尝试次数过多，请稍后再试”，并带正确恢复时间。
- 代理后不同用户 IP 独立计数，伪造 forwarded header 不能绕过。
- 登录成功清除账户失败计数，IP 高频攻击计数不会被清除。
- 服务重启后限流计数仍有效。
- 找回请求对存在/不存在账户的响应内容一致，且不泄露注册状态。
- 数据库没有原始找回令牌；令牌过期、重复使用、并发使用均失败。
- 重置后旧密码失效、新密码可登录、旧 JWT 和旧找回链接失效。
- 邮件不包含密码；邮件失败不泄露令牌，后台可定位原因。
- 全流程移动端可用，SMTP 故障时不会误导用户立即重试轰炸。
