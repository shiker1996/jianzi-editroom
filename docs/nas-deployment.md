# NAS 部署指南

适用于希望在 NAS 上运行单用户见字 Server 的用户。所有登录者共享同一工作区。需要支持 Linux 容器和 Docker Compose 的 NAS，建议先确认设备支持容器套件及足够的磁盘空间。首次构建需要访问镜像仓库、系统软件源和 npm。以下步骤使用源码构建镜像。

## 准备

1. 群晖在套件中心安装 Container Manager。威联通在 App Center 安装 Container Station。套件是否可用取决于机型和系统版本。
2. 将完整项目源码放到 NAS 的专用目录，例如 `/volume1/docker/jianzi` 或 `/share/Container/jianzi`。实际路径以设备为准。目录内应有 `Dockerfile` 和 `compose.yaml`。
3. 启用 SSH，使用有 Docker 权限的管理员账号登录，进入项目目录。以下命令在 NAS 的 SSH 终端运行。先确认 `docker compose version` 可用。部分系统需要管理员权限或使用套件提供的 Docker 命令路径。
4. 创建密码文件。将随机密码保存在密码管理器中，至少 12 个字符。

```sh
mkdir -p secrets
chmod 700 secrets
umask 077
openssl rand -base64 24 > secrets/workbench_password
```

容器内以 UID 1000 运行，必须能读取密码文件。若宿主机文件权限不允许，可在仅管理员可进入的 secrets 目录内将文件权限设为 644，或将文件归属设置为 UID 1000 并保持 600。不要把密码提交到 Git 或放在公开共享目录。

## 启动

先检查配置并启动服务。

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
docker compose logs --tail=100 jianzi rsshub
```

默认只将端口 8080 绑定到 NAS 的回环地址。RSSHub 仅在容器网络内访问。首次构建可能需要较长时间。

### 群晖图形界面

在 Container Manager 的“项目”中选择“新增”，填写项目名称，选用包含项目文件的目录，选择已有的 Compose 文件或在编辑器中导入配置，核对后构建并启动。密码文件须位于 Compose 文件旁的 secrets 目录。若当前版本无法处理本地 build 或文件型 secrets，使用上面的 SSH 命令启动，再在套件中查看容器。避免同时从两个入口创建同一套服务。

### 威联通图形界面

在 Container Station 的应用程序创建入口可通过 Compose YAML 创建多容器应用。使用此项目时需同时提供源码构建上下文和密码文件。若界面无法指定这些宿主机路径，使用 SSH 在源码目录运行上述命令。不同版本的菜单名称可能不同。查看容器日志确认两个服务均已启动。

## 访问工作台

### SSH 隧道

在自己的电脑执行下面的命令，替换账号和 NAS 地址。保持连接，浏览器打开 `http://localhost:8080`，使用密码文件中的密码登录。

```sh
ssh -N -L 8080:127.0.0.1:8080 admin@NAS_IP
```

### HTTPS 反向代理

为工作台准备独立域名和有效证书，例如 `https://jianzi.example.com`。在项目目录的 `.env` 中设置公开源，或在图形界面使用的 Compose 配置中填入同样的环境变量。

```dotenv
WORKBENCH_PUBLIC_ORIGIN=https://jianzi.example.com
```

执行 `docker compose up -d` 应用配置。在 NAS 的反向代理或已有的可信代理中，将 HTTPS 域名转发到 NAS 本机的 `http://127.0.0.1:8080`。代理必须保留浏览器的原始 Host 和 Origin 请求头，网关会校验它们。若套件代理会改写 Host，需在支持该设置的代理中显式设置原始 Host，或使用 SSH 隧道。

群晖可在 DSM 的登录门户设置中查找反向代理。威联通 QTS 5.2 可在“控制台 > 网络和文件服务 > 网络访问 > 反向代理”添加规则。菜单随版本变化。配置域名证书后，验证登录、刷新页面及保存操作。建议优先通过 VPN 或可信内网访问，避免直接将 NAS 管理端口暴露到公网。

## 持久化与备份

Compose 的 `workspace` 命名卷保存工作区及配置。项目名称变化可能导致使用新的卷，升级时保持项目名称一致。工作台 ZIP 主要备份数据库、配置和插件记录，文章与素材需另行备份。完整备份前停止服务，避免数据库写入期间归档。

```sh
mkdir -p backup
docker compose stop jianzi
docker compose run --rm --no-deps -T --entrypoint tar jianzi -C /workspace -czf - . > backup/workspace.tar.gz
docker compose start jianzi
```

检查命令退出状态和归档内容，确认备份成功后再清理旧备份。密码文件需单独安全备份。归档可能包含模型凭据，建议加密保存并限制访问。

## 恢复到新工作区

先保留原工作区和备份。在新目录准备相同版本的源码、密码文件及归档，使用新的 Compose 项目名以创建独立卷。下面的命令在新目录执行。确认目标项目尚未使用该名称。

```sh
docker compose -p jianzi-restore build jianzi
docker compose -p jianzi-restore run --rm --no-deps -T --entrypoint tar jianzi -C /workspace -xzf - < backup/workspace.tar.gz
docker compose -p jianzi-restore up -d --build
```

恢复后检查登录、文章、图片和配置。恢复测试与原实例不能同时占用 8080 端口，需先停止原服务或为新实例调整宿主机端口及公开源。确认数据完整后再切换访问入口。

## 常见问题

- 登录返回 403：检查浏览器地址是否与 `WORKBENCH_PUBLIC_ORIGIN` 一致，代理是否保留 Host 和 Origin。
- 登录后页面返回 502：查看 `docker compose logs jianzi`，等待业务服务启动完成。
- 密码文件无法读取：检查 NAS 文件权限、ACL 和容器 UID 1000 的读取权限。
- 构建失败：检查 NAS 架构、磁盘空间、DNS 和镜像仓库访问。使用 `docker compose build` 查看构建日志。
- RSSHub 采集失败：运行 `docker compose exec jianzi node scripts/runtime/test-rsshub-sources.mjs`，检查网络和站点限流。默认不配置浏览器采集。
- 更新：先备份，替换源码后执行 `docker compose up -d --build`。不要执行带 `-v` 的删除命令，以免删除工作区。

## 官方参考

- [群晖 Container Manager 项目管理](https://kb.synology.com/en-global/DSM/help/ContainerManager/docker_project)
- [威联通 Container Station 容器与应用创建](https://docs.qnap.com/operating-system/qne-network/1.0.x/en-us/container-creation-1A95801A.html)
- [威联通 QTS 反向代理设置](https://docs.qnap.com/operating-system/qts/5.2.x/en-us/configuring-reverse-proxy-rule-settings-0CE50167.html)
- [通用 Server 部署指南](server-deployment.md)
