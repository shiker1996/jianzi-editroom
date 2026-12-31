# 单用户 Server 部署

NAS 用户可参考 [NAS 部署指南](nas-deployment.md)。

## Docker

在仓库根目录创建 secrets/workbench_password，写入至少 12 字符的随机密码。该目录已加入 Git 忽略规则。限制密码文件的本机读取权限。

```bash
mkdir -p secrets
chmod 700 secrets
openssl rand -base64 24 > secrets/workbench_password
chmod 600 secrets/workbench_password
docker compose up -d --build
```

查看密码后访问 http://localhost:8080。Compose 默认仅映射宿主机回环地址。远程访问可使用 SSH 隧道，或在宿主机配置 HTTPS 反向代理，将原始 Host 转发到网关。使用域名时设置 WORKBENCH_PUBLIC_ORIGIN 为完整 HTTPS 源（例如 https://jianzi.example.com），重新执行 compose up。代理应覆盖客户端传入的转发头。不要直接公开未加密的 HTTP 端口。

Linux 上 Compose 的文件型 secret 保留宿主机文件权限。容器以 UID 1000 运行，需确保该 UID 能读取密码文件。可将文件归属设为 UID 1000 并保持 600 权限，或在仅宿主机管理员可进入的 secrets 目录内设文件权限为 644。

登录有效期为 12 小时，网关重启后需要重新登录。退出可向 /_server/logout 发起同源 POST。所有登录者共享同一工作台和数据。此模式面向单个可信使用者。

## Linux 源码运行

使用 Node.js 24 或以上版本，执行 npm ci。通过 WORKBENCH_PASSWORD_FILE 指定密码文件，设置 WORKBENCH_PUBLIC_ORIGIN 和 WORKBENCH_WORKSPACE_ROOT，执行 node scripts/runtime/server-gateway.mjs。默认网关监听 127.0.0.1:8080，内部服务监听 127.0.0.1:4317。端口可通过 WORKBENCH_GATEWAY_PORT 和 WORKBENCH_INTERNAL_PORT 调整。配置文件存放在 WORKBENCH_CONFIG_ROOT，建议与工作区指向同一持久化目录。

## 备份与迁移

Compose 的 workspace 卷保存工作区及配置。优先使用工作台的备份导出和恢复功能，恢复前先备份目标数据。也可停止服务后备份整个卷以保留完整文件，包括配置和 SQLite 文件。备份可能包含凭据，请加密保存并限制访问。迁移时在停止服务的目标卷恢复文件，确保 node 用户有读取和写入权限，再启动服务。升级前保留旧镜像及卷备份，回滚时使用对应版本的数据备份。

工作台内的 ZIP 主要包含数据库、配置和插件记录，文章与素材文件需另行备份。完整迁移建议停止工作台后归档整个 workspace 卷，并保留部署所需的密码文件。恢复到新卷后检查文件归属及数据库完整性。

## 限制

Compose 启动独立 RSSHub 容器，通过内部网络访问 `http://rsshub:1200`。RSSHub 不映射宿主机端口。设置 `WORKBENCH_RSSHUB_URL` 可指定外部服务，服务启停由部署环境管理。默认镜像不启用浏览器依赖。

验证非浏览器来源可在工作台容器中运行 `docker compose exec jianzi node scripts/runtime/test-rsshub-sources.mjs`。脚本检查 Solidot、Readhub 日报和 36 氪热榜，输出条目数及失败原因。外部站点可能限流或变更。

容器内仅网关对外监听，业务服务保持回环绑定。插件、模型凭据和外部服务仍按单用户权限运行。桌面模式继续使用原来的本机入口。RSSHub、浏览器渲染、外部 Agent 与各平台采集需要单独验证其依赖及网络配置。
