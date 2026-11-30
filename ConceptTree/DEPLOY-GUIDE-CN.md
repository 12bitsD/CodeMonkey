# LearningMaster 腾讯云更新指南

## 发布范围

本更新只操作 `concepttree-backend` 和 `concepttree-frontend`。不会执行 `docker compose down`，不会重建 PostgreSQL，不会修改系统 nginx，也不会重启服务器或其他网站。

发布包不包含 `.env`。服务器现有环境变量、数据库和数据卷保持不动。

## 1. 上传发布包

本地文件：

`C:\Users\Victor\AppData\Local\Temp\learningmaster-release-20261103.tar.gz`

在腾讯云轻量服务器的「文件管理」中，把这个文件上传到服务器 `/tmp/learningmaster-release-20261103.tar.gz`。

## 2. 打开服务器终端

在腾讯云服务器页面点击「登录」，使用 OrcaTerm 免密登录。依次执行：

```bash
rm -rf /tmp/learningmaster-update
mkdir -p /tmp/learningmaster-update
tar -xzf /tmp/learningmaster-release-20261103.tar.gz -C /tmp/learningmaster-update
bash /tmp/learningmaster-update/deploy-learningmaster.sh preflight
```

如果 Docker 提示权限不足，在命令前加 `sudo`，例如：

```bash
sudo bash /tmp/learningmaster-update/deploy-learningmaster.sh preflight
```

预检只读。确认输出中的 `LearningMaster directory` 是现有项目目录，目标容器为 `concepttree-backend` 和 `concepttree-frontend`。如果提示找不到容器或身份检查失败，不要继续部署，把错误发给我。

## 3. 备份并部署

确认预检无误后执行：

```bash
bash /tmp/learningmaster-update/deploy-learningmaster.sh deploy /tmp/learningmaster-release-20261103.tar.gz
```

如果预检需要 `sudo`，这里同样加 `sudo`。

脚本会：

1. 在目标项目的 `.deploy-backups/<时间>` 备份当前源码和容器信息。
2. 覆盖 backend、frontend 和 docker-compose.yml，不覆盖 `.env`。
3. 只构建 backend/frontend。
4. 使用 `--no-deps` 只重建这两个容器。
5. 检查后端 `http://127.0.0.1:8000/health` 和前端 `http://127.0.0.1:18080/`。
6. 任一步失败立即停止，并显示备份位置。

## 4. 线上验收

脚本显示 `Deployment succeeded` 后：

1. 打开 LearningMaster 原有网址，不要打开其他网站做测试。
2. 检查首页、知识图谱和「我的学习」。
3. 进入一个 Deep Learn 节点，确认显示「概念 x / y」和「综合测试 x / y」。
4. 打开 Admin，确认概览指标能加载，Trace 显示用户、plan、node、session。
5. 可运行 `docker ps`，确认其他网站容器仍在运行。

## 5. 需要回滚时

先找到预检输出中的项目目录和部署输出中的备份目录。以下命令把两个路径替换为实际值：

```bash
cd /实际/LearningMaster目录
tar -xzf .deploy-backups/实际时间/source-before.tar.gz -C .
docker compose build backend frontend
docker compose up -d --no-deps backend frontend
curl -fsS http://127.0.0.1:8000/health
```

回滚同样不涉及 postgres、其他容器或系统 nginx。
