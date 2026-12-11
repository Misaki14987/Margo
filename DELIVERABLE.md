# Margo MVP 交付记录

Margo 是 macOS 本地 Markdown 笔记应用。自选笔记库里的 UTF-8 `.md` 文件是笔记的唯一真相源。

## 双主题插入光标 · 2026-12-11

正文的虚拟光标使用主题强调色。浅色为 `#DD4C4F`，与编辑区背景的对比度为 4.02∶1。深色为 `#E06A6C`，对比度为 5.65∶1。编辑区的原生光标回退和普通输入框使用正文色，Crepe 启用虚拟光标时仍隐藏原生光标。代码块的语言搜索和查找面板，以及图片输入框，也使用正文色。保留浅色 `#ADCBF7` 和深色 `#385B8C` 的选区底色。

| 检查 | 结果 |
| --- | --- |
| WKWebView 光标回归 | 修复前，浅色正文光标只有 1.15∶1，低于测试门槛 3∶1。修复后，浅色和深色的正文、属性输入框、全库搜索框、笔记内查找框、原始 YAML、代码块和语言搜索框均通过。 |
| WKWebView 冒烟 | 通过。核对双主题选区底色、灰色侧栏选中态、8 CSS px 滚动条、默认显示的属性、Aa 六项命令、两条分隔条的原生拖动、全文搜索、大纲跳转及 ⌘F 查找。 |
| 单元测试 | `bun test` 9 项通过。`go test -race ./...` 和 `go vet ./...` 通过。Go 测试覆盖今日日记、博客草稿、重命名及废纸篓的外部修改保护。 |
| 本地构建 | `go tool mygo build -sign - -o <临时目录>` 完成 TypeScript 检查、Vite 构建和 ARM64 打包。最终 `build/darwin-arm64/Margo.app` 通过 `codesign --verify --strict`，两个名称字段均为 Margo。DMG 校验通过。Vite 仍报告主 JS chunk 体积提示。 |
| 打包应用与截图 | 用独立应用标识、本地重签和临时配置目录运行打包副本。两张截图都显示样本笔记的属性、正文与第一段内的插入光标。结束该隔离进程后再次启动，窗口正常载入同一临时笔记库和正文。 |
| 原进程与数据 | 系统日志记录 PID 9409 于北京时间 13:40:12 退出，早于 13:40:28 的构建产物替换。未向该进程发送终止命令，退出原因未确认，原进程持续运行的验收项未满足。构建和验证没有清理原应用数据目录，也没有使用或修改用户笔记库。 |

[浅色正文光标](docs/macos-caret-light.png) · [深色正文光标](docs/macos-caret-dark.png)

## 笔记属性、大纲和查找 · 2026-12-10

打开 Margo 笔记时，属性显示在正文上方。单行标量和行内列表、映射可以逐行编辑，按回车或离开输入框后自动保存。编辑属性只替换该值在 YAML 中的原始字符范围。注释、字段顺序、分隔符、换行和其他字段保留。展开「原始 YAML」可编辑多行、嵌套字段和添加新属性。

右上角大纲按标题层级列出当前笔记的标题，点一项跳到对应位置。⌘F 打开正文查找，显示匹配数并高亮正文中的匹配。Enter 和 Shift+Enter 前后循环，Esc 关闭。查找按正文文本匹配，代码块中的结果可定位到代码块，属性字段和公式源码由各自的编辑入口处理。

正文选中底色改为浅色 `#ADCBF7` 和深色 `#385B8C`。侧栏及笔记列表仍为灰色选中。macOS WKWebView 的滚动条宽度为 8 CSS px，两条分隔条各自保留拖动区域。格式命令集中在右上角 Aa，仍是原有六项。

本地提交包含上一轮工作区里的全库搜索、今日日记、博客草稿、移到废纸篓及磁盘重命名，也包含本轮接完的大纲和笔记内查找。补齐了上一轮新增文件操作的前端绑定。

