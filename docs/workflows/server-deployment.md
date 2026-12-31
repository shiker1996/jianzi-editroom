# 单用户 Server 部署流程

## 用户目标与范围

通过受密码保护的网关访问单用户工作台，使用持久化工作区。桌面入口独立保留。

## 入口与实现

- Docker 入口见 compose.yaml 和 Dockerfile。
- 网关见 scripts/runtime/server-gateway.mjs。
- 本机业务服务见 server.mjs。

## 阶段与数据流

1. 网关读取密码文件或环境变量，校验公开源，启动回环业务服务。
2. 浏览器提交密码，网关校验来源和密码，签发限时 HttpOnly 会话 Cookie。
3. 网关校验会话并代理请求，业务服务继续执行本机边界与 CSRF 检查。
4. 数据写入工作区，备份恢复复用现有业务接口。
5. Compose 启动独立 RSSHub 服务，工作台通过 `WORKBENCH_RSSHUB_URL` 连接。外部服务不可用时报告错误，启停由部署环境负责。

## 入口间差异

桌面入口直接访问本机服务。Server 入口经过网关登录。两者复用业务服务，Server 暂不提供多用户隔离或远程 Agent 接入保证。

## 产物与验证

- 部署说明见 docs/server-deployment.md。
- 网关验证见 test/server-gateway.test.mjs。
- HTTPS 回环反代、会话 Cookie 和离线工作区文件迁移验证见 test/server-https-migration.test.mjs。测试使用本地测试证书和合成文章，不覆盖公网证书续期及实际域名代理配置。
- 数据库备份恢复验证见 test/server-backup-roundtrip.test.mjs。工作台 ZIP 与完整卷归档的覆盖范围见部署说明。
- 外部 RSSHub 生命周期验证见 test/rsshub-external.test.mjs，来源探测见 scripts/runtime/test-rsshub-sources.mjs。

## 变更触点

网关安全边界、容器配置、工作区路径及备份接口变更时复核本流程。
