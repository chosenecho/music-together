# 测试

Node 24 下在仓库运行 npm run regression。无需模型、DSH 配置或设备。L0 检查清单、语言、包和脚本。L1 逐音符和逐采样验证。L2 用模拟宿主、DOM 和音频时钟运行正式模块。逐项对照 tests/regression/baseline.json，失败、跳过和清单差异均阻止通过。结果见 .regression/report.json。变更基线前人工核对断言和反例。

修改客户端后，运行 npm install --prefix .scratch esbuild@0.25.12，再运行 node scripts/build.mjs 后接 DSH 0.4.0-rc.2 的 node_modules 目录。运行 npm pack --ignore-scripts --pack-destination .scratch 检查候选包。核对 THIRD_PARTY_NOTICES.md 与构建所用的 Zod 和 DSH Typert Protocol 版本及许可一致。首次载入编辑器不自动聚焦，打开换谱确认框时取消按钮仍排在首位。

可选实机检查包括切换语言和主题、窄窗操作、跨会话、手改抢回、设备回听、下载后重开并撤销。记录宿主版本和实际文件，区分脚本调用和模型自主完成。