| 检查 | 结果 |
| --- | --- |
| TypeScript 回归 | `bun test` 9 项通过。新增属性用例在实现前因属性模块缺失而失败，实现后通过。原生用例还捕获了单行嵌套映射误入属性行的问题。测试核对了值之外的原始字节，并拒绝在值外插入 YAML 语法。 |
| Go 回归 | `go test -race ./...` 和 `go vet ./...` 通过。覆盖日记重复打开、博客草稿 frontmatter、同名重命名与外部修改冲突。废纸篓测试验证冲突时阻止删除。 |
| macOS 构建和启动 | `bun run build`、应用包签名检查和 DMG 校验通过。签名应用的隔离副本启动到名为 Margo 的窗口，并通过系统文件夹选择器打开临时笔记库。Vite 仍报告主 JS chunk 大小提示。 |
| WKWebView 冒烟 | 临时笔记库通过属性默认显示与保存、全库搜索、大纲跳转、查找计数与循环、高亮移除、Aa 六项、双主题、滚动条尺寸、分栏边界及页面重载恢复、公式、图片粘贴和拖放、退出前保存。 |
| 打包应用交互 | 在 macOS 原生窗口用 ⌘F 查找并按 Enter 推进匹配。实际拖动 8 CSS px 的滚动条，正文随之滚动。两条分隔条都能拖动。隔离测试进程重启后恢复为 280 px 和 380 px。用真实文字选择核对双主题底色。 |

两张截图来自打包后运行的同一个隔离笔记库，均显示正文上方的属性、正文文字选区与右边滚动条。 [浅色](docs/macos-properties-light.png) · [深色](docs/macos-properties-dark.png)

后续复测中，临时重签的打包副本重新启动时出现过空白窗口，原因未确认。同一构建的首次启动、原生交互和截图均已完成。跨进程栏宽恢复通过独立 WKWebView 冒烟进程核验。

## 三栏宽度调整 · 2026-12-10

Margo 的两条分隔条支持左右拖动。分类栏宽度为 168 至 360 CSS px，笔记列表为 220 至 480 CSS px。窗口宽度不足时会压缩左侧栏的可用宽度，使编辑区在 macOS 支持的窗口尺寸下至少保留 400 CSS px。收起左侧两栏后，展开即恢复先前宽度。分隔条也支持方向键、Home 和 End。

Margo 在拖动结束或使用键盘调宽后保存宽度。缩小窗口只改变显示宽度，窗口放大后恢复所保存的宽度。

| 检查 | 结果 |
| --- | --- |
| TDD | 改动前用 WKWebView 检查两条可见分隔条，失败信息为 `two visible resize handles: false`。改动后通过。 |
| 原生拖动 | 用 macOS 鼠标事件将两条分隔条分别向左和向右拖动，并读取实际栏宽。验证两栏的最小和最大宽度，以及 960 px 窗口下编辑区仍有 400 px。 |
| 收起和恢复 | 在原生窗口中验证收起、展开、缩窄后放大、重载页面。退出临时测试应用后启动新进程，两栏恢复为拖好的 280 px 和 380 px。 |
| 格式与属性 | 原生冒烟验证右上角 Aa 展开六个命令，笔记属性可打开 YAML 并保存。原有公式、图片与退出保存用例通过。 |
| 本地构建与启动 | `bun test` 三项通过，`go test -race ./...`、`go vet ./...`、`bun run build` 和应用包签名检查均通过。启动同一构建产物的隔离副本，通过辅助功能确认进程显示名、窗口、菜单和关于面板均为 Margo。 |

截图来自载入同一临时笔记库的 macOS 原生窗口。[浅色](docs/macos-light.png) · [深色](docs/macos-dark.png) · [拖动至 280 px 和 380 px 后](docs/macos-resized.png)。

## 视觉重做 · 2026-12-10

对照 Bear 的三栏参考图，Margo 将阅读区留给笔记标题和正文。右上角的 `Aa` 按需展开原有六个格式命令，旁边的属性按钮可打开或收起 YAML 编辑区。浅色和深色主题都使用炭灰侧栏、灰色选中底和单色图标。笔记列表取消红色选中线，减淡分隔线，增加条目内边距和正文行距。

[浅色窗口](docs/macos-light.png) · [深色窗口](docs/macos-dark.png)。两图截自原生冒烟测试的同一临时笔记库，正文含相对路径图片、行内与块级公式，样本的 YAML 默认收起。

