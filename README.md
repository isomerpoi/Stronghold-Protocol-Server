# Stronghold Protocol Server

卫戍协议联机社区版，包含 Node.js 游戏服务端、网页客户端、规程战斗引擎及各版本的玩法数据。非官方同人项目。

> **GitHub 只提供源码和玩法数据。** 克隆仓库或下载源码 ZIP 后，还需要单独准备美术和声音资源。拿到配套素材包的玩家请看[素材包安装说明](#美术和声音)。

## 来源

本仓库由 **isomerpoi** 独立维护。上游是 [sganggs/Stronghold-Protocol](https://github.com/sganggs/Stronghold-Protocol)，代码基线为 [v0.3.3](https://github.com/sganggs/Stronghold-Protocol/tree/v0.3.3)，对应提交 [f07b896](https://github.com/sganggs/Stronghold-Protocol/commit/f07b8965061bbc311ad7aa815879b09264a1e47d)。

2026 年 12 月 5 日首次公开。以广州 2 的运行代码和网页入口为基础，保留社区版本的玩法、规程引擎、测试模式及主题代码，改为可单机启动的同源部署。各区的临时补丁可能不同。本仓库从独立快照起步，上游历史请查阅原仓库。

## 公开后的更新

- 12 月 6 日补齐已有干员的可选模组，包括蕾缪安「胜算」和引星棘刺「边界感」。原有默认模组、各期模组等级和甄选限制保持不变。详见[各版本模组补充清单](docs/modules-20261206.md)。
- 仅「规程更新」同步 12 月 2 日的领袖分档血量，400 项中有 352 项变化。终极模拟的 16 位领袖均有调整。多人血池按存活人数计算，例如隐秘铳每人 807.3 万，四人存活时共 3229.2 万。基础攻击、防御和法术抗性不变。
- 「规程更新」调整铳、鳍和矩兽的单人及多人巡逻路线。双铳同时释放「末日布道」时，每辆车独立追踪有标记的目标。解包数据能确认标记和搜索间隔，目标优先级采用就近规则。等距时优先保持当前目标，仍相同则按实体编号选择。标准规程和自定义沿用各自的旧模板。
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

仓库和 GitHub Releases 均未提供游戏素材下载。没有素材时仍可验证进房和规则，画面可能有占位、空白图层、静音和资源 404。干员头像、立绘、Spine 模型、战场、特效、主题贴图、字体、语音和音乐均需另行准备。

### 已取得配套素材包

| 项目 | 2026 年 12 月 6 日版 |
| --- | --- |
| 文件名 | `Stronghold-Art-20261206.zip` |
| 大小 | 压缩后 1,741,583,492 字节，解压后约 2.80 GB |
| 资源数量 | 64,810 个，另附安装说明和文件清单 |
| ZIP 的 SHA-256 | `a85587c4d0a698db2aff07f6ff799b7c4d276e183defbf6f5784db59eb6696b9` |

Windows 用户可在压缩包所在文件夹运行 `Get-FileHash .\Stronghold-Art-20261206.zip`，将结果与上表核对。

1. 下载最新的 `main`，安装 Node.js 22 或更新版本。建议使用较短的解压路径。已有自行修改的资源请先备份。
2. 将单独取得的 `Stronghold-Art-20261206.zip` 解压到仓库根目录，合并同名的 `public/` 和 `data/`。解压后 `local-art-files.json` 应与 `package.json` 同级。此 ZIP 直接用于本地服务器，无需在游戏中导入。
3. 在仓库根目录运行下列命令。首次安装依赖需要联网，逐文件校验可能需要几分钟。

```sh
npm ci
node tools/verify-art.mjs
npm start
```

4. 打开 [本地首页](http://127.0.0.1:3000/)。如果仍有缺图，请检查解压层级和校验结果，重启本地服务并刷新页面。

使用上面的 12 月 6 日素材包时，可再将 `Stronghold-Art-20261206-module-icons.zip` 解压到同一目录，覆盖两份素材目录表和校验清单，补上 ALC-Y、CSR-X、TAC-D 三个图标。补包只适用于上表所列原始素材包。已自行修改目录表的用户请合并新增条目，保留自己的配置。

素材包独立于源码更新。校验工具检查本地文件是否与包内清单一致。请仅使用有权使用的素材，代码许可证不授予游戏美术、字体或声音的再分发权。请勿把素材提交到仓库。

### 自行配置资源

Mon3tr 的重构体和三技能原格晶体使用独立素材，放在 `public/js/monstr-art/`。原皮骨骼使用 `base.skel`、`base.atlas`、`base.png`，锋锐使用 `skin.skel`、`skin.atlas`、`skin.png`。两份 atlas 内的图片名也要对应修改。旋转晶体使用原尺寸的 `monstr_crystal.png` 和 `char_monstr_skin_01_05.png`。缺少序列图时会显示简化晶体。

- 有权使用的资源请按客户端请求的相对路径放入 `public/`。例如请求 `/assets/…` 的文件对应 `public/assets/…`，主题资源对应 `public/ui-art-20261112-r1/`，字体对应 `public/fonts/`。浏览器开发者工具的网络面板可以查看缺少哪些文件。
- `data/assets.json` 和 `data/skins.json` 是资源索引。额外本地资源可配合 `data/local-assets.json`、`data/local-fx.json` 使用。三套规程可加载 `data/local-regulation-art.json` 中的 `assets`、`local`、`skins`，以及 `data/local-regulation-fx.json`。部分特效贴图另从 `data/local-recovered-textures.json` 读取。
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
