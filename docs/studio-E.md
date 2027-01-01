# DAW-03 E · 工程与编排

## 计划

1. G0 对照旧引擎的 wind-1 约束，用合成满谱验证迁移、JSON 断点重开、失败回滚、撤销重做和版本递增。按工单用新音色，保留旧谱原件，不宣称波形相同。
2. G0 通过后完成 G1 四轨示例、空白工程、独立小节复制。验证跨界、跨轨 ID 冲突、样本与容量上限。
3. 只运行本模块测试，交主控集成。文件保存与会话暂存由外层负责。

## 接口约定

StudioProject.parse 和 validate 接受工程对象，返回校验后的独立副本。create(project) 从该修订开始，read() 可用于 JSON 快照。edit 同步执行，copyBars 在传入的可变草稿上替换目标小节的音符，返回该草稿，可用 controller.edit(p => StudioProject.copyBars(p, id, 0, 4, 4))。自动化属于轨道，复制音符时不改曲线。

## 交接与结果

Node 24.22.3，在 music-together 运行 `node --check editor/project.js` 和 `node --test tests/project.test.mjs`。G0 首轮 4 项通过，G1 完成后共 9 项通过，零跳过。仅使用本模块和合成数据。

- 旧谱以 89、137 BPM 各迁移一份逆序 1408 音满谱。旋律按旧行映射为 72、69、67、64、62、60、57、55，鼓为 42、38、36。各轨内保留原顺序、ID、格位、时值和力度。兼容旧编辑器 read()，不带入选区和实例。**旧谱另留原件，新工程改用 piano 和 drums，音色改变。** 新工程另起 ID 和修订 1。工单格式没有来源字段，原谱 ID、版本和历史不会写入新工程。未验证旧波形兼容。
- empty() 为 8 小节一轨空钢琴。demo() 为 112 BPM，拨弦、铺底、贝斯、鼓四轨共 655 音，按界面计数第 1–4 小节前奏、5–10 主歌、11–18 副歌、19–22 过渡、23–30 第二遍副歌、31–32 尾奏。测试覆盖增轨、延长到 36 小节和独立修改，未调用声音模块或设备。
- 工程至少一轨，ID 和名称为 1–128 个 UTF-16 码元的非空白文本，不含 ASCII 控制字符。轨 ID 和音符 ID 各自全工程唯一。自动化按格排序，同格冲突拒绝。无采样的鼓轨仅 36、38、42。拒绝未知字段、稀疏数组和读取器。合成验证覆盖一亿长度稀疏数组、4096 音、单轨 96000 帧、合计 192000 帧及越限。上限针对已解析对象，读文件前的字节限制由外层负责。
- edit、undo、redo 成功后返回独立工程副本，修订加一。空历史撤销或重做返回 false。内存保留最近 32 次编辑，重开恢复快照内容和修订，不恢复撤销栈。复制按左闭右开区间，允许选段内部跨小节延音，拒绝越过选段边缘、源目标重叠和空源覆盖。外部存储、同会话交接、实际试听和整体验收留主控。
- 错误用 error.code 和同名 message。复制可区分 barRange、crossingNote、emptySource、missingTrack。格式和容量有 invalidProject、invalidFormat、invalidVoice、invalidDrum、invalidSample、invalidScore、scoreOverlap、projectLimit、duplicateNote、duplicateTrack、duplicatePoint。事务有 projectBusy、versionLimit、projectIdentity、asyncEdit。

## 两进程断点复现

在 music-together 运行以下 PowerShell。实测进程一在写入下一份文件的前 100 字符后按预期退出 23。进程二拒绝残件，显式打开上个完整版本 2，恢复 137 BPM，编辑到版本 3。仅验证分开存放的 JSON 快照。自动选取版本、断电落盘、宿主保存和跨窗口恢复未验证。

```powershell
$s="C:/WorkSpace/project/together/.scratch/DAW-03/E"
New-Item -ItemType Directory -Force $s | Out-Null
$env:TEMP=$env:TMP=$env:TMPDIR=$env:npm_config_cache=$s
$env:npm_config_prefix="C:/Program Files/nodejs"
node -e "const fs=require('node:fs'),P=require('./editor/project.js'),c=P.create(P.demo());c.edit(d=>d.bpm=137);const save=p=>JSON.stringify(p);fs.writeFileSync(process.env.TEMP+'/ok.json',save(c.read()));fs.writeFileSync(process.env.TEMP+'/next.tmp',save(c.edit(d=>d.bpm=89)).slice(0,100));process.exit(23)"
if($LASTEXITCODE -ne 23){throw 'fault injection failed'}
node -e "const fs=require('node:fs'),P=require('./editor/project.js'),a=require('node:assert/strict'),load=n=>P.create(JSON.parse(fs.readFileSync(process.env.TEMP+'/'+n,'utf8')));a.throws(()=>load('next.tmp'),SyntaxError);const c=load('ok.json');a.equal(c.read().version,2);a.equal(c.read().bpm,137);a.equal(c.edit(d=>d.bpm++).version,3);console.log('restart ok')"
```

## E2 复审计划

先用合成工程复现超限，再对解析和所有提交按紧凑 JSON 的 UTF-8 字节数设限，验证修订进位时失败也保留历史。补测采样鼓轨装卸与四项可选参数的边界、旧结构和重开。只运行工程模块测试，临时目录使用工作区下的 `.scratch/DAW-03/E2`。

### E2 结果

- 修复前，含 4096 个长 ID、192000 帧和八轨密集自动化的 8,632,336 字节工程可通过解析。现在 parse、validate 和提交后的紧凑 JSON 最大为 8,387,584 字节，给外层包装留 1 KiB。先按字段、ID 长度、点数和帧数估算上界，可能超限才精确编码。修订号增加位数时复核。超过上限报 `projectLimit`，不推进修订或移动历史。外层包装和文件读取仍由主控验证。
- 挂载有效采样的鼓轨接受 MIDI 0–127。卸载时仍有非鼓音高会报 `invalidDrum`，可以在同一次编辑中调整音符或音色再卸载。
- 轨道可选有限数值为 `lfoRate` 0.1–12 Hz、`lfoDepth` 0–1、`lowGain` −12–12 dB、`compression` 0–1，含端点。缺省不写字段，非法值报 `invalidProject`。声音默认值由声音模块处理。
- Node 24.22.3 在 music-together 运行 `node --check editor/project.js` 和 `node --test tests/project.test.mjs`，12 项通过，零跳过。覆盖上限、多 1 字节、编辑及撤销重做进位失败、装卸采样和可选参数往返。另在独立 Node 进程统计 JSON.stringify 调用，两轨各 96000 帧常量 0.25，创建、修改 lowGain、撤销、重做合计 0 次。此计数只覆盖工程模块，不含外层保存。
