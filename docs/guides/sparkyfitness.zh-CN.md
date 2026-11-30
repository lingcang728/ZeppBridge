# 把 ZeppBridge 的记录同步到 SparkyFitness

[English](sparkyfitness.md)

如果你用 SparkyFitness 记饮食，可以把 Zepp 里的睡眠、运动和步数也放进去一起看。你在 ZeppBridge 连接 Zepp 账号，SparkyFitness 用一枚只读令牌从你自己的 ZeppBridge 导入记录。具体能看到什么，取决于手表记录了什么，以及 ZeppBridge 已经同步了哪些数据。

这项集成从 SparkyFitness v1.13.0 起以实验性功能提供。[发布说明](https://github.com/CodeWithCJ/SparkyFitness/releases/tag/v1.13.0)

## 1. 准备 SparkyFitness

- **第一次使用**。在常开的电脑、家用服务器或 NAS 上按 SparkyFitness 的 Docker 安装指南操作。能打开并登录 SparkyFitness 网页后，回来接着做第 2 步。[安装 SparkyFitness](https://codewithcj.github.io/SparkyFitness/install/docker-compose)
- **已经在用**。确认 SparkyFitness 服务端是 v1.13.0 或更新版本，然后直接做第 2 步。若 ZeppBridge 的 Docker 服务也已经在同步并提供只读访问，可以跳到[第 4 步](#4-在-sparkyfitness-里添加-zeppbridge)。

下面把两个服务放在同一台机器的 Docker 里运行。请在这台机器的终端执行命令，需要 Docker Compose、Git 和 OpenSSL。

## 2. 在 ZeppBridge 里找到一条近期记录

在电脑上打开 ZeppBridge 3.3.0 或更新版本，在「设置 → 账号与设备」连接你的 Zepp 账号并同步。找一晚最近 30 天内的睡眠，记下醒来的日期，或者记下一次近期运动的日期。[下载安装](../../README.zh-CN.md#下载安装)

准备交给服务器的登录信息。Windows 和 macOS 可以在 ZeppBridge 设置中点「打开数据文件夹」。Linux 的位置取决于安装方式。[查看 Linux 数据目录](linux.zh-CN.md#数据放在哪)

- **用 Zepp 官方授权**。在 macOS 或 Linux 的 ZeppBridge 桌面端使用文件存储完成授权。macOS 按凭据指南操作。Linux 用户先完全退出桌面版，再用 `ZEPPBRIDGE_CREDENTIAL_STORE=file zeppbridge` 启动已安装的应用。若你用 AppImage，把命令末尾的 `zeppbridge` 换成 AppImage 路径。授权后保留 `official.json` 和 `credentials.json`。[macOS 凭据指南](macos-credentials.zh-CN.md#改用文件存储)
- **用高级数据**。在桌面端连接「高级数据」。同步后保留 `auth.json`，并按 Docker 指南取得 App Token。Windows 桌面版把官方授权的令牌存进系统凭据管理器，只有 Windows 电脑的用户可以走高级数据这条路。[获取 App Token](docker.zh-CN.md#怎么把凭据送进去)

## 3. 在服务器上启动 ZeppBridge

在 Docker 所在的机器打开终端。下面以 ZeppBridge 3.3.0 为例。如果桌面端用的是更新版本，把下载命令里的标签换成桌面端的版本。

```sh
git clone --depth 1 --branch v3.3.0 https://github.com/lingcang728/ZeppBridge.git
cd ZeppBridge/packaging/docker
mkdir -m 700 -p data
```

1. 完全退出桌面版 ZeppBridge，在服务器的 `data/` 中放入同一账号的 `zepp.db`，以及上一步准备的文件。官方授权用 `official.json` 和 `credentials.json`。高级数据用 `auth.json`。
2. 在当前目录创建 `.env`，每项设置写一行。

   - `ZEPPBRIDGE_PULL_TOKEN=` 后面填入 `openssl rand -base64 33` 生成的拉取令牌。它相当于一把只读钥匙，接下来还要填到 SparkyFitness。
   - `TZ=` 后面填你所在的时区，例如 `TZ=Asia/Taipei`。
   - 用高级数据时，加一行 `ZEPPBRIDGE_APP_TOKEN=`，填入第 2 步取得的 App Token。
   - 若 `data/` 归当前用户所有，用 `id -u` 和 `id -g` 查看当前用户和组的编号。编号与默认的 1000 不同时，用 `ZEPPBRIDGE_UID=` 和 `ZEPPBRIDGE_GID=` 写入实际值。

   用 `chmod 600 .env` 将该文件设为仅自己可读写。如果复制了 `data/credentials.json`，也对它执行同样的权限设置。

3. 构建镜像、同步一次，再启动供 SparkyFitness 读取记录的服务：

   ```sh
   docker compose -p zeppbridge --profile sync build sync
   docker compose -p zeppbridge run --rm --entrypoint zeppbridge-cli -e ZEPPBRIDGE_CREDENTIAL_STORE=file sync sync --mode incremental --json
   docker compose -p zeppbridge --profile serve up -d
   docker compose -p zeppbridge --profile serve ps serve
   ```

   高级数据用 `ZEPPBRIDGE_CREDENTIAL_STORE=env`，把上面第二条命令里的 `file` 改成 `env`。看到同步命令成功结束、`serve` 显示为运行中，再继续下一步。

4. 在 NAS 的任务计划、cron 或 systemd 定时器里，从这个目录定时运行上面的第二条命令，让 ZeppBridge 继续从 Zepp 取新记录。把命令里的存储方式设成你刚刚同步成功时用的值。[Docker 定时执行](docker.zh-CN.md#定时执行)

## 4. 在 SparkyFitness 里添加 ZeppBridge

先打开 **SparkyFitness** 的 `docker-compose.yml`，在原有配置里合并下面的网络设置。保留 `sparkyfitness-server` 已有的网络和其他设置，只为它增加 `zeppbridge-internal`。如果你的 ZeppBridge 项目名不同，把 `name` 换成 `docker network ls` 中该项目实际创建的网络名。

```yaml
services:
  sparkyfitness-server:
    networks:
      - sparkyfitness-network
      - zeppbridge-internal

networks:
  zeppbridge-internal:
    external: true
    name: zeppbridge_zeppbridge-internal
```

在 **SparkyFitness 的目录**运行 `docker compose up -d sparkyfitness-server` 应用配置。两个服务现在可以在私有 Docker 网络里通信，ZeppBridge 的读取端口留在这个网络内部。

1. 登录 SparkyFitness 网页，打开 **Settings → External Providers**。
2. 点击 **Add New Data Provider**，选 **ZeppBridge (Amazfit / Zepp)**。
3. 在 **ZeppBridge URL** 填 `http://serve:43921`。在 **Pull token** 填前面生成的拉取令牌。
4. 打开 **Activate this provider**，点击 **Add Provider**。SparkyFitness 随即开始导入最近 30 天的记录。你可以在连接卡片上点 **Test connection** 检查地址和令牌。

## 5. 确认第一条记录

按之前记下的日期，在 **Check-In → Sleep** 找到醒来那天的睡眠，或在 **Diary → Exercise** 找到那次运动。看到同一条记录后，回到连接卡片的编辑页面，把 **Sync Frequency** 设为 **Hourly**（每小时）或 **Daily**（每天）。

### 遇到问题

- **连不上**。在连接卡片上运行 **Test connection**。核对地址开头的 `http://`、拉取令牌和私有网络。多人服务器上的普通账号需要管理员在 **Admin → Global Provider Settings** 开启 **Allow Private / LAN Recipe Providers**。
- **连接成功，记录没更新**。先在 Zepp App 确认手表已上传记录，再查看 ZeppBridge 的定时同步有没有成功。ZeppBridge 取到记录后，可以回到 SparkyFitness 的连接卡片点 **Sync**。
- **同一晚睡眠或同一次运动出现两次**。检查 Apple Health 或 Health Connect 是否也在给 SparkyFitness 导入同一批记录。为这些记录保留一种导入方式即可。

[查看 SparkyFitness 的 ZeppBridge 集成文档](https://github.com/CodeWithCJ/SparkyFitness/blob/v1.13.0/docs/src/features/settings/zeppbridge.md)
