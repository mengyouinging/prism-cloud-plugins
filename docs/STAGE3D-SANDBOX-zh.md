# Stage 03D — 沙箱 worker 增量

仅新增 `src/sandbox-adapter.mjs`、`src/sandbox-worker.mjs`、
`test/sandbox-adapter.test.mjs`、`test/sandbox-worker.test.mjs` 和本说明。
不替换 Stage 03B 的 adapter.mjs、worker.mjs、package.py，不改变旧联调哈希。
sandbox adapter 暂时从 03B 派生以保留旧测试基线；后续合并传输层前两套测试都保留。
已有 package.py 按 src/*.mjs 打包，因此新源码自动纳入 payload，内容版本和 SHA-256 随之变化。

沙箱 worker 通过继承的 stdin/stdout JSON-lines 与可信宿主通信，
没有 Prism/OpenList Bearer 和服务端口；只传递具体 job、必要文件元数据和明确批准的 URL。
沙箱适配器不包含 HTTP 请求实现；请求由宿主代理检查并执行。
本地 Linux Node 22.16.0 两项新测试通过：注入传输、刷新，以及实际 worker 管道协议。
没有 Windows AppContainer 或真实网盘执行证据。
原 main 工作流继续负责完整 npm test 和候选打包。

先将本包全部新增文件提交到 main，再提交 Prism 的 Stage 03D 主程序包。
不需要执行 apply 脚本，不要覆盖原 03B 核心文件。
