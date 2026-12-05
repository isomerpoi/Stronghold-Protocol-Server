# Stronghold Protocol Server

卫戍协议联机社区版，包含 Node.js 游戏服务端、网页客户端、规程战斗引擎及各版本的玩法数据。非官方同人项目。

## 来源

本仓库由 **isomerpoi** 独立维护。上游是 [sganggs/Stronghold-Protocol](https://github.com/sganggs/Stronghold-Protocol)，代码基线为 [v0.3.3](https://github.com/sganggs/Stronghold-Protocol/tree/v0.3.3)，对应提交 [f07b896](https://github.com/sganggs/Stronghold-Protocol/commit/f07b8965061bbc311ad7aa815879b09264a1e47d)。

2026 年 12 月 5 日首次公开。以广州 2 的运行代码和网页入口为基础，保留社区版本的玩法、规程引擎、测试模式及主题代码，改为可单机启动的同源部署。各区的临时补丁可能不同。本仓库从独立快照起步，上游历史请查阅原仓库。

## 公开后的更新

- 三套规程的最终攻势和隐秘核心允许积累永久盟约层数，战后按玩家结算。联防规则不变。精锐荒芜拉普兰德在标准规程和规程更新中按击杀条件叠层，自定义保留原有的邻格效果。
- 二期下半的甄选干员冻河增加「迅捷」，保留「协防干员」。
- 危机合约去掉重开的额外确认框。单人点击即重开，多人点击发起投票，仍需全体真人队员同意。

## 本地运行

安装 Node.js 22 或更新的版本和 Git。已在 Windows、Node.js 24、Chrome 下验证。

```sh
git clone https://github.com/isomerpoi/Stronghold-Protocol-Server.git
cd Stronghold-Protocol-Server
npm ci
npm start
```

打开 [本地首页](http://127.0.0.1:3000/)，进入标题页后输入昵称。选择版本后可开独立模拟，或在同一台服务器上创建好友房，用房间码加入。修改端口可设置环境变量 `PORT`。按 Ctrl+C 停服。

默认只监听本机。可信局域网联机可在 PowerShell 中运行以下命令，然后让朋友用主机的局域网地址访问。

```powershell
$env:HOST = '0.0.0.0'
npm start
```

公开版采用昵称入场。昵称不验证身份。请勿直接将本地默认配置暴露到公网。对外部署时需自行配置访问控制、HTTPS、WebSocket 转发和运行数据备份。浏览器部分功能需要 HTTPS 或回环地址。

## 版本与目录

| 目录 | 内容 |
| --- | --- |
| `server/` | HTTP、WebSocket、大厅、房间、对局和一二期模拟 |
| `shared/` | 通信协议、版本注册和通用规则 |
| `guicheng-engine/` | 三套规程的对局和战斗逻辑 |
| `data/`、`data/versions/` | 二期下半默认数据及其他六个版本的数据 |
| `public/` | 网页客户端、浏览器共享模块、样式和主题 |
| `test/` | 本地开局及浏览器加载检查 |

可选版本为一期上半、一期下半、二期上半、二期下半、规程、规程自定义和规程更新。服务端和浏览器均从本地读取版本数据。修改玩法时请同时检查浏览器模拟和服务端结算。

社区账号、跨区路由、好友服务、语音服务、云排行和线上资源下载校验依赖独立站点。本仓库不包含这些服务、生产配置、密钥、账号库、聊天、战绩或玩家存档。少数界面仍有对应入口，单机运行时这些功能不可用。

## 美术和声音

首次启动可以验证进房和规则。仓库不附带游戏美术、模型、专用字体或音频包。缺少素材时会出现占位、空白图层、静音和资源 404。建议先用默认网页主题。

- 有权使用的资源请按客户端请求的相对路径放入 `public/`。例如请求 `/assets/…` 的文件对应 `public/assets/…`，主题资源对应 `public/ui-art-20261112-r1/`，字体对应 `public/fonts/`。浏览器开发者工具的网络面板可以查看缺少哪些文件。
- `data/assets.json` 和 `data/skins.json` 是资源索引。额外本地资源可配合 `data/local-assets.json`、`data/local-fx.json` 使用。部分内嵌贴图和字体已从公开代码移除，完整复现还需自行配置对应引用。
- 保留了上游基础素材工具，可运行 `node tools/fetch-assets.mjs --help` 查看参数。该工具依赖外部数据源，会重建基础索引。建议在单独副本运行，核对后再合并，社区新增素材需单独准备。
- 补齐资源后重启服务并刷新。不要提交本地素材、配置或运行数据。

## 验证

`npm test` 在临时端口启动本地服务，检查静态文件访问范围、版本清单和七种版本的单人开局。

`npm run test:regulation` 分别加载标准规程、规程更新和规程自定义，检查战斗及战后结算。战斗测试工具和领袖战叠层用例改编自上游 Stronghold-Protocol 的测试代码。

可选的浏览器检查需要本机 Chrome 或 Chromium。Windows PowerShell 示例为

```powershell
$env:CHROME_PATH = 'C:\Program Files\Google\Chrome\Application\chrome.exe'
npm run test:browser
```

这个检查依次加载七套主题的标题页和各版本的浏览器战斗模块、Worker。它不覆盖整局通关、所有技能表现或多人压力测试。

## 许可与致谢

感谢上游作者及贡献者。程序代码沿用 **GPL-3.0-or-later**。请阅读 [LICENSE](LICENSE)、[上游版权声明和附加许可](NOTICE.md) 与 [第三方声明](THIRD-PARTY-NOTICES.md)。上游声明中提及的部分文档和工具可在上述基线查看。

《明日方舟》的名称、角色、游戏数据及相关素材归各自权利人所有。代码许可证不授予这些内容的使用或再分发权利。
