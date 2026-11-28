# prism-cloud-plugins — Stage 3a

开发候选，非可安装正式插件。一个聚合插件，八盘配置文件。
其他 OpenList 驱动由本地服务挂载后通过明确授权的路径访问。
Node 24，无第三方 npm 依赖。

## 构建和测试

npm test
python scripts/package.py

dist 中生成 manifest.json、payload ZIP、SHA-256。

## OpenList

只读取 /api/fs/list、/api/fs/get。
使用原始 Authorization，拒绝重定向。
每页最多 40 项，超限显式失败。
只允许配置的挂载路径及 HTTPS 域名。
需要额外 Cookie/Header 的文件明确拒绝。
当前 manifest 仅初始分享域名，CDN 白名单待实测核准。
强 SHA-256 和大小匹配才允许返回新的刷新结果。
尚未接 Prism manager/change_url。

## LinkSwift

正式上游：https://github.com/hmjz100/LinkSwift
初始版本 v1.1.3。
工单旧引用：https://github.com/jayantding/LinkSwift

保留上游浏览器运行环境。
开发 worker 支持可信调用方交接已经获得的单文件直链。
尚未实现自动分享解析、浏览器桥接及分享链刷新。

## 安全与许可证

worker 仅供 --integration-test 测试。
stdin bootstrap，不记录凭证、签名 URL。
没有生产沙箱，禁止正式启用。
所有分盘配置默认关闭。
线程数仅为初始建议，尚未接入引擎。

原创适配器 MIT，不复制上游代码。
LinkSwift / OpenList 各自遵守 AGPL。
若后续分发其代码或程序，须履行相应许可证义务。
不破解账号限速，仅下载有权访问的文件。

## 更新

每日监测上游正式 Release。
生成候选版本、manifest、payload ZIP、SHA-256 和 artifact。
不自动发布或安装未审核的候选版本。
正式更新签名、回滚和安装机制待接入。

真实网盘下载、GUI、换链续传均未验收。
