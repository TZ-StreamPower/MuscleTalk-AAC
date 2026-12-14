# MuscleTalk-AAC · Claude 首次接手

> 启动短句　读取 CLAUDE.md，接手当前任务，按验收条件完成第一轮并用中文汇报。

MuscleTalk 探索怎样让表达困难且上肢操作受限的卒中后失语成人，用一次有意激活控制便携双语 AAC。先验证能否在 Yes / No 扫描中选择、取消和明确确认。信号检测不能直接推断语言意图。当前课程只做工程验证与评估计划。

## 从哪里开始

1. 以本仓 [AGENTS.md](../../AGENTS.md) 为约束，按 [协作规则](../../.handoff/OPERATIONS.md) 读取 [当前任务](../../.handoff/task.json)。历史工作单只作背景。若任务 ID 已更新，直接跟进新任务，跳过下方旧用例。
2. 记录当前分支、HEAD 与已跟踪改动。安装 PR #1 未合入时，从 `docs/agent-handoff-v1` 读取交接文件。合入后使用 `feature/v0.5.5-final-product-integration` 或其后续工作分支。不要覆盖已有修改、自动切换分支或假定本地与远端一致。
3. 运行 `python .handoff/sync.py --check`。如 gh 已登录，用 `python .handoff/sync.py --live` 只读核对两仓开发基线。该命令不显示未合入的 PR 内容。无法联网时记录已知 SHA 和未核实项，继续静态检查。
4. 先读 [协议说明](03-contract.md)，再对照 [信号协议](../../shared/input-protocol.json)、[配置](../../shared/profiles.json)、[输入过滤器](../../web/src/engine/inputFilter.ts) 和 [AAC 状态机](../../web/src/engine/aacEngine.ts)。

## AAC-001 · 第一轮交付

负责 RQ2。仅做只读审查。使用 binary-autoscan，记录起始焦点、扫描周期、不应期和显式确认条件。逐步检查以下 SYNTHETIC 轨迹，先从代码确定哪些动作可执行。

|阶段|要确认的行为|
|---|---|
|REST → 等待焦点 → SWITCH|只选择当前焦点，进入待确认状态时不发声|
|持续激活、重复序号|不得重复选择，区分拒绝原因|
|有效静息 → 等待取消 → 选择取消|返回后保持静默。取消若不可达，写明受阻的状态与输入|
|重新选择 → 静息 → 明确确认|仅确认目标可产生一次发声事件，区分请求发声与扬声器实际播放|
|断连 → 重连 → 未静息即激活|验证重新允许触发的条件，记录是否误操作|

用表格返回步骤、相对时间、seq、信号、置信度、焦点、接收或拒绝原因、确认状态、发声计数变化、源码依据。区分期望、静态推断与真实运行。将轨迹标记为 SYNTHETIC-MT-001，供 EMG-001 对照。

## 跨仓交接

顺序为 AAC-001 定义轨迹 → EMG-001 对齐信号 → AAC 回放并定位首个差异。两仓共享用例 ID，分别维护状态。查阅 [EMG 配套 PR](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/1) 和 [对方接手说明](https://github.com/TZ-StreamPower/MuscleTalk-EMG/blob/docs/agent-handoff-v1/docs/rmms/START-HERE.md)。分支清理后从配套 PR 的 Files changed 查阅，避免依赖固定本地路径。

首次回复直接给出任务 ID、核对的 SHA、验收表、未实测部分、待交接事项与下一步。遇到缺失证据明确标记。未经授权不提交、不推送、不访问私人实验目录。获得工作 PR 授权后，按协作规则更新任务和日志，附可复核的提交或测试链接。不要把安装 PR 或机器人草稿当作实验记录。

[研究目录](README.md) · [本仓安装 PR](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/1)

## 论文协作

[论文迭代档案](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/tree/91d5810b608121ef7a7988f750166bd1ef3904f8/report) · [PAPER-001](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/blob/91d5810b608121ef7a7988f750166bd1ef3904f8/report/06-handoff.md) · [最新论文 PR](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/pull/1)

论文工作以原研究仓 report/ 为入口。每轮提交注明实际版本、预期与实测差异、可公开证据、局限和对应图号。关注图 4–6 的确认、撤回与实际输出。 两端都以 SYNTHETIC-MT-001 标识同一用例。--live 会额外查询论文 PR 的当前 head 和状态，查询失败时按上述链接人工复核。独立的论文改动不会触发本仓 push 工作流。
