# DAW-03 I · 采集与外设

## 计划
1. 按 client.mjs 的 iframe 权限在隔离 Chromium 检查模拟音频输入与 MIDI 策略，以合成事件验证断连清音和解除录写。禁止访问真实设备。
2. 在 editor/media.js 实现本地 WAV 采样和 SMF 音符交换，按 studio-1 限制检查输入。不能表示的演奏拒绝整次导入。
3. 用 tests/media.test.mjs 验证合成数据、边界、损坏文件和往返。宿主集成、基线与构建交主控。

## 交接结果

G0 设备路径受限，按 coverage.md 的采集与外设降级方案交付 G1 文件交换。没有新增依赖、设备入口或上传逻辑。主控可按下列接口接入，异常的 code 和 message 均为 wav 或 midi。建议界面在读入 ArrayBuffer 前按 file.size 检查上限，提示截取、量化和音色映射，成功解析后再替换。

- StudioMedia.sample(arrayBuffer) 读取至多 64 MiB 的小端 RIFF/WAVE，支持 PCM 8/16/24/32 位和 IEEE float32，单或双声道、8–192 kHz。检查 RIFF 长度、块边界及填充、唯一格式和数据块、帧对齐与速率。只解码前两秒，所取浮点值必须有限且在 ±1 内。双声道取平均，升采样线性插值，降采样按覆盖时长平均，返回 48 kHz 单声道普通数组，最多 96000 帧，根音 60。未做高阶抗混叠，不检查截取范围之外的浮点幅值。不支持压缩、RF64 或扩展格式。
- StudioMedia.midi(project) 返回 SMF 1 Uint8Array，960 PPQ，独立速度拍号轨加每个工程轨（含空轨和静音轨），尾部写满工程小节。交换音符和力度，按六种音色写近似 GM 程序，鼓走通道 10，挂采样的鼓按旋律钢琴导出。不写采样、名称、混音、效果和自动化。共享通道同音高重叠会拒绝。
- StudioMedia.fromMidi(arrayBuffer) 读至多 4 MiB、65536 事件的 SMF 0/1，返回新 studio-1 工程。可选第二参数为回调，成功时收到 {ppq,timing}，按源轨和事件顺序列出音符开关 {track,tick,step,errorTicks,on,key}，误差为量化后减原 tick。起止各自四舍五入到十六分音符，正中取后，零长度拒绝。力度 1–127 比例映射至 1–100，忽略松键力度。按最晚轨尾向上取整至小节。固定 4/4、60–180 BPM，默认 120，速度取三位小数。仅支持 PPQ，拒绝变速、换拍、控制器、弯音、SysEx、轨中换音色和未闭合音符。GM 零基程序 24–31、32–39、80–87、88–95 分别近似拨弦、贝斯、主音、铺底，其余旋律用钢琴。鼓限 36/38/42。
- 每轨单通道，旋律通道不能跨轨共享。SMF 1 多轨文件的首条纯元事件轨视为指挥轨，其余轨保留。文本、调号等元数据不写入工程。超出 8 轨、4096 音符、128 小节或遇不支持的演奏事件均整份拒绝。需要完整恢复请保存工程。

## 验证记录

从 music-together 运行 PowerShell，实验脚本仅保留在本机工单临时目录。

~~~powershell
$d=(Resolve-Path ../.scratch/DAW-03/I).Path
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=$d
$env:npm_config_prefix='C:/Program Files/nodejs'
$py='../.scratch/accept-polish/tools/py-3.12/Scripts/python.exe'
& $py -X utf8 -B "$d/probe.py"
node "$d/disconnect.cjs"
node --check editor/media.js
node --test tests/media.test.mjs
& $py -X utf8 -B "$d/browser.py"
node "$d/limits.cjs"
~~~

- 隔离 Chromium 149.0.7827.55，Playwright 拦截本地页面，模拟音频设备。顶层对照取得一条模拟音轨并停止。复现 client.mjs 的 allow-scripts allow-downloads 和 autoplay 后，子页源为 null，麦克风策略为 false，音频请求报 SecurityError。MIDI API 存在但策略为 false，未请求端口。独立模拟端口持有两音时断连，清音、解除录写、保留两条事件、重连不自动录写均通过。只验证模拟状态转换。未测真实 DSH、声卡、延迟、硬件或录音。
- Node 24.22.3 语法检查及 I01–I05 五项通过，包括逐字节截断、格式反例、空轨、运行状态、量化误差。受限 iframe 内正式模块读取合成双声道 44.1 kHz WAV 得 480 帧，全部为 0.25。E 示例 32 小节四轨 125/128/90/312 音符逐轨音色、音高、位置、长度、力度一致，挂样本后通过 StudioProject.parse。
- 8 轨 128 小节 4096 音符 180 BPM 往返 37027 字节一致。固定种子 500 次单比特变异中 281 次按 midi 拒绝，219 次生成通过 E 校验的工程。变异可产生另一份合法乐谱，此项仅检查安全失败与结构兼容。整包回归和宿主验收由主控负责。
