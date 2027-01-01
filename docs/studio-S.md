# DAW-03 S 声音与混音

计划先在仅允许脚本和下载、允许自动播放的沙箱 iframe 内，以合成信号验证 48 kHz Web Audio 立体声回调、实时改参、跨块共享效果与离线一致性。通过后在 editor/sound.js 实现独立、可顺序推进的渲染器与 PCM16 导出，使用 tests/sound.test.mjs 核对帧位置、波形、尾音、混音、参数平滑和异常输入。主控负责实际宿主、播放控制与集成。

按架构第 4 节，create 监听独听，wav 忽略临时独听、保留静音。set 仅作用于当前渲染实例，手动调 cutoff 接管曲线。

## 交接接口

- StudioSound.rate 为 48000。frames(project) 不含尾音，绝对格位置一次取整。create(project) 从第 0 帧开始，复制声音所需数据。上层先按工程契约解析并排序自动化点。process(left,right) 覆写等长、不重叠的 Float32Array，跨块保留状态。position() 返回累计请求帧数。播放至 frames(project) + StudioSound.tail 后按静音继续推进，外层负责停止。不要将 48 kHz 数据直接交给不同采样率的回调。
- set(trackId,key,value) 支持 voice、attack、release（从下个起音生效，采样优先于 voice），以及音量 volume、等功率声像 pan、mute、solo、resonance、drive、delay、reverb（播放中用 240 帧过渡）。cutoff 自动化在两点间按 Hz 线性插值，两端保持首末值。手调后平滑接管，调用 setCurve 可恢复。mute 优先于 solo。已送入共享混响的尾音自然衰减，单轨隔离需从头新建实例。
- 六种内置声音均由代码合成。单声道采样线性插值变调，不循环。每轨共振低通、低架均衡和包络压缩、饱和、附点八分延迟。四条反馈延迟线组成共享立体声混响。总线软限幅。低架和压缩的引擎参数见 S2。
- wav(project) 同步返回 Uint8Array，48 kHz 立体声小端 PCM16，无归一化或抖动。保留固定 4 秒尾部，末 20 ms 淡出。长尾可能截短，短曲可能留白。长工程会阻塞调用线程，避免在实时回调内执行。
- RangeError 的 code 与 message 相同。soundProject 为输入不合约，soundBuffer 为声道缓冲错误，soundParameter 为轨道或参数无效。soundPolyphony 表示全曲任一时刻按每音预留 2 秒释放后超过 128 个并发声部。soundRenderLimit 表示同步 WAV 的各音符时长加设定释放时间合计超过 4800 声部秒。两项都会保守拒绝部分合法密集工程，不丢音降级。

## S 阶段实测与复现

在 music-together 的 PowerShell 中使用本轮 S 临时目录。探针和负载脚本只留本机临时目录，单测不需要这些文件。

~~~powershell
$d=(Resolve-Path ../.scratch/DAW-03/S).Path
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=$d
$env:npm_config_prefix='C:/Program Files/nodejs'
$py='../.scratch/accept-polish/tools/py-3.12/Scripts/python.exe'
node --check editor/sound.js
node --test tests/sound.test.mjs
& $py -X utf8 -B "$d/probe.py"
& $py -X utf8 -B "$d/probe.py" final
node "$d/bench.cjs"
~~~

