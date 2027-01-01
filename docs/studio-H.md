# DAW-03 H · DSH 工作区

计划先用隔离 RC.2 Web、合成会话和原版插件核实全屏、原对话和 iframe 生命周期。只有同会话嵌入能证明发送、焦点和草稿唯一时才启用。随后在 client.mjs 接入宿主布局、八语键盘入口和独立的 8 MB 工作站草稿，在 tests/workspace.test.mjs 验证隔离、交接与拒绝路径，再用临时构建复测。正式构建和基线由主控负责。

## 结果与交接

- G0 通过原生路径。隔离 RC.2 Web、Chromium、中文、空 profile、回环脚本端点。先用 a3706a1 原版验证宿主全屏与收回，宽度 742 → 1650 → 742 px，480 px 自动全屏，收栏后原输入草稿和 iframe 标记仍在。全屏期间原输入框仍挂载。SDK 的 conversation/contract/input.ts 按会话提供输入，skeleton/InputBar.tsx 为同一个键盘编辑器安装键位。未能证明双挂载下输入法、停止与发送去重安全，未挂载第二个会话视图，完整嵌入验收保留。
- H 临时构建只替换上述版本的 client.mjs。用 Enter 展开和退出，原输入框获得焦点且草稿未变。缩至 390 px 时焦点从被覆盖的输入框移到按钮，退出自动全屏会收栏并回到原输入框。全过程一个可见输入框、同一 iframe 标记。切换未发送，最后按一次 Enter 得到一次本机脚本请求和回复。首次脚本错误预期 text 预设有工具，修正为无工具后重跑通过。
- Chromium 静音运行旧谱，播放格依次为 01.05、01.09、01.14、02.02，AudioBufferSourceNode.start 计数一直为 1。窄屏收栏触发原 hide 停播，旧谱回到 01.01。未验证保持隐藏后的播放位置、实际听感、新工作站整合、实机输入法、主题或八语真实宿主全矩阵。浮窗沿用宿主控件，避免改变另一个停靠栏。
- 父端以会话为单位缓存最近一次有效的普通 JSON 对象，按序列化 UTF-8 最多 8 MiB（8,388,608 字节）。编辑器通过专属 port 提交 {studioDraft}，可在旧 {final:true,draft} 之前发送或同包附带。接收端沿用旧 750 ms 排空和实例检查，初始化消息同时给 draft 和 studioDraft。越界或编码失败时提示另存并保留旧值。工程校验由编辑器执行。仅页面内存，不含跨页恢复或自动保存保证。
- Node 24 单测 3/3 通过。使用模拟 React 和宿主、真实 MessageChannel，覆盖八语与切会话焦点、并存和最后交接、超限及异常对象。主控登记 tests/workspace.test.mjs 三条用例，正式构建、回归和最终集成由主控执行。

## 本机复现

在 music-together 下执行。最后一条复用 H 临时构建与脚本，需保留本机 .scratch，不作为发布依赖。

```powershell
$s=(Resolve-Path ../.scratch/DAW-03/H).Path
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=$s
$env:npm_config_prefix='C:/Program Files/nodejs'
node --check client.mjs
node --test tests/workspace.test.mjs
$env:LAB_DSH=(Resolve-Path ../.scratch/stable0101/RC6-mem/dsh-0.4.0-rc.2/node_modules/@deepseek-ai/dsh).Path
$env:LAB_BUNDLER=(Resolve-Path .scratch/node_modules/esbuild).Path
& ../.scratch/accept-polish/tools/py-3.12/Scripts/python.exe -X utf8 -B "$s/check.py" new
```
