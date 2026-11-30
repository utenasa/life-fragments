# 生活碎片

一个为 iPhone 设计的离线家务 PWA。React、TypeScript、Vite，内置 44 组家务、132 个工作量版本。应用数据和家务记录由 IndexedDB 保存在设备上。

## Windows 开发和构建

使用 Node.js 22.18+ 或 24。进入项目目录后运行：

```powershell
npm ci
npm test
npm run build
npm run preview
```

`dist` 是完整静态站点。预览服务器用于本机测试，手机日常使用公网 HTTPS 地址。开发模式 `npm run dev` 不注册 Service Worker。生产构建会生成图标、缓存清单及由内容哈希标识的 Service Worker，全部资源随站点发布。

`node scripts/browser.test-run.mjs` 可在 Windows 用本机 Edge 进行生产浏览器验证。Edge 装在其他位置时，把可执行文件的完整路径作为第一个参数。测试会启动临时回环 HTTP 服务，在模拟移动视口验证子路径、离线、持久化和更新，结束后关闭服务。

## Cloudflare Pages 免费部署

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，进入 **Workers & Pages**。选择创建应用，切到 **Pages**，选择直接上传静态文件。
2. 输入项目名，例如 `life-fragments`。上传本项目的 `dist` 文件夹或 `life-fragments-pages.zip`，确认部署后访问页面给出的 `https://项目名.pages.dev/`。ZIP 根目录应直接包含 `index.html`、`sw.js` 和 `assets/`。
3. 更新应用时，重新构建并在同一个 Pages 项目下创建生产部署。保持原地址以便继续使用同源 IndexedDB。应用在线打开并检查到新版本后，会显示“更新应用”。
4. 如希望每次推送自动部署，创建新的 Git 集成项目，在控制台授权 Cloudflare 读取指定 GitHub 仓库，选择生产分支，构建命令填 `npm run build`，输出目录填 `dist`。如果应用是仓库中的子目录，把根目录设为该目录。直接上传项目和 Git 集成项目是不同的创建路径。

[Cloudflare Pages 直接上传文档](https://developers.cloudflare.com/pages/get-started/direct-upload/)

当前交付包含可直接上传的产物。交由助手部署时，需要在 Cloudflare 账户内授权创建或更新目标 Pages 项目，例如在本机运行 Wrangler OAuth 登录并选择账户；Git 集成还需要授权指定仓库。请在服务商登录页面完成授权。

## GitHub Pages 备选部署

1. 在 GitHub 创建公开仓库，推送这个项目。确保项目文件位于仓库根目录。
2. 打开仓库 **Settings → Pages**，将发布来源设为 **GitHub Actions**。
3. 将项目内的 `.github/workflows/pages.yml` 一并推送到 `main`，或在 Actions 手动运行 **Deploy Pages**。工作流上传 `dist`，运行结束后在 Pages 设置页打开给出的 HTTPS 链接。
4. 站点使用相对资源路径，仓库项目地址 `https://用户名.github.io/仓库名/` 无需修改 Vite 配置。访问地址包含末尾的斜线。

[GitHub Pages 工作流文档](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages)

## 在 iPhone 上安装和离线验收

1. 用 Safari 打开部署成功的 HTTPS 页面。
2. 打开分享菜单，选 **添加到主屏幕**。如果系统显示 **作为网页 App 打开**，将其打开，然后点 **添加**。
3. 从主屏幕图标启动。保持联网，进入 **设置 → 数据与离线**，等到出现“离线资源已就绪”。
4. 开飞行模式并关闭 Wi-Fi。彻底退出应用后从主屏幕图标打开，测试 ROLL、重新打开后查看同一任务、记录完成、花园、月历，以及导出和恢复备份。确认通过后电脑就可以关机。
5. 晾衣计时使用应用内到期提醒。重新打开应用会显示已经到期的提醒。锁屏、后台或关闭期间无法保证准时送达。

[Apple 的 iPhone 安装指南](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)

## 数据、抽取和记录

- 默认一天一件、微量。部分完成须填写实际动手分钟，也会计入今日记录和花园。跳过不记入历史。每日额度按设备本地日期重置，待处理的晾衣提醒保留到关闭或记录。
- 晾衣收尾不占随机额度。洗衣机运转时间不计入劳动时间，记录完成时可修改动手分钟。
- 权重考虑基础家务、距离上次完成的时间、近期完成的同类任务和最近抽取区域。候选先遵守冷却期并避开当前任务，池子不足时放宽冷却条件。档位、设备、房间、类型排除和启用状态始终参与资格筛选。
- 请从实际使用的主屏幕应用导出 JSON 并保存在“文件”。恢复前会校验结构，确认后覆盖该安装的数据。更换域名或设备时用 JSON 迁移。浏览器或系统清理站点数据后也可用备份恢复。
