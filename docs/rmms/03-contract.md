# 03 · 从传感器数值到确认发声

[目录](README.md) · [协议](../../shared/input-protocol.json) · [配置](../../shared/profiles.json) · [Python 映射](https://github.com/TZ-StreamPower/MuscleTalk-EMG/blob/b4f4a1ec7a4ac2e8cc14adb6917498d5b5504990/software/aac_gateway/gateway.py)

## 执行版本 v0.3.0 · AAC-003

2026-12-15 批准 §1–6 和 F1-A。以下条款来自[审批快照](11-contract-v0.3.md)。EMG-002 引用此页及提交 SHA。负责人后续允许修改 ble_input_adapter.cpp、input_arbiter.h 和解析测试。生成头文件仅随协议同步版本号。仍禁止刷机。

[回放记录与复现](log/AAC-003-2026-12-15.md) · [共享合成事件](../../web/tests/SYNTHETIC-MT-v0.3-events.json)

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

## 7. 确认焦点与验收

新弹窗默认取消。NEXT 为取消 → 播报 → 调整 → 取消，PREVIOUS 逆向。扫描本身不发声。选择后过早再次激活只会取消或被拒绝。当前 profile 下确认多等一次 1800 ms 扫描，Discussion 应报告此设计成本，不能当作测得的任务时长。调整或再生成后的显式复核沿用原行为。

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

## 附录 · v0.2 集成背景与历史配置

以下保留旧快照。研究线路以本文 §1–7 为准，旧 CLENCH 绑定仅为兼容参考。

[仓] reference 脚本订阅传感器数值。AAC 端等待的是带序号、信号名和置信度的手势事件。两端使用不同特征值 UUID。可连接传感器不代表 CoreS3 能直接消费数值。Python 的 to_command 只将 TRUE 映射为 SELECT、IDLE 映射为 IDLE，未映射状态返回 None。它没有构成 BLE 发送器，也没有替终端实现重置门控。

[案] 先用 PC 回放合成数据，经过 acquisition → processing → classification → aac_gateway，再以单一路径送到 Web。目标双 ESP32 方案需要明确由哪一端完成识别与封包。Python 和 CoreS3 先作为备选接收者，不预设传感器支持多连接。独立测试原始数值通路和手势通路。

|层次|输入和输出|必须保留的差别|
|---|---|---|
|采集|数值、单位、包序、接收时间、有效性|丢包不是静息，主机时间不等于传感器时间|
|识别|TRUE / FALSE / IDLE / REJECT|FALSE 不自动表示 No，低质量拒绝不能解锁|
|适配|有效激活可编码为 SWITCH，已证实静息可编码为 REST|无动作语义的激活不要伪装成识别出握拳。拒绝和断连不发送选择|
|输入仲裁|验证来源、序号、置信度、重置和不应期，按 profile 解析|只让一层负责语义映射。不要向 signal 字段写 SELECT|
|AAC|焦点 → 预览 → 确认或取消 → 输出|No 也是主动选择。无信号不替用户回答|

### 当前 JSON 配置快照

|profile|按键语义|最低置信度 / 不应期|
|---|---|---|
|binary-autoscan|CLENCH、CLOSE、SWITCH 选择；REST 空闲，扫描间隔 1800 ms|0.70 / 500 ms|
|two-command-emg|OPEN 前进，CLENCH 或 CLOSE 选择|0.72 / 450 ms|
|directional-sim|LEFT 后退一项，RIGHT 前进一项，OPEN 返回上层，CLENCH 选择|0.72 / 360 ms|

三者均要求明确确认与动作间静息。参数是配置值，不是优化结果。区分 PREVIOUS 与 BACK。LEFT / RIGHT 仅模拟，BLE 必须拒绝。协议里的 validatedEmg 是软件属性，没有实测效度含义。

### 传输与验收 [仓 + 案]

协议仍标 0.2.0，现有命令含 BACK。信号编码 REST 0、OPEN 1、CLENCH 2、SWITCH 3。ASCII CSV 顺序 SEQ,SIGNAL,CONFIDENCE；JSON 使用 seq/g/c；四字节格式为序号低字节、高字节、信号码、百分制置信度。文本置信度 0–1，禁止以常数冒充实测置信度。心跳 1000 ms，断连超时配置 3000 ms。按实际解析器确认边界和序号回绕。

|SYNTHETIC 用例|预期断言|
|---|---|
|REST → SWITCH → 持续 SWITCH|最多一次选择，未确认不发声|
|进入确认页 → REST → 间隔充分 → 再选择确认|恰好一次输出，记录实际目标与事件序号|
|相同 seq 重发、缺失 c、低置信度、过早重触|各自记录拒绝原因，焦点不因被拒事件跳变|
|REJECT 或超时后收到激活|拒绝不能模拟 REST，重连后先等待有效静息|
|BLE 送 LEFT / RIGHT|EXPERIMENTAL_BLE_BLOCKED，不切换目标|
|待确认时背景点击、取消、UNDO、过期候选返回|不能绕过确认，撤销不重播历史|
|模拟输入切换到真实链路|SIM / BLE / PAUSED 标识真实，禁止同时注入相同事件|

建议合成追踪字段为 case_id、source、protocol_rev、profile、seq、t_rx、state、signal、confidence、armed_before、decision、reason、focus_before、focus_after、pending_confirm、speech_seq、t_ui、t_play。只在同一时钟域计算延迟。以相同轨迹比较 TS 和 C++ 每一步，优先定位第一次分歧。
