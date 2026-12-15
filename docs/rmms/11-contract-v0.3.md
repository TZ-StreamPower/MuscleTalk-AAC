# 输入合同 v0.3 · EMG → AAC 事件（03-contract 增补）

2026-12-15 · 起草：Claude · **状态：已批准（负责人 Tony，2026-12-15 01:04 UTC）：第 1–6 节整体通过；F1 选 A（默认焦点改为「取消」）；为 AAC-003 开放 AAC 固件改动。**批准后作为 AAC-003 的第一个提交写入 MuscleTalk-AAC `docs/rmms/03-contract.md`，EMG 仓的 EMG-002 引用同一份文本（不各自改写）。本草案只定规则，不改代码；代码改动在 AAC-003（Codex 执行）与 EMG-002（Claude 执行）中完成。

依据：AAC-001 发现 F1–F6（[AAC PR #2](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/2)）、EMG-001 待对齐项 P1–P6（[EMG PR #2](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/2)）、最终实验草案 §3.2，以及本次新核对的 F7。协议文件 `shared/input-protocol.json` 目前为 0.2.0；本合同批准后升为 0.3.0，保持向后兼容 0.2.0 的三种线上格式。

---

## 1. 线上只传信号，不传命令

|项|规则|解决|
|---|---|---|
|允许的信号|研究任务（binary-autoscan）只发 `SWITCH`、`REST` 两种；`OPEN`/`CLENCH` 保留给其他 profile；`LEFT`/`RIGHT` 继续在 BLE 上拒绝|P6、F5|
|禁止的字样|EMG 不得发送 `SELECT`、`IDLE`、`NEXT` 等命令名。命令只由 AAC 的 profile 绑定产生|F5（AAC 现把文本 `IDLE` 当作 REST、把 `SELECT` 静默丢弃）|
|不发事件的情况|识别为 REJECT、数据缺口、饱和、断连时都不发。拒绝不能解锁，缺包不是静息|03 现有原则|
|格式|沿用 0.2.0：ASCII `SEQ,SIGNAL,CONFIDENCE\n`、JSON `{"seq":1,"g":"SWITCH","c":0.88}`、4 字节二进制。V2 串口路径用 ASCII CSV（固件 `pollSerialSim` 已用同一解析器）|—|

## 2. 激活：边沿式

|项|规则|
|---|---|
|何时发 `SWITCH`|识别状态 TRUE 连续保持 ≥ T_on 后**发一次**；保持期间不再发|
|保持期间|不重复发送。若重复发送，AAC 仍以 `NEEDS_REST_REARM` 兜底拒绝（AAC-001 B1 已验证）|
|T_on|候选 150 ms，pilot 后冻结|

解决 P3。理由：减少重复包，让“一次激活 = 一个事件”在日志里可直接计数。

## 3. 静息：只发“已证实静息”，AAC 也设门槛

|项|规则|
|---|---|
|EMG 侧|识别状态 IDLE 连续 ≥ T_rest，且该时段样本无缺口、未饱和，才发一次 `REST`|
|AAC 侧（**代码改动**）|`REST` 也必须满足 `confidence ≥ profile.minConfidence` 才能重新允许激活；低于门槛的 REST 记 `LOW_CONFIDENCE` 并**不**解锁。Web `inputFilter.ts` 与 C++ `input_arbiter.cpp` 同步修改：把 REST 分支移到置信度检查之后|
|T_rest|候选 300 ms，pilot 后冻结|

解决 F2 / P1（两边都做）。AAC-001 的 E5 步骤（置信度 0.20 的 REST 解锁了随后的激活）改后应变为拒绝，E6 也随之被拒绝。

## 4. 置信度

`SWITCH`：c = clip(0.5 + 0.5·(x − θ)/(μ_act − θ), 0, 1)
`REST`：c = clip(0.5 + 0.5·(θ − x)/(θ − μ_rest), 0, 1)

x 为窗口中位包络，θ 为阈值，μ 为校准中位数。阈值处 c = 0.5，所以 θ 附近的边缘激活会被 AAC 的 0.70 门槛拒绝。禁止常数置信度。公式在 pilot 后与 θ 一起冻结（P2）。合成事件（EMG-002）直接写 c 值，不需要实现公式。

## 5. 序号 seq

|项|规则|
|---|---|
|范围|16 位无符号，每个**新事件** +1|
|重发|同一事件重发保持原 seq（AAC 以 `DUPLICATE_SEQ` 拒绝）|
|回绕|65535 → 0 视为新事件|
|重启 / 重连|发送端重启从 1 开始；AAC 在重连时清空 lastSeq（现有行为，AAC-001 E4 已验证）|
|乱序旧包|AAC 拒绝比 lastSeq 小、且差值在回绕窗口（< 32768）内的包，新增拒绝原因 `STALE_SEQ`（**代码改动**）|
|无 seq 的裸文本包|研究 profile 下拒绝，原因 `MISSING_SEQ`（**代码改动**）|

解决 F4 / P4。

## 6. 心跳与断连

|项|规则|
|---|---|
|心跳|1 Hz，BLE 上沿用现有心跳；3000 ms 无心跳即断连（固件已实现）|
|Web 回放|Web 不实现超时，回放中以显式 `LINK_DOWN` / `LINK_UP` 事件表示（F3，写明而不补实现）|
|V2 串口路径|串口没有链路状态，本合同不为它新增链路消息。V2 路径下断连测试只在 Web 回放（以及走 V3 时的 BLE 台架）上做，串口实验不注入断连，论文中注明|
|**断连时的待确认（F7，新发现）**|断连即**清除待确认**并回到选择前的焦点；重连后必须先收到有效 REST，再重新选择、再确认。现状：Web `SET_CONNECTION`（aacEngine.ts 1669 行）只设暂停标志，C++ `setPausedDisconnected`（aac_state_machine.cpp 234 行）同样不清 `confirmPending_`，重连后旧的待确认仍可被确认。**代码改动**，两端同步|

F7 是沟通完整性的直接风险（断连前的旧答案在重连后被说出），也是最终实验故障注入的主要用例之一。

## 7. 确认弹窗默认焦点（F1，待负责人决定）

现状：弹窗打开时默认焦点在「播报」，选择后只要 REST 再激活（≥ 500 ms，且在下一次扫描前）就会发声；要取消必须等一个扫描周期（1800 ms）。

|选项|效果|代价|
|---|---|---|
|**A（建议）默认焦点改为「取消」**|误选后什么都不做就不会发声；确认必须等扫描移到「播报」再激活，是真正的“第二次、有意的”确认|每次确认多等一个扫描周期（约 1.8 s），在 Discussion 中报告这个代价|
|B 保持「播报」|最快|误选后一次快速 REST + 激活即可发声，确认近似“双击”，削弱 RQ2 的论证|

## 8. 验收用例（AAC-003 与 EMG-002 共用，全部 SYNTHETIC）

|用例|输入要点|改后预期|
|---|---|---|
|SYNTHETIC-MT-001（更新）|AAC-001 原轨迹|E5 低置信度 REST 被拒，E6 被拒；若采用 F1-A，D2→D4 需多一个扫描步；全程发声请求仍恰好 1 次|
|SYNTHETIC-MT-002 断连清除待确认|选择 → 弹窗 → 断连 → 重连 → REST → 激活|重连后无弹窗，激活作用于普通焦点；发声请求 0 次|
|SYNTHETIC-MT-003 序号|重发同 seq、旧 seq、回绕 65535→0、无 seq|分别为 DUPLICATE_SEQ、STALE_SEQ、接受、MISSING_SEQ|
|SYNTHETIC-MT-004 命令字样|发 `SELECT`、`IDLE`|均拒绝并记原因，不再静默丢弃或误当 REST|

每个用例在 Web（vitest）与 C++（cross_platform_test）两端跑同一序列，逐步比对，先定位第一个差异。

## 9. 不在本合同内

阈值 θ、T_on、T_rest 的取值（pilot 后冻结）；四方向手势；L4 / LLM；BLE 发射端固件（门控 G2，12-17 决定）。

## 10. 负责人裁定（2026-12-15）

1. 第 1–6 节整体批准。
2. F1 选 A：确认弹窗默认焦点改为「取消」，确认多等一个扫描周期的代价写入 Discussion。
3. 开放 AAC 固件改动，范围限于 AAC-003：`input_arbiter.cpp`、`aac_state_machine.cpp` 及对应 C++ 测试；不包括刷机，刷机仍按 AAC-005 单独批准。

建议在 EMG `iterations/decision_log.csv` 补记为一条 D 记录（由 EMG-002 的工作 PR 写入）。
