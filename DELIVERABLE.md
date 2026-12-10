# Margo MVP 交付记录

Margo 是 macOS 本地 Markdown 笔记应用。自选笔记库里的 UTF-8 `.md` 文件是笔记的唯一真相源。

## 构建结果

- 在 macOS 27.2.1 Apple Silicon 上使用 Go `1.27.4` 和 Bun `1.4.4` 构建。MyGo Go 模块与前端运行时锁定为 `1.0.0-beta.9`，Milkdown Crepe 锁定为 `7.25.0`。
- 本地应用包为 [`Margo.app`](build/darwin-arm64/Margo.app)，安装镜像为 [`margo-0.1.0-arm64.dmg`](build/darwin-arm64/margo-0.1.0-arm64.dmg)。应用包通过 `codesign --verify --strict`，安装镜像通过 `hdiutil verify`。Launch Services 成功启动应用，两个 `Info.plist` 名称字段 `CFBundleDisplayName` 和 `CFBundleName` 均为 `Margo`。
- [浅色窗口](docs/macos-light.png) · [深色窗口](docs/macos-dark.png) · [关于 Margo](docs/macos-about.png)。三栏截图使用测试生成的临时笔记库，关于面板截图来自打包应用。

## 实现

- 窗口标题、运行时应用名、应用菜单及其关于、隐藏、退出项、关于面板、网页标题和侧栏默认名统一为 Margo。打开笔记库后，侧栏显示目录名称。
- 首次启动通过 macOS 目录选择器打开笔记库。下次启动恢复该目录。列表按修改时间排序，显示首个非空行、最多两行预览和相对时间。侧栏支持全部笔记、未加标签、未完成待办和嵌套标签过滤。
- 三栏采用指定的浅色和深色 token、系统字体及珊瑚红强调色。工作区可以收起左侧两栏。窗口请求 `1280 × 800`，最小 `960 × 640`，实际尺寸受屏幕可用区域限制。调研页被访问校验拦截，界面以三张本地参考图和任务指定的 token 为依据。
- Crepe 在正文渲染标题、粗斜体、列表、待办和代码块。折叠属性栏独立编辑 YAML，正文修改会保留未动过的 frontmatter。行内和块级公式都使用 KaTeX，点击公式可以修改并实时预览，离开源码输入时收起源码。
- 粘贴、拖放和选取的 PNG、JPEG、GIF、WebP 图片写入 `attachments/`，单图上限 20 MB。Markdown 写入相对于当前笔记的路径。`note-image://` 读取时使用 Go `os.Root` 限制在当前笔记库内，并检查栅格图片类型。
- 编辑自动写入磁盘。切换笔记、切换笔记库和正常退出前会保存当前修改。保存时对照内容版本检查外部修改，冲突时保留当前编辑并显示恢复操作。Vite 仍报告首个 JS chunk 约 1.9 MB 的体积提示。

## 验证结果

| 检查 | 结果 |
| --- | --- |
| `go test -race ./...`、`go vet ./...` | 通过。覆盖 Markdown 读写、外部修改冲突、图片落盘、协议拒绝目录穿越和越界符号链接。 |
| `bun test` | 3 项通过。覆盖 frontmatter 保留、嵌套 Unicode 标签与待办、相对图片路径限制。 |
| `bun run build` | 通过 TypeScript 检查、Vite 构建、macOS ARM64 编译和本地签名，生成 `.app` 与 `.dmg`。 |
| 原生 WKWebView 冒烟 | 通过。选择临时目录、加载三栏、切换主题和专注模式、过滤嵌套标签、创建并保存笔记、编辑 YAML、验证行内与块级公式、粘贴及拖放图片并核对磁盘文件、退出时保存最后一次编辑。 |
| Margo 命名 | 通过。冒烟用例检查网页标题和侧栏默认名。打包应用通过 macOS 辅助功能检查窗口标题、进程显示名、菜单栏、About Margo、Hide Margo、Quit Margo 和关于面板。 |

Go 和 TypeScript 的首轮用例先因实现缺失而失败，接入实现后通过。原生图片拖放用例的初始坐标落在笔记列表，改为从实际编辑器元素取坐标后通过。命名用例在修改前读到两处旧名，修改后读到两处 `Margo` 并通过。

## 复现

```sh
bun install --frozen-lockfile
go test -race ./...
go vet ./...
bun test
bun run build
open 'build/darwin-arm64/Margo.app'
```

原生冒烟使用临时笔记库。以下命令通过 macOS 辅助功能操作目录选择器，并截取完整窗口。运行终端需要已有辅助功能和屏幕录制权限。

```sh
smoke_ui=$(mktemp -d)/bear-native-ui
swiftc scripts/macos-smoke-ui.swift -o "$smoke_ui"
BEAR_DESKTOP_SMOKE="$PWD/docs" BEAR_SMOKE_PICKER="$smoke_ui" \
  BEAR_SMOKE_CAPTURE="$smoke_ui" go test -run '^$' -count=1 -v .
```

只设置 `BEAR_DESKTOP_SMOKE` 时，测试通过目录选择器和应用共用的 Go 方法装载临时库，并用 WKWebView 截图。

对已启动的打包应用，可用 `"$smoke_ui" "$app_pid" --branding "$PWD/docs/macos-about.png"` 检查原生命名并截图，其中 `app_pid` 为 Margo 的进程号。
