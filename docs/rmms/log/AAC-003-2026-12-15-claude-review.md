# AAC-003 · Claude 独立复核

2026-12-15 · Claude · 复核结论：**退回 Codex，暂不标 done**。复核对象为 PR #5 头 `83fd0f8bc3c2f6fac9b4c42227107f9ea01a6f77`（实现提交 `4e1a21b`），对照基线为 #4 头 `cc014682f8b664de50850c163d3ab9ea38e0e398`。只读复跑，未修改实现代码、未刷机、未读取个人数据。

## 结论

|项目|结果|
|---|---|
|附件 SHA-256|`75feaa81…8532`，与 Codex 日志及项目共享的 emg-002-prep 原件一致|
|`npm run sync:firmware` + header diff|通过，无漂移|
|C++17 主机测试（原 4 组）|通过|
|C++17 `-DMT_PARSER_HOST_TEST` 线格式与回放|通过|
|C++17 `over_256_test`（CI 同款）|通过|
|`MT_REPLAY=/tmp/mt03` contractV03.test.js|5/5 通过。四组 SYNTHETIC 共 40 步 Web 与 C++ 逐步一致，发声请求 1/0/0/0|
|比较器有效性|将 `MT_REPLAY` 指向不含解析器的旧二进制后 4 项失败并报告首个差异步，说明比较确实执行|
|TypeScript `tsc --noEmit`|通过|
|`npm run build`|通过|
|`python .handoff/sync.py --check`|通过|
|**完整 Web 套件 `npm test`**|**3 失败 / 54 通过（16 文件）**。#4 基线为 52/52 全绿，因此是本 PR 引入的回归|
|PlatformIO `pio run -e m5stack-cores3`|**未运行**：本会话网络禁止访问 PlatformIO registry，无法安装 espressif32 平台|
|GitHub Actions|**无记录**：firmware-ci.yml 只在 push 到 main / feature/** 或向 main 开 PR 时触发，#4、#5 是叠放草稿 PR，从未触发 CI|

## 三个失败测试

|文件|失败断言|原因|
|---|---|---|
|tests/expressiveVoiceAndConfirm.test.ts:144|`modalFocusIndex` 期望 0（Speak Now 默认）|合同 v0.3 F1-A 改为默认「取消」(1)|
|tests/l4IntelligentComm.test.ts:253|L4 原句回退后一次 SELECT 即期望发声|同上，默认焦点为取消，SELECT 关闭弹窗|
|tests/researchSession.test.ts:101|v0.4.1 研究回放在 22,400 ms 完成任务|同上，轨迹末尾两次 CLENCH 现在打开再取消|

因果核验：仅在本地把 aacEngine.ts 中三处默认焦点与 NEXT 方向临时改回旧值，这三项即通过，同时 contractV03 的 3 组回放失败。已还原，工作树无改动。结论是三项失败全部来自有意的合同变更，属于旧测试仍断言「默认播报」，正是 Codex 日志第 4 步提醒的风险，不是新逻辑错误。

## 需要 Codex 处理（AAC-003 范围内）

1. 按合同 v0.3 更新上述三个旧测试：默认焦点断言改为 1；需要播报的路径先 NEXT 一步（取消→播报→调整）再 SELECT；researchSession 轨迹在 21,500 ms 后补一个扫描或 OPEN 步并重算完成时间，不要删除或跳过测试。
2. 在 firmware-ci.yml 的 Vitest 步骤里编译 `mt03` 并设置 `MT_REPLAY`，否则 CI 永远只验证 Web 一侧，40 步对照不会进 CI。
3. 叠放 PR 不触发 CI。合并到 feature/** 或 main 前需手动触发或在 Actions 中取得特定 SHA 的全绿记录。PlatformIO 编译需在可联网环境（Actions 或本机）补跑。

## 次要观察（不阻塞）

- 回放代码中 `assert(MtBleInputAdapter::parsePayload(...))` 把有副作用的调用放在 assert 内。以 `-DNDEBUG` 编译时解析不会执行。当前命令不带 NDEBUG，暂不影响结果，建议改为先调用再断言。
- 附件 `open_questions` 第 1 项（弹窗扫描顺序）已在实现中定为 取消→播报→调整，Web 与 C++ 一致。附件文本可在 EMG-002 正式化时同步关闭该问题。

## EMG-002 事件来源

- MuscleTalk-EMG 全部分支（main、claude/emg-001-signal-mapping、claude/final-experiment-design、docs/codex-lit-check-inventory、docs/agent-handoff-v1）中没有 EMG-002 编号、`SYNTHETIC-MT-v0.3-events.json` 或 protocol 0.3.0 事件文件。
- 本附件的来源是 RMMS 项目共享目录 `rmms-handoff/emg-002-prep/` 的预备稿（Claude 写作，SHA 一致），不是 EMG 仓的可核验提交，也没有生成测试。
- EMG #3（claude/final-experiment-design）`docs/research/v0.3.0-draft/synthetic/` 下也有 SYNTHETIC-MT-002…004，但含义不同：那边是长静息 10 min、阈值抖动、持续保持 10 s；本附件是断连清除、序号边界、未知信号。**同编号不同用例，不能互认**，EMG-002 正式化时需改名或建立映射表。
- 因此 AAC-004 继续保持待办，直到 EMG 仓有 EMG-002 的提交与生成测试。

## 复现命令

```bash
git checkout 83fd0f8bc3c2f6fac9b4c42227107f9ea01a6f77
npm ci
npm run sync:firmware && git diff --exit-code -- firmware/cores3/include/shared_aac_data.h
F="firmware/cores3/src/input_arbiter.cpp firmware/cores3/src/aac_state_machine.cpp firmware/cores3/src/l4_audio_bridge.cpp firmware/cores3/test/cross_platform_test.cpp"
g++ -std=c++17 -Wall -Wextra -Werror -Ifirmware/cores3/include $F -o /tmp/mt && /tmp/mt
g++ -std=c++17 -Wall -Wextra -Werror -Ifirmware/cores3/include $F -DMT_PARSER_HOST_TEST firmware/cores3/src/ble_input_adapter.cpp -o /tmp/mt03
MT_REPLAY=/tmp/mt03 npm --workspace web test     # 预期当前 3 失败 / 54 通过
npm --workspace web run typecheck && npm run build
python .handoff/sync.py --check
```

## 限制与回退

合成对照只说明两端实现一致，不代表识别率、延迟、真实 BLE、扬声器输出或临床效果。本记录只新增文档并修改 task.json，回退时删除本文件并恢复 task.json 至 `83fd0f8`。下一位责任人：Codex（修复旧测试与 CI 接入），之后由 Claude 再次复核。
