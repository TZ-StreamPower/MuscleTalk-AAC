# 03 · 从传感器数值到确认发声

[目录](README.md) · [协议](../../shared/input-protocol.json) · [配置](../../shared/profiles.json) · [Python 映射](https://github.com/TZ-StreamPower/MuscleTalk-EMG/blob/b4f4a1ec7a4ac2e8cc14adb6917498d5b5504990/software/aac_gateway/gateway.py)

## 当前断点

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