- G0 先用双振荡器和共享延迟验证，再换正式引擎四轨合成工程。Playwright Chromium 149.0.7827.55 无头静音，srcdoc iframe 仅 allow-scripts、allow-downloads 和 autoplay。点击后真实 AudioContext 为 running、48000 Hz，ScriptProcessorNode 零输入双输出，每块 1024 帧。共 32768 帧，在 8192 帧改参，相对未改参对照从该帧首次改变。两次实验双声道回调缓冲与同算法离线大块逐帧最大绝对误差均为 0。正式引擎左右最大差 0.15065，峰值 0.51657，本次单块计算最大约 1.2 ms。该沙箱未暴露 audioWorklet。
- Node 24.22.3 语法检查和 8 项单测通过。包含起点、采样、音色相关性、包络、帧连续性、效果时序、自动化接管、独听与静音、损坏输入、超限、峰值和 WAV 回读。
- Windows 10.0.26100，Core Ultra X7 358H，约 32 GiB。合成四轨每小节主音 8、贝斯 8、和声 4、鼓 16，含共享混响。120 BPM、32 小节 1152 音符，末次导出 4.179 秒，13056044 字节。60 BPM、128 小节每轨保留隔一个音的子集共 2304 音符，20.318 秒，99072044 字节。同一 Node 进程累计最大常驻内存约 151 MiB。
- 以上只验证合成数据与回调内渲染。未验收 DSH 实际宿主、物理输出、人工盲听、十分钟掉音与端到端延迟。ScriptProcessorNode 在主线程工作，繁忙时有掉音风险。未覆盖完整 G1 的可编辑均衡压缩、自由路由、可选尾音或分轨交付。集成与基线由主控处理。

## S2 计划

按工单 05 和架构第 4 节，在实时与离线共用的轨道链中增加截止频率 LFO、低架增益与可关闭的压缩，保持旧参数默认输出。增加 setCurve 接口，在现有播放位置平滑恢复曲线。先保存合成旧版输出作对照，再验证参数范围、动态控制、曲线复制与失败原子性、分块和 WAV 一致性。只改声音模块、本页和声音单测。
追加计划为同步与异步 WAV 共用编码，验证进度、让出主线程、取消与快照隔离。

## S2 接口与结果

- 工程轨道与实例 set(id,key,value) 共用四项可选参数。lfoRate 为 0.1–12 Hz，默认 2。lfoDepth 为 0–1，默认 0。正弦调制叠加在自动化或手调截止频率上，最大上下各两个八度，结果限制到 100–18000 Hz。相位从引擎起点连续推进。lowGain 为相对原低架的增益，范围 ±12 dB，默认 0。compression 为 0–1，默认 0.5，超过包络阈值 0.32 后按 (0.32 / 包络值) 的 compression 次方调整增益，0 关闭。播放中用 240 帧平滑速率、深度、低架线性系数与压缩量。压缩包络独立连续跟踪。
- 实例 setCurve(id,automation) 同步复制替换并解除 cutoff 手动覆盖。传入本引擎起点相对格，整数严格递增，允许工程末端。中途恢复时在 240 帧内追到当前帧对应曲线，不重启播放。空数组回到最近一次 set 的 cutoff，未设置时回到初始基础值。若要回到另一个基础值，先 set 再传空数组。非法参数抛 soundParameter，原状态保留。
- StudioSound.wavAsync(project,onProgress) 返回 Promise<Uint8Array>，与 wav 共用快照与编码。同步完成工程编译，进度从 0 开始，每 32768 帧报告一次，末次为 1。每段开始前通过 setTimeout 让出主线程。可选同步回调返回 false 时拒绝并带 code 为 soundCancelled，回调异常直接透传。仍整块分配 WAV，段内无法中断，长工程可能影响同时播放。

在 music-together 用 Node 24.22.3 复现本轮验证。

~~~powershell
$d=(Resolve-Path ../.scratch/DAW-03/S2).Path
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=$d
$env:npm_config_prefix='C:/Program Files/nodejs'
node --check editor/sound.js
node --test tests/sound.test.mjs
~~~

语法检查通过，声音测试 14/14 通过，原 8 项原文保留。新增 6 项覆盖参数校验与平滑、低架频率选择性、压缩旁通、LFO 相位与速率、曲线交接、异步快照、让出线程、进度与取消。另与 S2 临时目录留存的修改前模块对照，137 BPM 一小节六音色合成工程含自动化、延迟、混响与失真，缺省新参数时 WAV 共 1104396 字节完全相同。本轮仅验证 Node 合成数据，未复测浏览器、宿主和物理设备。界面绑定、构建和回归基线由主控集成。