- TDD：旧版在 WKWebView 中打开样本时，格式按钮和属性区默认可见，新增回归断言失败。新版通过该断言，并验证六个格式命令可展开和收起，YAML 编辑框可打开并写回文件。
- `bun test` 三项通过，`go test -race ./...` 和 `go vet ./...` 通过。原生冒烟覆盖主题切换、专注模式、嵌套标签过滤、相对图片加载、粘贴与拖放图片、公式编辑、frontmatter 保留、新建笔记和退出保存。
- `bun run build` 完成 TypeScript 检查、Vite 构建和 macOS ARM64 打包。本地启动应用包后，通过辅助功能接口确认窗口、应用菜单和关于面板均显示 Margo。

## MVP 构建记录

- 在 macOS 27.2.1 Apple Silicon 上使用 Go `1.27.4` 和 Bun `1.4.4` 构建。MyGo Go 模块与前端运行时锁定为 `1.0.0-beta.9`，Milkdown Crepe 锁定为 `7.25.0`。
- 本地应用包为 [`Margo.app`](build/darwin-arm64/Margo.app)，安装镜像为 [`margo-0.1.0-arm64.dmg`](build/darwin-arm64/margo-0.1.0-arm64.dmg)。应用包通过 `codesign --verify --strict`，安装镜像通过 `hdiutil verify`。Launch Services 成功启动应用，两个 `Info.plist` 名称字段 `CFBundleDisplayName` 和 `CFBundleName` 均为 `Margo`。
- [浅色窗口](docs/macos-light.png) · [深色窗口](docs/macos-dark.png) · [关于 Margo](docs/macos-about.png)。三栏截图使用测试生成的临时笔记库，关于面板截图来自打包应用。

## 实现

- 窗口标题、运行时应用名、应用菜单及其关于、隐藏、退出项、关于面板、网页标题和侧栏默认名统一为 Margo。打开笔记库后，侧栏显示目录名称。
- 首次启动通过 macOS 目录选择器打开笔记库。下次启动恢复该目录。列表按修改时间排序，显示首个非空行、最多两行预览和相对时间。侧栏支持全部笔记、未加标签、未完成待办和嵌套标签过滤。
- 三栏使用系统字体，支持浅色和深色主题。工作区可以收起左侧两栏。窗口请求 `1280 × 800`，最小 `960 × 640`，实际尺寸受屏幕可用区域限制。调研页被访问校验拦截，界面以三张本地参考图和任务指定的 token 为依据。
- Crepe 在正文渲染标题、粗斜体、列表、待办和代码块。属性按钮打开独立的 YAML 编辑区，正文修改会保留未动过的 frontmatter。行内和块级公式都使用 KaTeX，点击公式可以修改并实时预览，离开源码输入时收起源码。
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

要复现鼠标拖动和跨进程恢复，用唯一的应用标识创建临时测试包，再依次运行两次。先完成上面的构建，并从仓库根目录运行。

```sh
margo_smoke_dir=$(mktemp -d)
margo_smoke_app="$margo_smoke_dir/Margo.app"
margo_smoke_exe="$margo_smoke_app/Contents/MacOS/Margo"
mkdir -p "$margo_smoke_app/Contents/MacOS"
cp build/darwin-arm64/Margo.app/Contents/Info.plist "$margo_smoke_app/Contents/Info.plist"
/usr/libexec/PlistBuddy -c "Set CFBundleIdentifier local.margo.smoke.$(uuidgen)" "$margo_smoke_app/Contents/Info.plist"
go test -c -o "$margo_smoke_exe" .
codesign -s - "$margo_smoke_app"
swiftc scripts/macos-smoke-ui.swift -o "$margo_smoke_dir/ui"
BEAR_DESKTOP_SMOKE="$margo_smoke_dir/screenshots" BEAR_SMOKE_CAPTURE="$margo_smoke_dir/ui" "$margo_smoke_exe" -test.run '^$' -test.v
BEAR_DESKTOP_SMOKE="$margo_smoke_dir/screenshots" BEAR_SMOKE_RESTORE=1 "$margo_smoke_exe" -test.run '^$' -test.v
```
