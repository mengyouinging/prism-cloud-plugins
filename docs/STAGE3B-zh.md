# STAGE-03B — 聚合网盘适配器与跨仓库联调候选

覆盖已有 prism-cloud-plugins main（Stage 3A）。仅增量文件。
不改变 Prism/LinkSwift/OpenList 的许可证；不复制上游脚本，不破解账号限速。
仍是开发候选：worker 仅接受 --integration-test，不能正式安装。

## 变更
- OpenList v4.2.10 `/api/fs/list` 与 `/api/fs/get`，授权使用本机只读账号。
  换链请求显式 refresh:true；仅强 SHA-256、文件名、大小一致且 URL 真正变化时返回候选。
  此结果不是已完成引擎断点续传；当前关联 ID 是 resolve 作业 ID。
- 保持现有 40 条 list 协议上限，不静默截断；缺少可核对 SHA-256 拒绝自动换链。
  `hashinfo` 与 `hash_info` 两字段兼容，冲突拒绝；非空 header、代理本地 URL、
  非批准 HTTPS host、重定向均拒绝。需要 Cookie/Header 的盘暂不能走本版 ABI。
- LinkSwift 仍在官方浏览器用户脚本环境运行；支持人工复制单文件纯直链后交接。
  独立八盘配置中 direct_hosts 默认空；由实际文件的目标域名审查后明确添加。
  不伪造 LinkSwift REST API，不读取浏览器 cookie，不支持 cURL/aria2 命令执行。
- package.py 将 share_hosts 与审查过的 direct_hosts 合并进唯一 manifest，
  版本标识基于完整 payload 内容 SHA-256，而非仅锁文件。该标识仅是开发候选身份，
  不是正式 semver 更新排序或签名；上游监测仍只生成候选 artifact。
- 新测试覆盖真实本地 HTTP 模拟服务、显式 refresh、两种 hash 字段、非法路径、
  headers、local proxy、过期交接、分盘域名。没有访问真实网盘。

## 投放
先提交插件仓库 main（含现有八个 drives JSON、LICENSE、upstream-lock.json、
原 cloud-ci workflow），npm test、python scripts/package.py。检查 dist/manifest.json。
再投放主程序 Stage 3B 联调包。不要提交 dist/、私有配置、真实 token 或签名 URL。

## Windows 人工预验（操作员本地）
Node 24、PowerShell 7；启动用户自己管理的 OpenList（仅 localhost），
用有权访问的专用只读账号，确认授权挂载路径。
在插件仓库根目录：
`pwsh -NoProfile -File scripts/smoke-local.ps1 -Source OpenList -CheckRefresh`
输入端口、精确批准的 CDN host、token（隐藏）、挂载路径和真实文件路径。
若 direct URL 需要请求头或由本地 proxy 提供，将明确拒绝；不扩大权限。
可在提示时显式批准将直链放入本地剪贴板，再粘贴 Prism 原版新增下载对话框。
不要同步剪贴板、开启转录或将签名 URL 作为截图/日志回传；用完清除剪贴板及历史。
刷新候选只检查两次元数据；不声称链接确已过期或引擎已续传。

分享链：从官方 LinkSwift v1.1.3 在浏览器中选择自己有权下载的文件，
复制纯直链（若上游失败、要求附加 header 或限制访问，记录失败，不尝试绕过）。
运行 `pwsh -NoProfile -File scripts/smoke-local.ps1 -Source LinkSwift`；
输入盘 ID、原分享 URL 与复制的纯直链（隐藏）、精确文件名/字节数、批准的 CDN host。
这是明确的人工交接，不是自动分享解析；也不是信任任意用户脚本的生产插件接口。
如批准，复制 URL 交原版 Prism。实际 SHA-256/字节数、线程数、速度、
真实刷新与截图由操作员独立验收。请勿回传凭证、签名 URL 或分享提取码。
若 upstream LinkSwift 出现站点失效，不把交接测试通过当成该盘可下载。

## 尚未完成
实际 AppContainer 执行/进程树/文件凭证隔离/受控网络 broker；
真实进程注册、插件设置 UI、自动 LinkSwift 交接、任务 ID 到下载 ID 的绑定、
需要 headers 的下载、引擎 change_url 续传、签名更新与回滚、IDM 迁移、最终安装包与截图。
