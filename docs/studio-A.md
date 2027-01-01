# DAW-03 A · 工程读取和测量

G0 检查隔离 RC.2 SDK 的模型工具结果与音频输入契约，以合成数据验证最小披露。禁止外发。
G1 在旧工具增加独立只读 studioRead，编辑器仅生成结构化摘要和本地测量，服务端按请求类型重新校验。验证已知信号、无测量、额外参数、协议混用、隐私字段、会话隔离和旧谱回归。工作站不提供 AI 写入或听音。

## 交接接口

- 只传 `{"op":"studioRead"}`。工作站可读时，frame 直接回传 `StudioAnalysis.inspect(project,activeTrackId,measurement)`，不用包裹，不传曲谱 instance、selectionRevision 或 view。未打开时返回失败。旧 read 及其他曲谱命令维持原协议。
- 成功为 `{ok:true,format:"studio-1",version,bpm,bars,activeTrack,tracks,measurement,audioHeard:false,readOnly:true}`。activeTrack 从 1 数，无匹配为 null。每轨仅有 `{voice,notes,cutoffPoints,mute,solo}`，采样音色统一记为 sample，notes 和 cutoffPoints 均为数量。省略所有名称、ID、路径、音符内容、采样和自由文本。服务器按操作重新投影，不签发 view，不透传工作站错误文本。
- `StudioAnalysis.measure(left,right,rate=48000)` 接收非空等长 Float32Array，返回 `{rate,frames,peak,rms,correlation}`。peak 为双声道样本绝对值最大值，rms 为两声道所有样本的均方根，均为线性值。correlation 为左右声道归一化内积，任一声道无能量时为 null。无测量时整个 measurement 为 null。输入不合法抛 invalidAnalysis。实时回执由 StudioAnalysis.block 在渲染时附加 version、startFrame、endFrame、point、各指标算法及单位。服务端只接受 48 kHz、最多 16384 帧且在当前工程及四秒尾音内的单块，区间左闭右开。
- 读数只描述传入缓冲区，不能推断完整作品、响度 LUFS、真峰值或主观听感。调用方须在切换、修订或测量失效时清空旧值，无法确定属于当前版本时传 null。未实现工作站写入、候选或音频上传。

## 实测与复现

Node 24.22.3，音乐仓内执行。合成测试 46/46 通过，含本线 6 项及旧编辑器 40 项。覆盖静音、同反相、非法输入、白名单、超限、会话、取消和旧协议。基线、构建与真实宿主由主控统一验证。

```powershell
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=(Resolve-Path ../.scratch/DAW-03/A).Path
$env:npm_config_prefix='C:/Program Files/nodejs'
node --test tests/analysis.test.mjs tests/editor.test.mjs
```

G0 真实听音未通过。隔离 RC.2 的 dsh-llm/src/types.ts 定义文件引用转文本，dsh-llm-deepseek/src/serialize.ts 的工具结果支持文本和图片。用已装 esbuild 编译该序列化器，在本地以配对的合成工具调用和回执验证，audio、input_audio 均抛 UNSUPPORTED_CONTENT，文本通过。另用真实 RC.2 defineTool、模拟注册和会话运行本仓服务，额外 bpm 被拒，注入的名称未进入输出，渲染仅产生文本。未调用远端、真实模型、个人宿主或设备。结论限此适配器。

本机临时探针位于 A 线实验目录，依赖已有 SDK 和音乐仓 .scratch 中的 esbuild。沿用上面的进程环境执行。

```powershell
$sdk=(Resolve-Path ../.scratch/stable0101/RC6-mem/dsh-0.4.0-rc.2/node_modules/@deepseek-ai/dsh).Path
$env:NODE_PATH="$sdk/node_modules;$sdk/../.."
node "$env:TEMP/probe.cjs" $sdk
node "$env:TEMP/tool.cjs"
```
