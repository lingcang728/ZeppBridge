/**
 * 后端错误码 → 界面文案。
 *
 * 后端不按界面语言出文案：它只给一个稳定的 `err.*` 码和中文原文。这里按码取
 * 当前语言的说法，取不到才回落到那句中文。
 *
 * 上一版没有这一层，`toUserMessage` 把后端的中文字符串原样显示，于是英文界面
 * 上每一个后端错误都是中文——Reddit 上真实走通流程的用户就是被这个绊住的。
 *
 * 加后端错误码时这里必须同时补中英两份，`npm run i18n:check` 会挡住漏掉的
 * 那一半。码本身是契约，不要改名。
 */
import { defineMessages, messagesOf } from './index';

const messages = defineMessages(
  {
    /* —— core：从 ZeppBridgeError 抬上来的通用错误 —— */
    'err.core.network': '连不上 Zepp 区域，检查网络后重试',
    'err.autostart.read': '读不到开机自启的状态',
    'err.autostart.save': '开机自启的设置没能保存',
    'err.autostart.enable': '没能打开开机自启',
    'err.autostart.disable': '没能关闭开机自启',
    'err.autostart.not_ready': '应用还在准备数据，稍后再试',
    'err.core.needs_reauth': '认证已失效，重新连接 Zepp',
    'err.core.unavailable': '这个账号或区域没有这项数据',
    'err.core.retry_exhausted': 'Zepp 服务暂不可用，稍后重试',
    'err.core.http_status': 'Zepp 服务返回错误，稍后重试',
    // 传输层是成功的（HTTP 200），是报文自己写着不成功。在这之前这类响应会
    // 变成一句「数据无法解析」，用户既不知道该重新登录，也不知道该等。
    'err.core.cloud_rejected': 'Zepp 云端收到请求但拒绝了。反复出现的话，在设置里重新连接 Zepp 账号',
    'err.core.cancelled': '操作已取消',
    'err.core.auth': '认证出错了',
    // 无头环境（服务器、容器）才会撞上的三种。桌面上极少见到，但它们必须有
    // 自己的码：命令行没有 i18n 层，只有按码才出得了英文——issue #40 那位
    // Linux 用户就是在英文命令行上收到了它们的中文原文。
    'err.headless.no_credential_store':
      '这台机器上没有可用的系统密钥环（GNOME Keyring / KWallet）。无头服务器和容器通常没有。'
      + '可以设 ZEPPBRIDGE_CREDENTIAL_STORE=file 把令牌以 0600 写在数据目录里，'
      + '或者用 ZEPPBRIDGE_CREDENTIAL_STORE=env 配合 ZEPPBRIDGE_APP_TOKEN 交进来。',
    'err.headless.schema_upgrade':
      '本机数据库的版本比这个程序旧，而只读连接升不了级。启动一次桌面应用，'
      + '或者在无头环境跑一次 zeppbridge-cli reprocess——两条路都会在升级前自动备份。',
    'err.headless.program_outdated':
      '读库的命令行 / MCP 比桌面应用旧，认不出这个版本的数据库。多半是 AI 工具里还登记着旧版：'
      + '在设置里重新连接这个 AI 工具（Claude Desktop 重新生成并安装 ZeppBridge.mcpb），'
      + '删掉旧的扩展或指向旧安装目录的登记，再重启 AI 工具。',
    'err.push.config_unreadable':
      '读不了推送目标的配置文件（data 里的 push/targets.json）。检查文件权限后重试。',
    'err.push.config_invalid':
      '推送目标的配置文件格式不对：目标编号只能用小写字母、数字和连字符且不能重复，保留天数要在 1–365 之间。',
    'err.push.config_has_secret':
      '推送目标的配置文件里出现了密钥字段。密钥只能放进凭据库，不能写在配置文件里；删掉那个字段后重新填一次密钥。',
    'err.push.credential_store_unnamed':
      '当前的凭据存储（环境变量模式）只能放一个令牌，存不下推送目标的密钥。改用系统凭据库或 ZEPPBRIDGE_CREDENTIAL_STORE=file。',
    'err.push.credential_store_failed':
      '推送目标的密钥没能读写凭据库。检查凭据库是否锁定或被系统策略限制。',
    'err.push.secrets_missing':
      '凭据库里没有这个推送目标的密钥，或者读出来不完整。重新填一次密钥。',
    'err.push.pa_write_key_malformed':
      '写入密钥的格式不对。请从你的站点重新复制完整的写入密钥。',
    'err.push.pa_tenant_mismatch':
      '写入密钥和站点编号对不上：它属于另一个站点。',
    'err.push.pa_data_key_malformed':
      '数据密钥的格式不对（应当是 32 字节）。请从你的站点重新复制完整的数据密钥。',
    'err.push.site_invalid':
      '推送地址不可用：必须是 https 的域名地址，不能是 IP 地址，也不能带账号密码、? 或 # 参数。',
    'err.push.connection_code_invalid':
      '连接码不对：要把整段连接码贴进来，里面应当有 dk 和 writeKey 两项。',
    'err.push.not_configured':
      '还没有设置推送目标。',
    'err.push.companion_not_found':
      '这台电脑上没找到能接过来的 ZeppBridge Cloud 设置（要有站点地址，并且凭据管理器里有它的上传密钥）。',
    'err.push.state_unwritable':
      '无法在数据目录里写推送记录（push 文件夹）。检查数据目录的写入权限。',
    'err.push.no_local_data':
      '本地还没有数据库，没有可推送的数据。先同步一次。',
    'err.push.local_data_unavailable':
      '本地数据库此刻读不了，这一轮没有推送，下次同步后会再试。',
    'err.push.coordinates_found':
      '要推送的内容里出现了坐标，这一轮已停止推送。轨迹默认不推送；请把这个问题反馈给作者。',
    'err.push.upload_failed':
      '推送到你的站点没有成功，这一轮没传完的部分下次同步后会重试。',
    'err.headless.token_not_in_store':
      '账号信息在，但凭据里没有对应的令牌。数据库能跨机器拷贝，令牌不能——'
      + '它在原来那台机器的凭据管理器里。重新登录一次。',
    'err.core.credential_store':
      '无法访问凭据存储。检查钥匙串是否锁定、系统策略、存储配置和文件权限。'
      + '网页登录和手填 Token 用同一个存储，换登录方式绕不过存储故障。'
      + 'macOS 钥匙串或 Linux 密钥环不可用时，可按 README 的凭据存储指南，'
      + '用 ZEPPBRIDGE_CREDENTIAL_STORE=file 启动应用，再重新登录；'
      + '此方式会将令牌明文保存到仅当前用户可读写的文件中。',
    'err.core.invalid_host': '不安全的 Zepp 区域地址',
    'err.core.config': '配置有问题，需要先改一下',
    'err.core.timed_out': '这一轮同步用完了时间，剩下的下次接着做',
    'err.core.busy': '另一个写入操作正在进行，等它结束',
    'err.core.account_mismatch':
      '这个数据库里已经是另一个 Zepp 账号的数据，没有写入当前账号。要换账号，请先关掉 ZeppBridge，把 data 文件夹移走或改名，再重新连接',
    'err.core.parse': 'Zepp 返回的数据无法解析',
    'err.core.database': '本地数据库暂不可用',
    'err.core.io': '读写本地文件失败',
    'err.core.unknown': '出了点问题',
    // 前端自己的码：后端就绪门等超过一分钟（大库恢复 / 迁移）。后端真就绪后页面会自己重读。
    'err.app.starting': '本地数据还在准备，稍等片刻会自动刷新',

    /* —— 连接与认证 —— */
    'err.auth.sync_init_failed': '无法初始化同步，检查认证区域后重试',
    'err.auth.fresh_start_failed': '没能准备新的数据文件夹，现有数据没有变动',
    'err.auth.verify_network': '认证验证失败：连不上 Zepp 服务，检查网络后重试',
    'err.auth.verify_needs_reauth': '认证验证失败：认证已失效，重新保存认证信息',
    'err.auth.verify_failed': '认证验证失败',

    /* —— 网页登录 —— */
    'err.login.waiting': '在弹出窗口完成 Zepp 登录',
    'err.login.fallback_page': '正在打开备用登录页',
    'err.login.extracting': '已读取登录凭据，正在确认区域',
    'err.login.verifying': '正在验证账号',
    'err.login.connected': '已连接 Zepp 账号',
    'err.official.browser': '没能打开系统浏览器。请点「复制授权链接」，粘到浏览器地址栏里打开，在那里同意授权；这边会自动连上。',
    'err.open_url.failed': '没能打开系统浏览器，检查默认浏览器设置后重试',
    'err.open_url.not_allowed': '只能打开 https 链接',
    'err.letters.client_init_failed': '无法初始化寄信连接，重启应用后再试',
    'err.letters.save_failed': '回信没能存到本机，检查磁盘空间后重试',
    'err.letters.attachment_invalid': '附图打不开或太大，换一张再寄',
    'err.letters.sample_missing': '这次运动没有存原始报文，附不了结构样本；换一次运动试试',
    'err.letters.sample_too_large': '这次运动的结构样本太大，没有寄出；换一次运动试试',
    'err.letters.invalid': '这封回信对应的版本不对，没有寄出',
    'err.letters.empty': '回信是空的，写几句再寄',
    'err.feedback.toast_failed': '系统通知没能发出',
    'err.export.my_records': '没能写出这份文件，换个位置再试',
    'err.import.source': '不认识的导入来源',
    'err.import.too_large': '文件太大（超过 64 MB）。Strava 和 Apple 健康请选整个导出包',
    'err.import.not_recognized': '这份文件不是所选来源的导出，换一种来源再试',
    'err.import.read': '读不了这份文件，确认它没被别的程序占着',
    'err.import.xunji_no_key': '还没填训记的 Key',
    'err.import.xunji_key_invalid': '这不像训记的 Key，复制时别带空格',
    'err.import.xunji_store_unnamed': '当前的凭据存储不能保存训记的 Key',
    'err.import.xunji_store_failed': '训记的 Key 没能存进系统凭据库',
    'err.import.xunji_auth': '训记不认这个 Key，到训记 App 里重新申请一个',
    'err.import.xunji_network': '连不上训记，检查网络再试',
    'err.import.xunji_rate_limited': '训记说请求太频繁，等一分钟再试',
    'err.import.xunji_upstream': '训记那边出错了，稍后再试',
    'err.body_entry.time': '时间不对',
    'err.body_entry.empty': '至少填一项',
    'err.body_entry.future': '不能记在以后',
    'err.body_entry.metric': '这一项不能手动录入',
    'err.body_entry.range': '数值超出了合理范围',
    'err.body_entry.taken': '这个时间已经有一次称重',
    'err.food.time': '时间不对',
    'err.food.empty': '一样食物都没有',
    'err.food.name': '写上吃了什么',
    'err.food.future': '不能记在以后',
    'err.food.amount': '份数或吃下的比例不对',
    'err.food.range': '数值超出了合理范围',
    'err.food.field': '有一项的写法不认识',
    'err.food.photo': '这张图片读不了，换一张 JPEG、PNG、HEIC 或 WebP',
    'err.food.barcode': '条码不对，核对一下数字',
    'err.food.product_missing': 'Open Food Facts 里还没有这个商品',
    'err.food.lookup_busy': 'Open Food Facts 现在忙，过一分钟再试',
    'err.food.lookup_network': '连不上 Open Food Facts，稍后再试',
    'err.strength_log.empty': '还没有记下任何一组',
    'err.strength_log.time': '训练时间不对',
    'err.strength_log.future': '不能记在以后',
    'err.strength_log.exercise': '有个动作认不出来',
    'err.strength_log.range': '数值超出了合理范围',
    'err.strength_log.overlap': '这段时间已经录过一次训练',
    'err.strength_log.missing': '这条记录已经不在了',
    'err.strength_log.template_name': '给模板起个名字',
    'err.strength_log.templates_full': '模板太多了，先删几个',
    'err.ai_task.bad_prompt_file': '这不是能用的 .zbprompt 文件（格式不对、来自更新的版本，或者没有提示词）',
    'err.ai_task.prompt_export': '没能导出 .zbprompt，检查桌面能不能写入',
    'err.ai_task.prompt_import': '读不了这个文件（太大或打不开）',
    'err.letters.rejected': '服务端没有收下这封回信，可能需要升级应用',
    'err.mcp_writes.stale': '这条记录之后又被改过，不能照 AI 改之前的样子撤回；请到对应页面手动改',
    'err.mcp_writes.missing': '这次改动已经撤销过，或者找不到了',
    'err.mcp.cli_missing': 'MCP 程序旁边没有 zeppbridge-cli，AI 没法替你同步；请在 ZeppBridge 里点同步',
    'err.official.denied': '你没有同意授权，ZeppBridge 什么也没拿到',
    'err.official.rejected': 'Zepp 没有接受这次授权，重试',
    'err.official.expired': '这次授权已过期，重新点一次授权',
    'err.official.timeout': '授权等待超时，重新点一次授权',
    'err.official.busy':
      '授权服务暂时繁忙，这次授权没有记下来。请过一会儿回到应用重新授权。如果你的 Zepp 账号是用邮箱或手机号注册的，也可以先在应用里用密码登录。',
    'err.official.not_enabled': '官方授权服务尚未启用，稍后再试',
    'err.official.store': '官方授权成功了，但令牌没能存进系统凭据存储',
    'err.official.failed': '官方授权没有完成，稍后重试',
    'err.login.timeout': '登录超时，重试',
    'err.login.credentials_unreadable':
      '已经登录，但没能从登录窗口读到凭据。可以改用手动填写 App Token。',
    'err.login.region_probe_failed':
      '读到了凭据，但无法确认账号区域。重新登录，或改用手动填写 App Token。',
    'err.login.credentials_rejected': 'Zepp 拒绝了这次登录凭据，退出登录窗口后重新登录',
    'err.login.region_unreachable': '暂时连不上 Zepp 区域服务，检查网络后重试',
    'err.login.region_retrying': '暂时连不上 Zepp 区域服务，正在重试；登录窗口先留着，不用重新登录',
    'err.login.third_party_blocked':
      '高级数据只支持 Zepp 邮箱 / 手机号 + 密码登录，Google、Apple、微信、小米等第三方登录在这里用不了。用第三方登录的账号请改走官方授权。',
    'err.login.other_account':
      '这是另一个 Zepp 账号：刚才登录的和官方授权的不是同一个账号，没有写入任何数据。如果你当初用 Google、Apple 等第三方注册 Zepp，用同一个邮箱加密码登录会被 Zepp 当成新账号。',
    'err.official.other_account':
      '这是另一个 Zepp 账号：官方授权的和高级数据登录的不是同一个账号，没有保存这次授权。如果你当初用 Google、Apple 等第三方注册 Zepp，用同一个邮箱加密码登录会被 Zepp 当成新账号。',
    'err.official.relay_unreachable':
      '浏览器那边可能已经授权了，但 ZeppBridge 连不上 zeppbridge.com 去领取结果。如果浏览器走了代理而 App 没走，请打开系统代理（或让代理软件接管所有应用），然后点「立即检查」。',
    'err.official.still_pending':
      '刚查过：中转站还没收到这次授权。请确认浏览器里已经点了同意，并看到了授权成功的页面；如果那是之前另一次的授权页，请重新点一次授权。',
    'err.official.browser_not_opened':
      '授权页好像没有在浏览器里打开。如果浏览器没弹出来，请点「复制授权链接」，粘到浏览器地址栏里打开；这边会自动连上。',
    'err.backfill.start_too_early':
      '补拉起点太早：最多只能补拉最近 3650 天',
    'err.login.bad_url': '登录地址无效',
    'err.login.window_failed': '无法打开登录窗口',
    'err.login.page_load_failed': '登录页加载失败，请检查网络或代理后重试',
    'err.login.tls_failed': '无法验证登录页证书，请检查系统时间、证书和代理或 VPN 后重试',
    'err.login.window_busy': '上一个登录窗口还没关完，稍等一下再试',
    'err.login.state_unavailable': '应用状态不可用',
    'err.login.cancelled': '登录已取消',
    'err.login.sync_init_failed': '登录成功了，但同步初始化失败',

    /* —— 同步与补拉 —— */
    'err.sync.not_connected': '尚未连接 Zepp，先完成连接',
    'err.sync.not_verified': '先完成连接验证，再同步最近数据',
    'err.sync.not_verified_probe': '先完成连接验证，再探测数据能力',
    'err.sync.not_verified_backfill': '先完成连接验证，再补拉历史',
    'err.sync.history_days_out_of_range': '同步天数超出允许范围',
    'err.sync.history_beyond_retention': '超出保留期的历史会被清掉，请先选择「一直保留」',
    'err.sync.deferred_compaction': '正在压缩历史报文省磁盘空间，本次云端同步稍后自动重试',
    'err.sync.deferred_replay': '正在用本地原始报文重建派生数据，本次云端同步稍后自动重试',
    'err.sync.deferred_busy': '另一个写入操作正在进行，本次云端同步稍后自动重试',
    'err.local.maintenance_compaction': '正在压缩历史报文，完成后自动重试',
    'err.local.maintenance_replay': '正在用本地原始报文重建数据，完成后自动重试',
    'err.backfill.bad_start_date': '补拉起点日期无效，需要 YYYY-MM-DD',
    'err.backfill.no_canonical_records': '云端返回了报文，但没解析出可用记录',
    'err.backfill.partial_window': '这一块只写入部分数据，还需要重试',
    'err.backfill.start_in_future': '补拉起点不能晚于今天',
    'err.backup.restore_busy': '恢复还没执行：另一个写入操作正在进行。当前库没改动，下次启动再试。',
    'err.backup.restore_failed': '恢复没完成，当前库保持原样，下次启动再试。',
    'err.backup.not_found': '备份记录不存在或已删除',
    'err.transfer.export': '没能写出换机包，换个位置再试',
    'err.transfer.not_package': '这不是 ZeppBridge 的换机包',
    'err.transfer.damaged': '换机包不完整或已损坏，本机资料没有改动',
    'err.transfer.newer': '换机包来自更新的 ZeppBridge，请先升级再恢复',

    /* —— 能力状态 —— */
    'err.capability.not_synced': '尚未同步',
    'err.capability.needs_reauth': '需要重新认证',
    'err.capability.unverified': '能力尚未验证',
    'err.capability.unavailable': '能力不可用',
    'err.capability.unknown': '能力状态未知',
    'err.capability.other': '能力状态未知',

    /* —— 导出 —— */
    'err.export.empty_range': '这段时间没有可导出的记录',
    'err.export.convert_failed': '转换导出格式失败',
    'err.export.write_failed': '写入导出文件失败',
    'err.mcp.sidecar_missing': '这个版本没有附带 MCP 程序，到 GitHub 下载 zeppbridge-tools',
    'err.mcp.bundle_failed': '生成 Claude Desktop 扩展包失败',
    'err.export.path_required': '先选择保存位置',
    'err.export.path_not_absolute': '保存位置必须是绝对路径',
    'err.export.not_a_directory': 'FIT 导出需要一个目录，这里选中的是文件',

    /* —— 交给 AI —— */
    'err.handoff.prompt_required': '先填提示词',
    'err.handoff.empty_range': '这段时间没有可交接的记录',
    'err.handoff.mkdir_failed': '创建数据包导出目录失败',
    'err.handoff.write_failed': '写入脱敏 AI 数据失败',
    'err.handoff.encode_failed': '编码脱敏 AI 导出失败',

    /* —— 问题反馈 —— */
    'err.diagnostic.empty_report':
      '先选要反馈的问题类型，或写一句说明——否则这份报告里没有任何可处理的内容',
    'err.diagnostic.client_init_failed': '无法初始化错误报告连接',
    'err.diagnostic.send_failed': '错误报告发送失败，检查网络后重试',
    'err.diagnostic.http_error': '错误报告服务返回错误',
    'err.diagnostic.rate_limited':
      '短时间内提交了太多份报告，过一会儿再试。已交过的不会丢，也不用重复提交。',
    'err.diagnostic.bad_response': '错误报告服务返回了无法识别的结果',

    /* —— 其它 —— */
    'err.workout.not_found': '运动记录不存在',
    'err.workout_fit.not_fit': '这不是一个能读懂的 .fit 文件',
    'err.workout_fit.too_large': '文件太大，不像是一次运动的 .fit',
    'err.workout_fit.read_failed': '读不了这个文件',
    'err.workout_fit.no_activity': '这个 .fit 里没有运动记录（没有逐点数据，也没有圈）',
    'err.workout_fit.start_mismatch': '这个 .fit 的开始时间和这条运动差了 5 分钟以上，不像是同一次运动',
    'err.workout_fit.original_missing': '找不到修正前的运动明细。若有修正前的备份或原始运动文件，可从那里找回。',
    'err.workout_fit.multiple_activities': '请用只包含一次运动的 FIT 文件进行修正',
    'err.trim.invalid_range': '至少要剪掉 1 秒、留下 1 分钟',
    'err.trim.no_series': '这场运动没有逐秒数据，裁剪后的距离和配速算不出来',
    'err.sleep.not_found': '这条睡眠记录不存在，可能已经随同步更新',
    'err.workout.gpx_clipboard': '无法将 GPX 复制到剪贴板',
    'err.workout.gpx_no_route': '这次运动没有可导出的 GPS 轨迹点',
    'err.prefs.retention_out_of_range': '保留天数必须在 1 到 365 天之间',
    'err.storage.write_busy': '另一个 ZeppBridge 写入操作正在进行，等它结束',
    'err.storage.write_lock_unavailable': '无法建立写入锁，检查数据文件夹的权限',
    'err.storage.worker_failed': '后台数据库任务被中断',
    'err.local_api.token_unavailable': '无法读取本机 API 凭据',
    'err.local_api.token_rotate_failed': '无法重新生成本机 API 凭据',
    'err.local_api.port_in_use': '本机 API 端口已被其他程序占用',
    'err.local_api.bind_failed': '无法启动本机 API',
    'err.local_api.thread_failed': '无法启动本机 API 线程',
    'err.local_api.state_write_failed': '无法保存本机 API 开关状态',
    'err.web.unsupported': '网页版没有这个操作，请使用桌面应用',
    'err.web.bad_arguments': '请求的参数不对，刷新页面后重试',
    'err.data_folder.open_failed': '打开数据文件夹失败',
    'err.data_folder.unsupported_os': '打开数据文件夹仅支持 Windows/macOS',
    'err.cloud.unsupported': '云端组件只在 Windows 上可用',
    'err.cloud.not_configured': '还没有云端组件的配置，先填站点并保存',
    'err.cloud.site_invalid': '站点地址不对：只填域名（如 example.com），或完整的 https:// 网址',
    'err.cloud.days_invalid': '保留天数和摘要天数要在 1–365 之间',
    'err.cloud.bin_dir_invalid': '这个文件夹里没有 zeppbridge-cli',
    'err.cloud.data_dir_invalid': '数据文件夹要是一个已经存在的文件夹的完整路径',
    'err.cloud.uploader_not_found': '没找到云端组件的上传脚本（run.ps1、setup.ps1、upload.mjs）',
    'err.cloud.config_unreadable': '云端组件的 config.json 读不出来，先修好或删掉它',
    'err.cloud.config_write_failed': '没能写入云端组件的配置',
    'err.cloud.pwsh_missing': '没找到 PowerShell 7（pwsh），云端组件需要它',
    'err.cloud.busy': '上一个云端操作还没结束',
    'err.cloud.timeout': '云端组件没有在时限内完成',
    'err.cloud.run_failed': '云端组件运行失败，详情见它的日志',
    'err.cloud.label_invalid': '名字只能用字母、数字、- 和 _，最多 32 个字符',
    'err.cloud.open_failed': '没能打开',
    'err.update.localappdata_missing': 'Windows LOCALAPPDATA 路径不可用',
    'err.update.launch_failed': '新版本已就位，但没能启动，手动打开一次',
    'err.update.unsafe_data_location': '无法确认数据目录在更新后保留，已停止安装。退出 ZeppBridge，把 app 包内的 data 完整复制到用户的 Application Support 目录，修正 ZEPPBRIDGE_DATA_DIR 后重试。不要删除旧数据。',
    'err.update.check_failed': '检查新版本失败，下次打开会再查',
    'err.update.download_failed': '下载新版本失败（或签名对不上），下次打开会重新下载',
    'err.update.not_ready': '新版本还没下载好',
    'err.update.apply_failed': '没能开始更新，稍后再试',
    'err.update.package_invalid': '更新包内容不对，已放弃这次更新',
    'err.update.swap_failed': '替换程序文件失败，已恢复原样',
    'err.update.install_failed': '安装新版本失败',
    /* —— ai_tasks（P3 命令与附件/授权） —— */
    'err.ai_task.invalid': '任务内容不符合要求，检查输入',
    'err.ai_task.note_too_long': '「关于你」的备注太长了（最多 4000 字），删短一些再试',
    'err.ai_task.prompt_too_long': '问题太长了（最多 16000 字），删短一些再试',
    'err.ai_task.not_found': '分析任务不存在或已删除',
    'err.ai_task.workout_not_found': '选中的运动在本机不存在',
    'err.ai_task.write_failed': '交接文件写入失败',
    'err.ai_task.attachment_missing': '附件文件已不在原位置',
    'err.ai_handoff.file': '找不到要交出去的文件',
    'err.ai_handoff.provider': '目标 AI 不在允许列表里',
    'err.ai_handoff.unsupported': '这个系统上还不能把文件放进剪贴板',
    'err.ai_handoff.clipboard': '剪贴板正被别的程序占用，稍后再试',
    'err.ai_template.invalid': '模板内容不符合要求，检查输入',
    'err.ai_template.not_found': '模板不存在或已删除',
    'err.ai_template.builtin_readonly': '内置模板只读，另存为用户模板',

    /* —— MCP 访问范围（stdio 工具的调用方是模型；这两份是给人看的兜底） —— */
    'err.mcp.scope_denied': '这条查询超出了开放给 MCP 的任务范围',
    'err.mcp.scope_no_grants': '还没有任务开放给 MCP。在任务页把任务标为「开放给 MCP」后再试',

    /* —— 训练计划 —— */
    'err.training_plan.draft_not_found': '找不到这份计划草稿',
    'err.training_plan.rest_unparsable': '休息日的日期、就寝时间或睡眠目标无法解析',
    'err.training_plan.rest_outside_range': '休息日不在计划日期范围内',
    'err.training_plan.draft_closed': '这份计划草稿已经发过或丢掉了',
    'err.training_plan.publish_not_found': '找不到这次推送的记录',
    'err.training_plan.rejected': 'Zepp 没有接受这份计划，手表上的计划没有变',
    'err.training_plan.format': '训练计划的结构不对，没有保存',
    'err.training_plan.invalid': '这份计划没通过校验，没有发送',
    'err.training_plan.ai_publish_disabled': '没有允许 AI 直接发布训练计划',
    'err.training_plan.needs_clear_confirmation': '这次发布会清空手表上的一段计划，需要你在 ZeppBridge 里确认',
    'err.coach_notes.empty': '内容是空的',
    'err.coach_notes.too_long': '一条最多 500 字',
    'err.coach_notes.stale': '这一条已经处理过或删掉了',
    'err.coach_notes.export': '导出教练档案失败',
    'err.logbook.invalid': '填的内容不对，检查一下再存',
    'err.strength.invalid': '这个动作不能这样改，检查一下名字和归并到哪个动作',
    'err.body_age.birth': '出生年月不对，重新选一下',
    'err.body_age.window': '时间窗口只能是 30、90 或 180 天',
    'err.body_age.lab_date': '抽血日期不对，不能晚于今天',
    'err.body_age.lab_range': '有一项超出了合理范围，检查一下数字和单位',
    'err.logbook.gear_taken': '这个 Zepp 鞋编号已经认到另一双鞋上了',
    'err.rings.save': '年轮图片没存下来，看看图片文件夹能不能写',
  },
  {
    /* —— core —— */
    'err.core.network': "Could not reach the Zepp region — check your network and retry",
    'err.autostart.read': 'Could not read the start-at-login setting',
    'err.autostart.save': 'Could not save the start-at-login setting',
    'err.autostart.enable': 'Could not turn on start at login',
    'err.autostart.disable': 'Could not turn off start at login',
    'err.autostart.not_ready': 'The app is still preparing its data — try again in a moment',
    'err.core.needs_reauth': 'Sign-in expired — reconnect to Zepp',
    'err.core.unavailable': "This account or region does not provide that data",
    'err.core.retry_exhausted': 'Zepp temporarily unavailable — retry shortly',
    'err.core.http_status': 'Zepp returned an error — retry shortly',
    'err.core.cloud_rejected':
      'Zepp received the request but refused it. If it keeps happening, reconnect the Zepp account in Settings',
    'err.core.cancelled': 'Cancelled',
    'err.core.auth': 'Authentication error',
    'err.headless.no_credential_store':
      'No system credential store on this machine (GNOME Keyring / KWallet) — headless servers and containers usually have none. '
      + 'Set ZEPPBRIDGE_CREDENTIAL_STORE=file to write the token 0600 into the data directory, '
      + 'or ZEPPBRIDGE_CREDENTIAL_STORE=env with ZEPPBRIDGE_APP_TOKEN.',
    'err.headless.schema_upgrade':
      'The local database is older than this build, and a read-only connection cannot upgrade it. '
      + 'Launch the desktop app once, or run zeppbridge-cli reprocess on the headless machine — '
      + 'both back up before upgrading.',
    'err.headless.program_outdated':
      'The CLI / MCP reading the database is older than the desktop app and cannot read this database version. '
      + 'Usually an AI tool still points at an old copy: reconnect that tool in Settings '
      + '(for Claude Desktop, generate and install ZeppBridge.mcpb again), remove the old extension '
      + 'or any entry pointing at an old install folder, then restart the AI tool.',
    'err.push.config_unreadable':
      'The push target configuration (push/targets.json in the data folder) could not be read. Check its file permissions and try again.',
    'err.push.config_invalid':
      'The push target configuration is malformed: target ids use lowercase letters, digits and hyphens and must be unique, and retention days must be 1–365.',
    'err.push.config_has_secret':
      'The push target configuration contains a secret field. Secrets belong in the credential store, not in the file; remove that field and enter the secret again.',
    'err.push.credential_store_unnamed':
      'The current credential store (environment-variable mode) holds a single token and cannot store push target secrets. Use the system credential store or ZEPPBRIDGE_CREDENTIAL_STORE=file.',
    'err.push.credential_store_failed':
      'The push target secret could not be read from or written to the credential store. Check that it is unlocked and allowed by system policy.',
    'err.push.secrets_missing':
      'The credential store has no complete secret for this push target. Enter the secret again.',
    'err.push.pa_write_key_malformed':
      'The write key is malformed. Copy the full write key from your site again.',
    'err.push.pa_tenant_mismatch':
      'The write key does not match the site id: it belongs to another site.',
    'err.push.pa_data_key_malformed':
      'The data key is malformed (it should be 32 bytes). Copy the full data key from your site again.',
    'err.push.site_invalid':
      'The push address cannot be used: it must be an https address with a domain name, not an IP address, and must not contain a user name, password, ? or #.',
    'err.push.connection_code_invalid':
      'That connection code doesn\'t look right. Paste the whole code; it should contain both dk and writeKey.',
    'err.push.not_configured':
      'No push destination has been set up yet.',
    'err.push.companion_not_found':
      'No ZeppBridge Cloud setup to take over was found on this computer (it needs a site address and its upload key in Credential Manager).',
    'err.push.state_unwritable':
      'Push records could not be written to the data folder (push/). Check that the data folder is writable.',
    'err.push.no_local_data':
      'There is no local database yet, so there is nothing to push. Sync first.',
    'err.push.local_data_unavailable':
      'The local database could not be read right now. Nothing was pushed this round; it will try again after the next sync.',
    'err.push.coordinates_found':
      'Coordinates appeared in the content to be pushed, so this round was stopped. Routes are never pushed by default; please report this to the author.',
    'err.push.upload_failed':
      'Pushing to your site did not complete. What did not go through will be retried after the next sync.',
    'err.headless.token_not_in_store':
      "Account details are here, but the credential store has no token for them. "
      + "A database copies between machines; a token does not — it lives in the original "
      + "machine's credential store. Sign in again.",
    'err.core.credential_store':
      'Could not access the credential store. Check it is unlocked, allowed by system policy, '
      + 'correctly configured and has the right file permissions. Web sign-in and manual entry '
      + 'use the same store — switching methods cannot bypass a storage failure. '
      + 'If macOS Keychain or the Linux keyring is unavailable, follow the credential storage guide '
      + 'in the README: launch with ZEPPBRIDGE_CREDENTIAL_STORE=file, then sign in again. '
      + 'This saves the token as plaintext readable only by your user.',
    'err.core.invalid_host': 'Unsafe Zepp region address',
    'err.core.config': 'Configuration needs fixing first',
    'err.core.timed_out': 'This sync ran out of time; the rest will continue next time',
    'err.core.busy': 'Another write is in progress — wait for it to finish',
    'err.core.account_mismatch':
      'This database already holds another Zepp account\'s data, so nothing was written for this account. To switch accounts, quit ZeppBridge, move or rename the data folder, then connect again',
    'err.core.parse': "Could not parse Zepp's response",
    'err.core.database': 'Local database temporarily unavailable',
    'err.core.io': 'Local file read/write failed',
    'err.core.unknown': 'Something went wrong',
    'err.app.starting': 'Local data is still being prepared — this will refresh on its own shortly',

    /* —— connect & auth —— */
    'err.auth.sync_init_failed': "Could not init sync — check the account region and retry",
    'err.auth.fresh_start_failed': 'Could not prepare a new data folder; your current data is unchanged',
    'err.auth.verify_network':
      "Verification failed: could not reach Zepp — check your network and retry",
    'err.auth.verify_needs_reauth':
      'Verification failed: credentials expired — save them again',
    'err.auth.verify_failed': 'Verification failed',

    /* —— web login —— */
    'err.login.waiting': 'Finish signing in to Zepp in the pop-up window',
    'err.login.fallback_page': 'Opening the alternate sign-in page',
    'err.login.extracting': 'Credentials read. Confirming your region',
    'err.login.verifying': 'Verifying the account',
    'err.login.connected': 'Connected to your Zepp account',
    'err.official.browser': 'Couldn’t open your browser. Choose “Copy authorization link”, paste it into your browser’s address bar and approve there — the app connects on its own.',
    'err.open_url.failed': "Could not open the system browser — check your default browser and retry.",
    'err.open_url.not_allowed': 'Only https links can be opened.',
    'err.letters.client_init_failed': 'Could not set up the connection for sending letters. Restart the app and try again.',
    'err.letters.save_failed': 'Your reply could not be saved on this computer. Check free disk space and retry.',
    'err.letters.attachment_invalid': 'One of the images could not be read or is too large. Try another one.',
    'err.letters.sample_missing': 'No raw data was stored for this workout, so its structure sample cannot be attached. Try another workout.',
    'err.letters.sample_too_large': "This workout's structure sample is too large and was not sent. Try another workout.",
    'err.letters.invalid': 'This reply points at the wrong version and was not sent.',
    'err.letters.empty': 'Your reply is empty — write a few words first.',
    'err.feedback.toast_failed': 'The system notification could not be shown.',
    'err.export.my_records': 'Couldn’t write that file. Try another location.',
    'err.import.source': 'Unknown import source.',
    'err.import.too_large': 'That file is too large (over 64 MB). For Strava and Apple Health, pick the whole export archive.',
    'err.import.not_recognized': 'That file isn’t an export from the source you chose. Try another source.',
    'err.import.read': 'Couldn’t read that file. Make sure no other program has it open.',
    'err.import.xunji_no_key': 'Paste your Xunji key first.',
    'err.import.xunji_key_invalid': 'That doesn’t look like a Xunji key. Copy it without spaces.',
    'err.import.xunji_store_unnamed': 'The current credential store can’t keep a Xunji key.',
    'err.import.xunji_store_failed': 'Couldn’t save the Xunji key in the system credential store.',
    'err.import.xunji_auth': 'Xunji rejected this key. Get a new one in the Xunji app.',
    'err.import.xunji_network': 'Couldn’t reach Xunji. Check the network and try again.',
    'err.import.xunji_rate_limited': 'Xunji asked to slow down. Try again in a minute.',
    'err.import.xunji_upstream': 'Xunji returned an error. Try again later.',
    'err.body_entry.time': 'That time isn’t valid.',
    'err.body_entry.empty': 'Fill in at least one value.',
    'err.body_entry.future': 'A weigh-in can’t be in the future.',
    'err.body_entry.metric': 'That value can’t be entered by hand.',
    'err.body_entry.range': 'A value is outside the plausible range.',
    'err.body_entry.taken': 'There’s already a weigh-in at that time.',
    'err.food.time': 'That time isn’t valid.',
    'err.food.empty': 'There’s nothing to save yet.',
    'err.food.name': 'Say what you ate.',
    'err.food.future': 'A meal can’t be in the future.',
    'err.food.amount': 'The servings or the share eaten isn’t valid.',
    'err.food.range': 'A value is outside the plausible range.',
    'err.food.field': 'One of the fields isn’t recognised.',
    'err.food.photo': 'That image can’t be read. Try a JPEG, PNG, HEIC or WebP.',
    'err.food.barcode': 'That barcode isn’t valid. Check the digits.',
    'err.food.product_missing': 'Open Food Facts doesn’t have this product yet.',
    'err.food.lookup_busy': 'Open Food Facts is busy. Try again in a minute.',
    'err.food.lookup_network': 'Couldn’t reach Open Food Facts. Try again later.',
    'err.strength_log.empty': 'No sets logged yet.',
    'err.strength_log.time': 'That training time isn’t valid.',
    'err.strength_log.future': 'A workout can’t be in the future.',
    'err.strength_log.exercise': 'One of the exercises isn’t recognised.',
    'err.strength_log.range': 'A value is outside the plausible range.',
    'err.strength_log.overlap': 'You’ve already logged a workout in that time.',
    'err.strength_log.missing': 'This entry no longer exists.',
    'err.strength_log.template_name': 'Give the template a name.',
    'err.strength_log.templates_full': 'Too many templates. Delete a few first.',
    'err.ai_task.bad_prompt_file': 'That isn’t a usable .zbprompt file (wrong format, from a newer version, or no prompt).',
    'err.ai_task.prompt_export': 'Couldn’t export the .zbprompt. Check that the desktop is writable.',
    'err.ai_task.prompt_import': 'Couldn’t read that file (too large or can’t be opened).',
    'err.letters.rejected': 'The server did not accept this reply. You may need to update the app.',
    'err.mcp_writes.stale': 'This record was changed again afterwards, so it can’t be rolled back to how it was before the AI change. Edit it on its own page.',
    'err.mcp_writes.missing': 'This change was already undone, or it can’t be found.',
    'err.mcp.cli_missing': 'zeppbridge-cli is not next to the MCP program, so the AI can’t sync for you. Sync from ZeppBridge instead.',
    'err.official.denied': 'You did not grant access — ZeppBridge received nothing.',
    'err.official.rejected': 'Zepp did not accept this authorization — retry.',
    'err.official.expired': 'This authorization expired — start it again.',
    'err.official.timeout': 'Authorization timed out — start it again.',
    'err.official.busy':
      'The authorization service is temporarily busy, so this attempt wasn’t recorded. Go back to the app and authorize again in a while. If your Zepp account was created with an email or phone number, you can sign in with your password in the app in the meantime.',
    'err.official.not_enabled': 'Zepp authorization service not enabled yet — try again later.',
    'err.official.store': 'Authorized, but the token could not be saved to the system credential store.',
    'err.official.failed': 'Zepp authorization did not complete — try again later.',
    'err.login.timeout': 'Sign-in timed out. Try again',
    'err.login.credentials_unreadable':
      "Signed in, but credentials could not be read from the sign-in window. Enter an App Token manually instead.",
    'err.login.region_probe_failed':
      "Credentials read, but the account region could not be confirmed. Sign in again, or enter an App Token manually.",
    'err.login.credentials_rejected':
      'Zepp rejected these credentials. Sign out in the login window, then sign in again',
    'err.login.region_unreachable':
      "Could not reach the Zepp region service — check your network and retry",
    'err.login.region_retrying':
      "Cannot reach the Zepp region service — retrying. The sign-in window stays open; no need to sign in again",
    'err.login.third_party_blocked':
      'Advanced data only supports signing in with a Zepp email or phone number and password — Google, Apple, WeChat and Xiaomi sign-in don’t work here. If you sign in to Zepp with one of those, use official authorization instead.',
    'err.login.other_account':
      'This is a different Zepp account: the account you just signed in with isn’t the one you authorized officially, so nothing was saved. If you created your Zepp account with Google, Apple or another third party, signing in with the same email and a password counts as a new Zepp account.',
    'err.official.other_account':
      'This is a different Zepp account: the account you authorized isn’t the one signed in for advanced data, so this authorization wasn’t saved. If you created your Zepp account with Google, Apple or another third party, signing in with the same email and a password counts as a new Zepp account.',
    'err.official.relay_unreachable':
      'Your browser may already show the authorization as done, but ZeppBridge can’t reach zeppbridge.com to collect it. If your browser uses a proxy and the app doesn’t, turn on the system proxy (or let your proxy tool cover all apps), then choose “Check now”.',
    'err.official.still_pending':
      'Just checked: the relay hasn’t received this authorization yet. Make sure you approved it in the browser and saw the success page. If that page came from an earlier attempt, start the authorization again.',
    'err.official.browser_not_opened':
      'The authorization page doesn’t seem to have opened. If no browser window appeared, choose “Copy authorization link” and paste it into your browser’s address bar — the app connects on its own.',
    'err.backfill.start_too_early':
      'Backfill start is too early — at most the last 3650 days can be backfilled',
    'err.login.bad_url': 'Invalid sign-in address',
    'err.login.window_failed': "Could not open sign-in window",
    'err.login.page_load_failed': 'Could not load the sign-in page. Check your network or proxy and try again.',
    'err.login.tls_failed': 'Could not verify the sign-in page certificate. Check your clock, trusted certificates and proxy or VPN, then try again.',
    'err.login.window_busy':
      'The previous sign-in window is still closing — wait a moment and retry',
    'err.login.state_unavailable': 'App state unavailable',
    'err.login.cancelled': 'Sign-in cancelled',
    'err.login.sync_init_failed': "Signed in, but sync could not be initialized",

    /* —— sync & backfill —— */
    'err.sync.not_connected': 'Not connected to Zepp yet — connect first',
    'err.sync.not_verified': 'Verify the connection before syncing recent data',
    'err.sync.not_verified_probe': 'Verify the connection before probing capabilities',
    'err.sync.not_verified_backfill': 'Verify the connection before backfilling history',
    'err.sync.history_days_out_of_range': 'Sync days outside the allowed range',
    'err.sync.history_beyond_retention': 'History beyond the retention period will be deleted. Select “Forever” first.',
    'err.sync.deferred_compaction':
      'Compacting stored payloads to save disk space — this sync retries automatically',
    'err.sync.deferred_replay':
      'Rebuilding derived data from local payloads — this sync retries automatically',
    'err.sync.deferred_busy':
      'Another write is in progress — this sync retries automatically',
    'err.local.maintenance_compaction': 'Compacting stored payloads — retries automatically when done',
    'err.local.maintenance_replay': 'Rebuilding data from local payloads — retries automatically when done',
    'err.backfill.bad_start_date': 'Invalid backfill start date — needs YYYY-MM-DD',
    'err.backfill.no_canonical_records':
      'The cloud returned a payload, but no usable records were parsed',
    'err.backfill.partial_window':
      'Only part of this window was written — a retry is still needed',
    'err.backfill.start_in_future': 'Backfill start cannot be later than today',
    'err.backup.restore_busy':
      'Restore did not run — another write is in progress. Current library unchanged; retried at next launch',
    'err.backup.restore_failed':
      'Restore did not finish. Current library unchanged; retried at next launch',
    'err.backup.not_found': 'Backup record does not exist or was deleted',
    'err.transfer.export': 'Couldn’t write the transfer file. Try another location.',
    'err.transfer.not_package': 'This is not a ZeppBridge transfer file',
    'err.transfer.damaged': 'The transfer file is incomplete or damaged. Your data is unchanged.',
    'err.transfer.newer': 'This transfer file comes from a newer ZeppBridge. Update first, then restore.',

    /* —— capabilities —— */
    'err.capability.not_synced': 'Not synced yet',
    'err.capability.needs_reauth': 'Needs re-authentication',
    'err.capability.unverified': 'Not verified yet',
    'err.capability.unavailable': 'Unavailable',
    'err.capability.unknown': 'Status unknown',
    'err.capability.other': 'Status unknown',

    /* —— export —— */
    'err.export.empty_range': 'No records in this range to export',
    'err.export.convert_failed': "Could not convert to the requested format",
    'err.export.write_failed': "Could not write the export file",
    'err.mcp.sidecar_missing': 'This build does not include the MCP program; download zeppbridge-tools from GitHub',
    'err.mcp.bundle_failed': 'Could not create the Claude Desktop extension',
    'err.export.path_required': 'Pick a save location first',
    'err.export.path_not_absolute': 'Save location must be an absolute path',
    'err.export.not_a_directory':
      'FIT export needs a folder — the selected path is a file',

    /* —— hand to AI —— */
    'err.handoff.prompt_required': 'Write a prompt first',
    'err.handoff.empty_range': 'No records in this range to hand off',
    'err.handoff.mkdir_failed': "Could not create the export folder",
    'err.handoff.write_failed': "Could not write the de-identified AI data",
    'err.handoff.encode_failed': "Could not encode the de-identified AI export",

    /* —— feedback —— */
    'err.diagnostic.empty_report':
      "Pick a problem type or write a note first — otherwise the report has nothing actionable",
    'err.diagnostic.client_init_failed': "Could not initialize the report connection",
    'err.diagnostic.send_failed': "Could not send the report — check your network and retry",
    'err.diagnostic.http_error': 'The report service returned an error',
    'err.diagnostic.rate_limited':
      'Too many reports in a short time — retry later. Ones already sent are kept; no need to resend.',
    'err.diagnostic.bad_response': 'The report service returned an unreadable response',

    /* —— misc —— */
    'err.workout.not_found': 'Workout record does not exist',
    'err.workout_fit.not_fit': 'This is not a .fit file ZeppBridge can read',
    'err.workout_fit.too_large': 'This file is too large to be a single workout .fit',
    'err.workout_fit.read_failed': 'Could not read this file',
    'err.workout_fit.no_activity': 'This .fit has no activity in it (no records and no laps)',
    'err.workout_fit.start_mismatch': 'This .fit starts more than 5 minutes away from this workout — it does not look like the same session',
    'err.workout_fit.original_missing': 'The original workout details are missing. An earlier backup or the original activity file may contain them.',
    'err.workout_fit.multiple_activities': 'Use a FIT file with one session to correct this workout',
    'err.trim.invalid_range': 'Cut at least 1 second and keep at least 1 minute',
    'err.trim.no_series': 'This workout has no second-by-second data, so the trimmed distance and pace can’t be worked out',
    'err.sleep.not_found': 'This sleep record no longer exists; a sync may have replaced it',
    'err.workout.gpx_clipboard': 'Could not copy GPX to the clipboard',
    'err.workout.gpx_no_route': 'This workout has no GPS track points to export',
    'err.prefs.retention_out_of_range': 'Retention must be between 1 and 365 days',
    'err.storage.write_busy': 'Another ZeppBridge write is in progress — wait for it to finish',
    'err.storage.write_lock_unavailable':
      "Could not create the write lock — check data folder permissions",
    'err.storage.worker_failed': 'Background database task was interrupted',
    'err.local_api.token_unavailable': "Could not read the local API credential",
    'err.local_api.token_rotate_failed': "Could not regenerate the local API credential",
    'err.local_api.port_in_use': 'Local API port already in use by another program',
    'err.local_api.bind_failed': "Could not start the local API",
    'err.local_api.thread_failed': "Could not start the local API thread",
    'err.local_api.state_write_failed': "Could not save the local API on/off state",
    'err.web.unsupported': 'Not available in the browser. Use the desktop app',
    'err.web.bad_arguments': 'The request was not valid. Reload the page and try again',
    'err.data_folder.open_failed': "Could not open the data folder",
    'err.data_folder.unsupported_os': 'Opening the data folder supports Windows/macOS only',
    'err.cloud.unsupported': 'The cloud component only works on Windows',
    'err.cloud.not_configured': 'The cloud component has no settings yet. Enter a site and save first.',
    'err.cloud.site_invalid': 'That site isn’t right: enter a bare domain (like example.com) or a full https:// address',
    'err.cloud.days_invalid': 'Days kept and summary days must be between 1 and 365',
    'err.cloud.bin_dir_invalid': 'That folder doesn’t contain zeppbridge-cli',
    'err.cloud.data_dir_invalid': 'The data folder must be the full path of a folder that exists',
    'err.cloud.uploader_not_found': 'Couldn’t find the cloud component’s upload scripts (run.ps1, setup.ps1, upload.mjs)',
    'err.cloud.config_unreadable': 'The cloud component’s config.json can’t be read. Fix it or delete it first.',
    'err.cloud.config_write_failed': 'Couldn’t write the cloud component’s settings',
    'err.cloud.pwsh_missing': 'PowerShell 7 (pwsh) wasn’t found; the cloud component needs it',
    'err.cloud.busy': 'The previous cloud action hasn’t finished yet',
    'err.cloud.timeout': 'The cloud component didn’t finish in time',
    'err.cloud.run_failed': 'The cloud component failed. Its log has the details.',
    'err.cloud.label_invalid': 'Names can only use letters, digits, - and _, up to 32 characters',
    'err.cloud.open_failed': 'Couldn’t open it',
    'err.update.localappdata_missing': 'Windows LOCALAPPDATA path unavailable',
    'err.update.launch_failed': 'The new version is in place but did not start; open it once by hand',
    'err.update.unsafe_data_location': 'Installation stopped — the data location could not be verified as safe after update. Quit ZeppBridge, copy any in-bundle data folder to your user Application Support folder, fix ZEPPBRIDGE_DATA_DIR, and retry. Do not delete the old data.',
    'err.update.check_failed': "Couldn't check for a new version; it will try again next launch",
    'err.update.download_failed': "Couldn't download the new version (or its signature didn't match); it will try again next launch",
    'err.update.not_ready': "The new version hasn't finished downloading",
    'err.update.apply_failed': "Couldn't start the update; try again later",
    'err.update.package_invalid': 'The update package was not what we expected, so this update was skipped',
    'err.update.swap_failed': "Couldn't replace the program files; everything was put back as it was",
    'err.update.install_failed': "Couldn't install the new version",
    /* —— ai_tasks (P3 commands & attachment/grant errors) —— */
    'err.ai_task.invalid': "Task input invalid — check the fields",
    'err.ai_task.note_too_long': 'Your “About you” note is too long (at most 4,000 characters). Shorten it and try again',
    'err.ai_task.prompt_too_long': 'The question is too long (at most 16,000 characters). Shorten it and try again',
    'err.ai_task.not_found': "Analysis task does not exist or was deleted",
    'err.ai_task.workout_not_found': "The selected workout does not exist locally",
    'err.ai_task.write_failed': "Could not write handoff files",
    'err.ai_task.attachment_missing': 'Attachment file no longer at its original location',
    'err.ai_handoff.file': 'Could not find the file to hand off',
    'err.ai_handoff.provider': 'That AI is not on the allow-list',
    'err.ai_handoff.unsupported': 'Copying files to the clipboard is not supported on this system yet',
    'err.ai_handoff.clipboard': 'Another app is using the clipboard — try again in a moment',
    'err.ai_template.invalid': "Template input invalid — check the fields",
    'err.ai_template.not_found': "Template does not exist or was deleted",
    'err.ai_template.builtin_readonly': 'Built-in templates are read-only — save as a user template',

    /* —— MCP access scope (the caller is a model; these are the human fallback) —— */
    'err.mcp.scope_denied': 'That request is outside the tasks shared with MCP',
    'err.mcp.scope_no_grants': 'No task is open to MCP yet — mark a task "open to MCP" on its page and retry',

    /* —— training plans —— */
    'err.training_plan.draft_not_found': 'This plan draft no longer exists',
    'err.training_plan.rest_unparsable': 'Cannot read the rest date, bedtime or sleep target',
    'err.training_plan.rest_outside_range': 'The rest date is outside the plan range',
    'err.training_plan.draft_closed': 'This plan draft was already sent or discarded',
    'err.training_plan.publish_not_found': 'No record of that push',
    'err.training_plan.rejected': 'Zepp did not accept this plan; the plan on your watch is unchanged',
    'err.training_plan.format': 'The training plan is malformed and was not saved',
    'err.training_plan.invalid': 'This plan did not pass validation and was not sent',
    'err.training_plan.ai_publish_disabled': 'AI is not allowed to publish training plans directly',
    'err.training_plan.needs_clear_confirmation': 'This would clear part of the plan on your watch; confirm it in ZeppBridge',
    'err.coach_notes.empty': 'The note is empty',
    'err.coach_notes.too_long': 'A note can be at most 500 characters',
    'err.coach_notes.stale': 'This note was already handled or deleted',
    'err.coach_notes.export': 'Could not export the coach notes',
    'err.logbook.invalid': 'Something in this entry is not valid — check it and save again',
    'err.strength.invalid': 'This exercise can’t be changed that way — check the name and the exercise it is merged into',
    'err.body_age.birth': 'That birth month isn’t valid. Pick it again',
    'err.body_age.window': 'The time window can only be 30, 90 or 180 days',
    'err.body_age.lab_date': 'That blood draw date isn’t valid. It can’t be in the future',
    'err.body_age.lab_range': 'One value is outside the plausible range. Check the number and its unit',
    'err.logbook.gear_taken': 'This Zepp shoe ID already belongs to another pair',
    'err.rings.save': 'Couldn’t save the rings image — check that your Pictures folder is writable',
  },
  {
    /* —— core —— */
    'err.core.network': 'No se pudo conectar con la región de Zepp: revisa tu red y reintenta',
    'err.autostart.read': 'No se pudo leer el estado del inicio automático',
    'err.autostart.save': 'No se pudo guardar la configuración de inicio automático',
    'err.autostart.enable': 'No se pudo activar el inicio automático',
    'err.autostart.disable': 'No se pudo desactivar el inicio automático',
    'err.autostart.not_ready': 'La app sigue preparando los datos. Inténtalo de nuevo en un momento.',
    'err.core.needs_reauth': 'Sesión caducada: reconéctate a Zepp',
    'err.core.unavailable': 'Esta cuenta o región no ofrece estos datos',
    'err.core.retry_exhausted': 'Servicio de Zepp no disponible temporalmente; reintenta más tarde',
    'err.core.http_status': 'El servicio de Zepp devolvió un error; reintenta más tarde',
    'err.core.cloud_rejected':
      'La nube de Zepp rechazó la solicitud. Si persiste, reconecta tu cuenta en Configuración',
    'err.core.cancelled': 'Operación cancelada',
    'err.core.auth': 'Error de autenticación',
    'err.headless.no_credential_store':
      'Este equipo no tiene almacén de credenciales del sistema (GNOME Keyring / KWallet). '
      + 'Los servidores sin interfaz y contenedores usualmente no lo tienen. Define '
      + 'ZEPPBRIDGE_CREDENTIAL_STORE=file para guardar el token con permisos 0600 en la carpeta de datos, '
      + 'o ZEPPBRIDGE_CREDENTIAL_STORE=env junto con ZEPPBRIDGE_APP_TOKEN.',
    'err.headless.schema_upgrade':
      'La base de datos local es más antigua que esta versión, y una conexión de solo lectura no '
      + 'puede actualizarla. Abre la app de escritorio una vez o ejecuta zeppbridge-cli reprocess en un '
      + 'equipo sin interfaz. Ambas opciones realizan una copia de seguridad antes de actualizar.',
    'err.headless.program_outdated':
      'La CLI / MCP que lee la base de datos es más antigua que la app de escritorio y no puede leer '
      + 'esta versión de la base de datos. Por lo general, una herramienta de IA sigue apuntando a una '
      + 'copia antigua: vuelve a conectarla en Configuración (en Claude Desktop, genera e instala '
      + 'ZeppBridge.mcpb de nuevo), elimina la extensión anterior o cualquier registro que apunte a una '
      + 'carpeta de instalación antigua y luego reinicia la herramienta de IA.',
    'err.push.config_unreadable':
      'No se pudo leer la configuración del destino de envío (push/targets.json en la carpeta de datos). '
      + 'Revisa los permisos del archivo y reintenta.',
    'err.push.config_invalid':
      'La configuración del destino de envío tiene un formato incorrecto: los ID de destino solo admiten '
      + 'letras minúsculas, dígitos y guiones y deben ser únicos, y los días de retención deben estar entre 1 y 365.',
    'err.push.config_has_secret':
      'La configuración del destino de envío contiene un campo de secreto. Los secretos deben ir en el '
      + 'almacén de credenciales, no en el archivo; elimina ese campo e ingresa el secreto de nuevo.',
    'err.push.credential_store_unnamed':
      'El almacén de credenciales actual (modo de variable de entorno) solo guarda un token y no puede '
      + 'almacenar secretos de destinos de envío. Usa el almacén de credenciales del sistema o ZEPPBRIDGE_CREDENTIAL_STORE=file.',
    'err.push.credential_store_failed':
      'No se pudo leer ni escribir el secreto del destino de envío en el almacén de credenciales. '
      + 'Revisa si está desbloqueado y permitido por las políticas del sistema.',
    'err.push.secrets_missing':
      'El almacén de credenciales no tiene un secreto completo para este destino de envío. Ingresa el secreto de nuevo.',
    'err.push.pa_write_key_malformed':
      'La clave de escritura tiene un formato incorrecto. Vuelve a copiar la clave de escritura completa desde tu sitio.',
    'err.push.pa_tenant_mismatch':
      'La clave de escritura no coincide con el ID del sitio: pertenece a otro sitio.',
    'err.push.pa_data_key_malformed':
      'La clave de datos tiene un formato incorrecto (debe ser de 32 bytes). Vuelve a copiar la clave de datos completa desde tu sitio.',
    'err.push.site_invalid':
      'La dirección de envío no se puede usar: debe ser una dirección https con un nombre de dominio, '
      + 'no una dirección IP, y no debe contener usuario, contraseña, ? ni #.',
    'err.push.connection_code_invalid':
      'Ese código de conexión no parece correcto. Pega el código completo; debe incluir dk y writeKey.',
    'err.push.not_configured':
      'Aún no se ha configurado ningún destino de envío.',
    'err.push.companion_not_found':
      'No se encontró ninguna configuración de ZeppBridge Cloud para importar en este equipo (necesita una dirección del sitio y su clave de subida en el Administrador de credenciales).',
    'err.push.state_unwritable':
      'No se pudieron escribir los registros de envío en la carpeta de datos (push/). Revisa que la carpeta de datos admita escritura.',
    'err.push.no_local_data':
      'Aún no hay una base de datos local, así que no hay nada que enviar. Sincroniza primero.',
    'err.push.local_data_unavailable':
      'No se pudo leer la base de datos local en este momento. No se envió nada en esta ronda; '
      + 'se volverá a intentar después de la próxima sincronización.',
    'err.push.coordinates_found':
      'Aparecieron coordenadas en el contenido a enviar, así que se detuvo esta ronda. Las rutas nunca se '
      + 'envían de forma predeterminada; por favor, reporta este problema al autor.',
    'err.push.upload_failed':
      'El envío a tu sitio no se completó. Lo que no se alcanzó a subir se reintentará después de la próxima sincronización.',
    'err.headless.token_not_in_store':
      'Los datos de la cuenta están presentes, pero el almacén no tiene su token. La '
      + 'base de datos puede copiarse entre equipos; el token no: reside en el almacén de credenciales '
      + 'del equipo original. Inicia sesión de nuevo.',
    'err.core.credential_store':
      'No se pudo acceder al almacén de credenciales. Revisa si está bloqueado, restringido por políticas del sistema, '
      + 'mal configurado o con permisos erróneos. El inicio de sesión web y el ingreso manual '
      + 'usan el mismo almacén, por lo que cambiar el método no soluciona la falla. '
      + 'Si el Llavero de macOS o el llavero de Linux no están disponibles, consulta la guía en el README: '
      + 'inicia la app con ZEPPBRIDGE_CREDENTIAL_STORE=file y vuelve a iniciar sesión; '
      + 'así los tokens se guardan en texto plano accesible solo por tu usuario.',
    'err.core.invalid_host': 'Dirección de región de Zepp no segura',
    'err.core.config': 'Configuración con problemas; corrígela primero',
    'err.core.timed_out': 'Esta sincronización se quedó sin tiempo; el resto seguirá la próxima vez',
    'err.core.busy': 'Otra escritura en curso; espera a que termine',
    'err.core.account_mismatch':
      'Esta base de datos ya contiene datos de otra cuenta de Zepp, así que no se escribió nada de esta cuenta. Para cambiar de cuenta, cierra ZeppBridge, mueve o renombra la carpeta data y vuelve a conectar',
    'err.core.parse': 'Respuesta de Zepp no interpretable',
    'err.core.database': 'Base de datos local no disponible temporalmente',
    'err.core.io': 'Error al leer o escribir un archivo local',
    'err.core.unknown': 'Ocurrió un problema',
    'err.app.starting': 'Los datos locales aún se están preparando; se actualizará solo en un momento',

    /* —— connect & auth —— */
    'err.auth.sync_init_failed': 'No se pudo inicializar la sincronización: revisa tu región y reintenta',
    'err.auth.fresh_start_failed': 'No se pudo preparar una carpeta de datos nueva; tus datos actuales no cambiaron',
    'err.auth.verify_network':
      'Fallo de verificación: sin conexión con Zepp. Revisa tu red y reintenta',
    'err.auth.verify_needs_reauth':
      'Fallo de verificación: credenciales caducadas. Vuelve a guardarlas',
    'err.auth.verify_failed': 'Fallo de verificación',

    /* —— web login —— */
    'err.login.waiting': 'Completa el inicio de sesión en Zepp en la ventana emergente',
    'err.login.fallback_page': 'Abriendo página de inicio de sesión alternativa',
    'err.login.extracting': 'Credenciales leídas; confirmando región',
    'err.login.verifying': 'Verificando cuenta',
    'err.login.connected': 'Conectado a tu cuenta de Zepp',
    'err.official.browser': 'No se pudo abrir el navegador. Elige «Copiar enlace de autorización», pégalo en la barra de direcciones del navegador y autoriza allí; la app se conecta sola.',
    'err.open_url.failed': 'No se pudo abrir el navegador. Revisa el navegador predeterminado y reintenta.',
    'err.open_url.not_allowed': 'Solo se pueden abrir enlaces https.',
    'err.letters.client_init_failed': 'No se pudo preparar la conexión para enviar cartas. Reinicia la app y reintenta.',
    'err.letters.save_failed': 'No se pudo guardar tu respuesta en este equipo. Revisa el espacio libre y reintenta.',
    'err.letters.attachment_invalid': 'Una de las imágenes no se pudo leer o es demasiado grande. Prueba con otra.',
    'err.letters.sample_missing': 'Este entreno no tiene datos brutos guardados, así que no se puede adjuntar su muestra de estructura. Prueba con otro.',
    'err.letters.sample_too_large': 'La muestra de estructura de este entreno es demasiado grande y no se envió. Prueba con otro entreno.',
    'err.letters.invalid': 'Esta respuesta apunta a una versión incorrecta y no se envió.',
    'err.letters.empty': 'La respuesta está vacía: escribe unas palabras primero.',
    'err.feedback.toast_failed': 'No se pudo mostrar la notificación del sistema.',
    'err.export.my_records': 'No se pudo escribir el archivo. Prueba otra ubicación.',
    'err.import.source': 'Origen de importación desconocido.',
    'err.import.too_large': 'El archivo es demasiado grande (más de 64 MB). Para Strava y Apple Salud, elige el archivo de exportación completo.',
    'err.import.not_recognized': 'Ese archivo no es una exportación del origen elegido. Prueba con otro origen.',
    'err.import.read': 'No se pudo leer el archivo. Comprueba que ningún otro programa lo tenga abierto.',
    'err.import.xunji_no_key': 'Primero pega tu clave de Xunji.',
    'err.import.xunji_key_invalid': 'Eso no parece una clave de Xunji. Cópiala sin espacios.',
    'err.import.xunji_store_unnamed': 'El almacén de credenciales actual no puede guardar la clave de Xunji.',
    'err.import.xunji_store_failed': 'No se pudo guardar la clave de Xunji en el almacén de credenciales del sistema.',
    'err.import.xunji_auth': 'Xunji rechazó esta clave. Pide una nueva en la app de Xunji.',
    'err.import.xunji_network': 'No se pudo conectar con Xunji. Revisa la red e inténtalo de nuevo.',
    'err.import.xunji_rate_limited': 'Xunji pide ir más despacio. Inténtalo dentro de un minuto.',
    'err.import.xunji_upstream': 'Xunji devolvió un error. Inténtalo más tarde.',
    'err.body_entry.time': 'Esa hora no es válida.',
    'err.body_entry.empty': 'Rellena al menos un valor.',
    'err.body_entry.future': 'Un pesaje no puede estar en el futuro.',
    'err.body_entry.metric': 'Ese valor no se puede introducir a mano.',
    'err.body_entry.range': 'Hay un valor fuera del rango razonable.',
    'err.body_entry.taken': 'Ya hay un pesaje a esa hora.',
    'err.food.time': 'La hora no es válida.',
    'err.food.empty': 'Aún no hay nada que guardar.',
    'err.food.name': 'Escribe qué has comido.',
    'err.food.future': 'Una comida no puede estar en el futuro.',
    'err.food.amount': 'Las raciones o la parte comida no son válidas.',
    'err.food.range': 'Hay un valor fuera del rango razonable.',
    'err.food.field': 'No se reconoce uno de los campos.',
    'err.food.photo': 'No se puede leer esa imagen. Prueba con JPEG, PNG, HEIC o WebP.',
    'err.food.barcode': 'El código de barras no es válido. Revisa los dígitos.',
    'err.food.product_missing': 'Open Food Facts aún no tiene este producto.',
    'err.food.lookup_busy': 'Open Food Facts está saturado. Inténtalo en un minuto.',
    'err.food.lookup_network': 'No se pudo conectar con Open Food Facts. Inténtalo más tarde.',
    'err.body_age.birth': 'El mes de nacimiento no es válido. Vuelve a elegirlo',
    'err.body_age.window': 'El periodo solo puede ser de 30, 90 o 180 días',
    'err.body_age.lab_date': 'La fecha de extracción no es válida. No puede ser futura',
    'err.body_age.lab_range': 'Hay un valor fuera del rango razonable. Revisa el número y la unidad',
    'err.strength_log.empty': 'Todavía no hay ninguna serie.',
    'err.strength_log.time': 'La hora del entrenamiento no es válida.',
    'err.strength_log.future': 'Un entrenamiento no puede estar en el futuro.',
    'err.strength_log.exercise': 'No se reconoce uno de los ejercicios.',
    'err.strength_log.range': 'Hay un valor fuera del rango razonable.',
    'err.strength_log.overlap': 'Ya has registrado un entrenamiento a esa hora.',
    'err.strength_log.missing': 'Este registro ya no existe.',
    'err.strength_log.template_name': 'Ponle un nombre a la plantilla.',
    'err.strength_log.templates_full': 'Hay demasiadas plantillas. Borra alguna.',
    'err.ai_task.bad_prompt_file': 'No es un archivo .zbprompt válido (formato incorrecto, de una versión más nueva o sin pregunta).',
    'err.ai_task.prompt_export': 'No se pudo exportar el .zbprompt. Comprueba que se puede escribir en el escritorio.',
    'err.ai_task.prompt_import': 'No se pudo leer ese archivo (demasiado grande o no se puede abrir).',
    'err.letters.rejected': 'El servidor no aceptó esta respuesta. Puede que tengas que actualizar la app.',
    'err.mcp_writes.stale':
      'Este registro se volvió a modificar después, así que no se puede revertir a como estaba antes del cambio de la IA; edítalo en su propia página',
    'err.mcp_writes.missing': 'Este cambio ya se había deshecho o no se encuentra',
    'err.mcp.cli_missing':
      'zeppbridge-cli no está junto al programa MCP, así que la IA no puede sincronizar por ti; hazlo desde ZeppBridge',
    'err.official.denied': 'Acceso no concedido: ZeppBridge no recibió datos.',
    'err.official.rejected': 'Zepp rechazó la autorización; reintenta.',
    'err.official.expired': 'Autorización caducada: iníciala de nuevo.',
    'err.official.timeout': 'Autorización agotó el tiempo: iníciala de nuevo.',
    'err.official.busy':
      'El servicio de autorización está ocupado y este intento no se registró. Vuelve a la aplicación y autoriza de nuevo dentro de un rato. Si creaste tu cuenta de Zepp con correo o teléfono, mientras tanto puedes entrar con tu contraseña en la aplicación.',
    'err.official.not_enabled': 'Servicio de autorización de Zepp no disponible aún; reintenta más tarde.',
    'err.official.store': 'Autorizado, pero no se pudo guardar el token en el almacén de credenciales.',
    'err.official.failed': 'La autorización de Zepp no se completó; reintenta más tarde.',
    'err.login.timeout': 'Inicio de sesión agotó el tiempo; reintenta',
    'err.login.credentials_unreadable':
      'Sesión iniciada, pero no se pudieron leer las credenciales. Ingresa un App Token manualmente.',
    'err.login.region_probe_failed':
      'Credenciales leídas, pero no se pudo confirmar la región. Inicia sesión de nuevo o ingresa un App Token.',
    'err.login.credentials_rejected':
      'Zepp rechazó estas credenciales. Cierra sesión en la ventana y vuelve a iniciarla',
    'err.login.region_unreachable':
      'Sin conexión con el servicio de regiones de Zepp: revisa tu red y reintenta',
    'err.login.region_retrying':
      'Sin conexión con el servicio de regiones de Zepp; reintentando. La ventana sigue abierta, no es necesario reiniciar sesión',
    'err.login.third_party_blocked':
      'Los datos avanzados solo admiten iniciar sesión con correo o teléfono de Zepp y contraseña; Google, Apple, WeChat y Xiaomi no funcionan aquí. Si entras en Zepp con uno de ellos, usa la autorización oficial.',
    'err.login.other_account':
      'Es otra cuenta de Zepp: la cuenta con la que acabas de entrar no es la que autorizaste oficialmente, así que no se guardó nada. Si creaste tu cuenta de Zepp con Google, Apple u otro servicio, entrar con el mismo correo y una contraseña cuenta como una cuenta nueva.',
    'err.official.other_account':
      'Es otra cuenta de Zepp: la cuenta que autorizaste no es la que tiene sesión en los datos avanzados, así que no se guardó esta autorización. Si creaste tu cuenta de Zepp con Google, Apple u otro servicio, entrar con el mismo correo y una contraseña cuenta como una cuenta nueva.',
    'err.official.relay_unreachable':
      'Puede que el navegador ya muestre la autorización como hecha, pero ZeppBridge no logra conectar con zeppbridge.com para recogerla. Si el navegador usa un proxy y la app no, activa el proxy del sistema (o deja que tu herramienta de proxy cubra todas las apps) y elige «Comprobar ahora».',
    'err.official.still_pending':
      'Acabamos de comprobar: el intermediario aún no ha recibido esta autorización. Confirma que la aprobaste en el navegador y viste la página de éxito. Si esa página era de un intento anterior, vuelve a iniciar la autorización.',
    'err.official.browser_not_opened':
      'Parece que la página de autorización no se abrió. Si no apareció ninguna ventana del navegador, elige «Copiar enlace de autorización» y pégalo en la barra de direcciones; la app se conecta sola.',
    'err.backfill.start_too_early':
      'El inicio del historial es demasiado antiguo: como máximo se pueden recuperar los últimos 3650 días',
    'err.login.bad_url': 'Dirección de inicio de sesión no válida',
    'err.login.window_failed': 'No se pudo abrir la ventana de inicio de sesión',
    'err.login.page_load_failed': 'No se pudo cargar la página de inicio de sesión. Revisa la red o el proxy e inténtalo de nuevo.',
    'err.login.tls_failed': 'No se pudo verificar el certificado de inicio de sesión. Revisa la hora, los certificados y el proxy o la VPN.',
    'err.login.window_busy':
      'La ventana de inicio de sesión previa aún se está cerrando: espera un momento y reintenta',
    'err.login.state_unavailable': 'Estado de la app no disponible',
    'err.login.cancelled': 'Inicio de sesión cancelado',
    'err.login.sync_init_failed': 'Sesión iniciada, pero no se pudo inicializar la sincronización',

    /* —— sync & backfill —— */
    'err.sync.not_connected': 'Aún no estás conectado a Zepp: conéctate primero',
    'err.sync.not_verified': 'Verifica la conexión antes de sincronizar datos recientes',
    'err.sync.not_verified_probe': 'Verifica la conexión antes de sondear capacidades',
    'err.sync.not_verified_backfill': 'Verifica la conexión antes de recuperar el historial',
    'err.sync.history_days_out_of_range': 'Días de sincronización fuera del rango permitido',
    'err.sync.history_beyond_retention': 'Se borrará el historial que supere el plazo de conservación. Elige «Siempre» primero.',
    'err.sync.deferred_compaction':
      'Compactando registros para ahorrar espacio; esta sincronización se reintentará automáticamente',
    'err.sync.deferred_replay':
      'Reconstruyendo datos derivados desde registros locales; esta sincronización se reintentará automáticamente',
    'err.sync.deferred_busy':
      'Otra escritura en curso; esta sincronización se reintentará automáticamente',
    'err.local.maintenance_compaction': 'Compactando registros; se reintentará al terminar',
    'err.local.maintenance_replay': 'Reconstruyendo datos desde registros locales; se reintentará al terminar',
    'err.backfill.bad_start_date': 'Fecha de inicio de historial no válida: usa AAAA-MM-DD',
    'err.backfill.no_canonical_records':
      'La nube devolvió datos, pero no se hallaron registros utilizables',
    'err.backfill.partial_window':
      'Solo se guardó parte de este intervalo; requiere reintento',
    'err.backfill.start_in_future': 'La fecha de inicio no puede ser posterior a hoy',
    'err.backup.restore_busy':
      'Restauración pospuesta: otra escritura en curso. Base intacta; se reintentará al iniciar',
    'err.backup.restore_failed':
      'Restauración incompleta. Base intacta; se reintentará al iniciar',
    'err.backup.not_found': 'La copia de seguridad no existe o fue eliminada',
    'err.transfer.export': 'No se pudo escribir el archivo de traslado. Prueba otra ubicación.',
    'err.transfer.not_package': 'Este no es un archivo de traslado de ZeppBridge',
    'err.transfer.damaged': 'El archivo está incompleto o dañado. Tus datos no cambiaron.',
    'err.transfer.newer': 'Este archivo viene de una versión más reciente de ZeppBridge. Actualiza primero.',

    /* —— capabilities —— */
    'err.capability.not_synced': 'Aún sin sincronizar',
    'err.capability.needs_reauth': 'Requiere reautenticación',
    'err.capability.unverified': 'Aún sin verificar',
    'err.capability.unavailable': 'No disponible',
    'err.capability.unknown': 'Estado desconocido',
    'err.capability.other': 'Estado desconocido',

    /* —— export —— */
    'err.export.empty_range': 'Sin registros para exportar en este rango',
    'err.export.convert_failed': 'Error al convertir al formato solicitado',
    'err.export.write_failed': 'Error al escribir el archivo de exportación',
    'err.mcp.sidecar_missing': 'Esta versión no incluye el programa MCP; descarga zeppbridge-tools desde GitHub',
    'err.mcp.bundle_failed': 'No se pudo crear la extensión de Claude Desktop',
    'err.export.path_required': 'Elige una ruta para guardar el archivo',
    'err.export.path_not_absolute': 'La ruta de guardado debe ser absoluta',
    'err.export.not_a_directory':
      'La exportación FIT requiere una carpeta, no un archivo',

    /* —— hand to AI —— */
    'err.handoff.prompt_required': 'Escribe una instrucción primero',
    'err.handoff.empty_range': 'Sin registros en este rango para pasar a la IA',
    'err.handoff.mkdir_failed': 'No se pudo crear la carpeta para pasar a la IA',
    'err.handoff.write_failed': 'Error al guardar los datos anonimizados para la IA',
    'err.handoff.encode_failed': 'Error al codificar la exportación anonimizada para la IA',

    /* —— feedback —— */
    'err.diagnostic.empty_report':
      'Elige primero el tipo de problema o escribe una nota; si no, el reporte no trae nada procesable',
    'err.diagnostic.client_init_failed': 'No se pudo iniciar la conexión del reporte de error',
    'err.diagnostic.send_failed': 'No se pudo enviar el reporte de error; revisa tu red y reintenta',
    'err.diagnostic.http_error': 'El servicio de reportes de error devolvió un error',
    'err.diagnostic.rate_limited':
      'Demasiados reportes en poco tiempo; reintenta más tarde. Los ya enviados se conservan, no hace falta reenviarlos',
    'err.diagnostic.bad_response': 'El servicio de reportes de error devolvió algo irreconocible',

    /* —— misc —— */
    'err.workout.not_found': 'El registro de entrenamiento no existe',
    'err.workout_fit.not_fit': 'Esto no es un archivo .fit que ZeppBridge pueda leer',
    'err.workout_fit.too_large': 'El archivo es demasiado grande para un solo entrenamiento .fit',
    'err.workout_fit.read_failed': 'No se pudo leer este archivo',
    'err.workout_fit.no_activity': 'Este .fit no contiene ninguna actividad (ni registros ni vueltas)',
    'err.workout_fit.start_mismatch': 'Este .fit empieza a más de 5 minutos de este entrenamiento; no parece la misma sesión',
    'err.workout_fit.original_missing':
      'Faltan los detalles originales del entrenamiento. Un respaldo anterior o el archivo original de la actividad podrían contenerlos.',
    'err.workout_fit.multiple_activities': 'Usa un archivo FIT con una sola sesión para corregir este entrenamiento',
    'err.trim.invalid_range': 'Recorta al menos 1 segundo y conserva al menos 1 minuto',
    'err.trim.no_series': 'Este entrenamiento no tiene datos segundo a segundo, así que no se pueden calcular la distancia ni el ritmo recortados',
    'err.sleep.not_found': 'Este registro de sueño ya no existe; puede que una sincronización lo haya sustituido',
    'err.workout.gpx_clipboard': 'No se pudo copiar el GPX al portapapeles',
    'err.workout.gpx_no_route': 'Este entrenamiento no tiene puntos de ruta GPS para exportar',
    'err.prefs.retention_out_of_range': 'La retención debe estar entre 1 y 365 días',
    'err.storage.write_busy': 'Otra escritura de ZeppBridge en curso; espera a que termine',
    'err.storage.write_lock_unavailable':
      'No se pudo bloquear para escritura: revisa los permisos de la carpeta de datos',
    'err.storage.worker_failed': 'La tarea de base de datos en segundo plano falló',
    'err.local_api.token_unavailable': 'No se pudo leer el token de la API local',
    'err.local_api.token_rotate_failed': 'No se pudo regenerar el token de la API local',
    'err.local_api.port_in_use': 'El puerto de la API local está ocupado por otra app',
    'err.local_api.bind_failed': 'No se pudo iniciar la API local',
    'err.local_api.thread_failed': 'No se pudo iniciar el hilo de la API local',
    'err.local_api.state_write_failed': 'No se pudo guardar el estado de la API local',
    'err.web.unsupported': 'No disponible en el navegador; usa la app de escritorio',
    'err.web.bad_arguments': 'La solicitud no es válida; recarga la página y reinténtalo',
    'err.data_folder.open_failed': 'No se pudo abrir la carpeta de datos',
    'err.data_folder.unsupported_os': 'Abrir la carpeta de datos solo funciona en Windows y macOS',
    'err.cloud.unsupported': 'El componente de la nube solo funciona en Windows',
    'err.cloud.not_configured': 'El componente de la nube aún no tiene ajustes. Indica un sitio y guarda primero.',
    'err.cloud.site_invalid': 'El sitio no es válido: escribe solo el dominio (como example.com) o una dirección https:// completa',
    'err.cloud.days_invalid': 'Los días guardados y los del resumen deben estar entre 1 y 365',
    'err.cloud.bin_dir_invalid': 'Esa carpeta no contiene zeppbridge-cli',
    'err.cloud.data_dir_invalid': 'La carpeta de datos debe ser la ruta completa de una carpeta que exista',
    'err.cloud.uploader_not_found': 'No se encontraron los scripts de subida del componente (run.ps1, setup.ps1, upload.mjs)',
    'err.cloud.config_unreadable': 'No se puede leer el config.json del componente. Arréglalo o bórralo primero.',
    'err.cloud.config_write_failed': 'No se pudieron guardar los ajustes del componente',
    'err.cloud.pwsh_missing': 'No se encontró PowerShell 7 (pwsh); el componente lo necesita',
    'err.cloud.busy': 'La acción anterior en la nube aún no ha terminado',
    'err.cloud.timeout': 'El componente de la nube no terminó a tiempo',
    'err.cloud.run_failed': 'El componente de la nube falló. Los detalles están en su registro.',
    'err.cloud.label_invalid': 'El nombre solo admite letras, dígitos, - y _, hasta 32 caracteres',
    'err.cloud.open_failed': 'No se pudo abrir',
    'err.update.localappdata_missing': 'Ruta LOCALAPPDATA de Windows no disponible',
    'err.update.launch_failed': 'La versión nueva ya está instalada pero no arrancó; ábrela a mano una vez',
    'err.update.unsafe_data_location': 'Instalación detenida: no se pudo confirmar que los datos se conserven al actualizar. Cierra ZeppBridge, copia toda la carpeta data del paquete de la app a Application Support de tu usuario, corrige ZEPPBRIDGE_DATA_DIR y reintenta. No borres los datos originales.',
    'err.update.check_failed': 'No se pudo buscar una versión nueva; se intentará de nuevo al abrir la app',
    'err.update.download_failed': 'No se pudo descargar la versión nueva (o su firma no coincide); se intentará de nuevo al abrir la app',
    'err.update.not_ready': 'La versión nueva aún no ha terminado de descargarse',
    'err.update.apply_failed': 'No se pudo iniciar la actualización; inténtalo más tarde',
    'err.update.package_invalid': 'El paquete de actualización no era el esperado, así que se omitió',
    'err.update.swap_failed': 'No se pudieron reemplazar los archivos del programa; todo quedó como estaba',
    'err.update.install_failed': 'No se pudo instalar la versión nueva',
    /* —— ai_tasks (comandos P3 y adjuntos/concesiones) —— */
    'err.ai_task.invalid': 'Entrada de tarea no válida: revisa los campos',
    'err.ai_task.note_too_long': 'Tu nota «Sobre ti» es demasiado larga (máximo 4000 caracteres). Acórtala y vuelve a intentarlo',
    'err.ai_task.prompt_too_long': 'La pregunta es demasiado larga (máximo 16 000 caracteres). Acórtala y vuelve a intentarlo',
    'err.ai_task.not_found': 'La tarea no existe o fue eliminada',
    'err.ai_task.workout_not_found': 'El entrenamiento seleccionado no existe localmente',
    'err.ai_task.write_failed': 'Error al escribir los archivos de entrega',
    'err.ai_task.attachment_missing': 'El archivo adjunto ya no está en su ubicación original',
    'err.ai_handoff.file': 'No se encontró el archivo que se iba a entregar',
    'err.ai_handoff.provider': 'Esa IA no está en la lista permitida',
    'err.ai_handoff.unsupported': 'En este sistema aún no se pueden copiar archivos al portapapeles',
    'err.ai_handoff.clipboard': 'Otra aplicación está usando el portapapeles; inténtalo en un momento',
    'err.ai_template.invalid': 'Plantilla no válida: revisa los campos',
    'err.ai_template.not_found': 'La plantilla no existe o fue eliminada',
    'err.ai_template.builtin_readonly': 'Las plantillas integradas son de solo lectura: guárdala como plantilla propia',

    /* —— MCP access scope —— */
    'err.mcp.scope_denied': 'Solicitud fuera de las tareas compartidas con MCP',
    'err.mcp.scope_no_grants': 'Ninguna tarea compartida con MCP todavía: habilita una en su página y reintenta',

    /* —— planes de entrenamiento —— */
    'err.training_plan.draft_not_found': 'Este borrador de plan ya no existe',
    'err.training_plan.rest_unparsable': 'No se puede leer la fecha del día de descanso, la hora de dormir o la meta de sueño',
    'err.training_plan.rest_outside_range': 'El día de descanso queda fuera del rango de fechas del plan',
    'err.training_plan.draft_closed': 'Este borrador ya se envió o se descartó',
    'err.training_plan.publish_not_found': 'No hay registro de ese envío',
    'err.training_plan.rejected': 'Zepp no aceptó este plan; el plan de tu reloj no cambió',
    'err.training_plan.format': 'El plan de entrenamiento tiene una estructura incorrecta y no se guardó',
    'err.training_plan.invalid': 'Este plan no pasó la validación y no se envió',
    'err.training_plan.ai_publish_disabled': 'La IA no tiene permiso para publicar planes directamente',
    'err.training_plan.needs_clear_confirmation': 'Esto borraría parte del plan de tu reloj; confírmalo en ZeppBridge',
    'err.coach_notes.empty': 'La nota está vacía',
    'err.coach_notes.too_long': 'Una nota puede tener como máximo 500 caracteres',
    'err.coach_notes.stale': 'Esta nota ya se gestionó o se eliminó',
    'err.coach_notes.export': 'No se pudo exportar el expediente del entrenador',
    'err.strength.invalid': 'Este ejercicio no se puede cambiar así; revisa el nombre y el ejercicio al que se une',
    'err.logbook.invalid': 'Algo de esta entrada no es válido; revísalo y vuelve a guardar',
    'err.logbook.gear_taken': 'Este ID de zapatilla de Zepp ya pertenece a otro par',
    'err.rings.save': 'No se pudo guardar la imagen de los anillos; comprueba que la carpeta Imágenes admite escritura',
  },
  // 七种新语言的错误文案不往这里塞：语言包 `errors:` 节（即
  // modules['i18n/errors']）按码覆盖，缺的码回落英文、再回落中文原文。
  'i18n/errors',
);

/** 按错误码取当前界面语言的文案。没有这个码就返回 `undefined`。 */
export const errorTextFor = (code: string | null | undefined): string | undefined => {
  if (!code) return undefined;
  return (messagesOf(messages) as Record<string, string>)[code];
};
