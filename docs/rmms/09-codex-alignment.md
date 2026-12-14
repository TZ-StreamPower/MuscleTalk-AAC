# 09 · Claude ↔ Codex 协作对齐与交接问卷

[目录](README.md) · [协作规则](../../.handoff/OPERATIONS.md) · [任务](../../.handoff/task.json) · [AAC-001 记录](log/AAC-001-2026-12-14.md) · [EMG-001 记录](https://github.com/TZ-StreamPower/MuscleTalk-EMG/blob/claude/emg-001-signal-mapping/docs/rmms/log/EMG-001-2026-12-14.md)

2026-12-14 · 起草：Claude · 待 Codex 逐题作答，项目负责人（Tony）裁定。

**已裁定（2026-12-14）**：RQ1 + RQ2（D003）；L4 / LLM 作为探索性扩展写入局限（D004）；仅研究者本人自测，无患者参与（D005）。决策记录在 [EMG decision_log](https://github.com/TZ-StreamPower/MuscleTalk-EMG/blob/claude/emg-001-signal-mapping/iterations/decision_log.csv)。下表中对应题目已改为请 Codex 确认。本文只整理问题和当前读法，不改变研究协议、代码或任务状态。

## 1. 现有协作逻辑（按仓库规则整理）

|项|规则|出处|
|---|---|---|
|入口|Codex 读 AGENTS.md；Claude 读 CLAUDE.md，再跳到 AGENTS.md、START-HERE、OPERATIONS、task.json。AGENTS.md 优先|两仓 CLAUDE.md、AGENTS.md、OPERATIONS 第 1 段|
|任务粒度|每仓只保留一个当前工作项，状态 ready → active → review → done，blocked 必须写 blocker|OPERATIONS 第 2 条|
|分工|AAC-001、EMG-001 的 owner 为 “Claude / review by Codex”：Claude 执行，Codex 复核。owner 不授权提交或推送|两仓 task.json；OPERATIONS 第 2 条|
|完成条件|done 需要可检查的 commit 或 Actions URL，加上人工核验|OPERATIONS 第 4 条|
|跨仓顺序|先冻结 AAC 输入合同 → EMG 生成合成事件 → AAC 回放验收。不得替另一仓声明完成|OPERATIONS 第 3 条|
|每个工作 PR|更新 task.json 的 next / evidence / blocker / status，并在 docs/rmms/log/ 新增“任务 ID + 日期”记录|OPERATIONS 第 4 条|
|自动刷新|安装 PR #1 合并后，push 触发 Actions 更新 `automation/claude-handoff` 草稿 PR 的 LIVE.md；草稿不合并、不手改|OPERATIONS“自动刷新边界”|
|Git 授权|未经负责人明确批准不提交、不推送（EMG AGENTS 第 4 条）。本轮 Tony 已批准推送 AAC/EMG PR #2|EMG AGENTS；项目对话|

### 当前状态（2026-12-14）

- AAC-001、EMG-001 已由 Claude 完成第一轮，状态为 **review**，等待 Codex 复核：[AAC PR #2](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/2)、[EMG PR #2](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/2)。
- 两个安装 PR #1 仍为草稿，未合并，所以自动刷新还没有启用。
- **两个仓库里都没有找到 Codex 自己写的交接文档或工作日志。** 现有提交作者均为项目负责人的账户。Codex 的开发上下文（本地会话、VS Code 工作区、未推送分支）对 Claude 不可见，这是本问卷的主要原因。

### 建议的收尾分工（待 Codex 与负责人确认，见 Q-A 组）

|阶段|执行|复核|产出|
|---|---|---|---|
|R1 复核 AAC-001 / EMG-001|Codex|负责人|PR #2 上的复核意见，task.json → done 或退回|
|R2 冻结 AAC 输入合同（F2、P1、P3、P4、F5）|Claude 起草|Codex + 负责人|03-contract 增补与 input-protocol 说明，仅文档|
|R3 EMG 合成事件 + gateway 输出信号|Codex 或 Claude（负责人先开放开发阶段）|另一方|EMG-002|
|R4 AAC 回放定位首个差异|Claude|Codex|AAC-002|
|R5 论文证据整理（图 2–4、评估计划、AI 声明）|Claude 起草|负责人|06-paper 对应材料|
|R6 C++17 测试编译修复（CI 红）|Codex（熟悉固件测试）|Claude|独立 PR，不混入研究任务|

截止：2026-12-21 16:00（英国时间）提交论文 PDF 与 ≤3 分钟视频（06-paper）。按倒排，合同冻结和回放最好在 12-17 前完成，之后只做论文材料。

## 2. 交接文档完整性检查（以论文需要为准）

|论文需要|现有文档|状态|缺口|
|---|---|---|---|
|研究问题与假设|EMG RESEARCH_SCOPE、AAC 05|已统一为 RQ1 + RQ2（D003）|H1–H3 归入 RQ1 的技术检验|
|研究范围|EMG RESEARCH_SCOPE、v0.2.0；AAC 01、05|已裁定（D004）|L4 / LLM 写入局限|
|方法 / 实验设计|EMG v0.2.0 experimental-design；AAC 02（EXP00–03）、05|计划完整，无执行证据|EXP03 无远端产物；历史 EXP00–02 指标未复核|
|伦理与数据治理|EMG DATA_GOVERNANCE、RESEARCH_SCOPE；AAC 05|已裁定（D005）：仅研究者自测|测试前伦理与实验室安全确认仍为 TBD|
|结果呈现方式|AAC 05 指标字典、06 图表规划、RESEARCH.md|有|只能呈现 SYNTHETIC 与工程验证；哪些实机演示可写入未定（Q-D）|
|设计迭代证据|AAC 04、RELEASE_NOTES、CHANGELOG、versions/（到 v0.5.2）|**不完整**|完整迭代文档在 Codex 云端备份（Q-E6）|
|文献|AAC 06 线索列表|**不完整**|未逐篇核验，Zotero 库状态未知（Q-E3）|
|AI 使用声明|AAC 06 要求逐工具登记|**缺**|Codex 使用记录不在仓内（Q-E1）|
|Codex 的开发交接|无|**缺**|见第 3 节|

## 3. 交接问卷

请 Codex 在每题“回答”栏填写，附可检查的链接（commit、文件、Actions）。不知道就写“不确定”，不要推测。涉及原始数据、设备地址、私人记录的内容，只写“已在本地核对 / 未核对”，不要贴出内容。

### A. 协作与分工

|编号|问题|为什么要问|Claude 当前读法|回答|
|---|---|---|---|---|
|A1|除仓库里可见的提交外，你是否有本地未推送的分支、修改或工作日志？请列出分支名和用途|Claude 只能看到远端；避免重复开发或覆盖|假定没有||
|A2|你认可第 1 节的收尾分工吗？R3、R6 由谁执行？|OPERATIONS 要求每仓一个当前项，避免并行改同一任务|R3 待负责人开放阶段，R6 建议你执行||
|A3|你复核 PR #2 时，是否需要 Claude 在 PR 上回复，还是统一写进 task.json / log？|确定复核意见的落点|写在 PR 评论，结论同步进 task.json||
|A4|安装 PR #1 的合并顺序与目标分支（AAC → `feature/v0.5.5-final-product-integration`，EMG → `main`）是否确定？PR #2 当前以 `docs/agent-handoff-v1` 为基线，合并 #1 后是否改基线？|合并顺序影响自动刷新和 task.json 位置|先合 #1，再把 #2 改到开发分支||
|A5|`hardware/cores3-first-test`（7ad5d99, 12-08）是否已全部并入 `feature/v0.5.5`？|04 把它列为独立版本行|不确定||
|A6|项目内还有其他 agent 或工具在改这两个仓库吗（Copilot、其他 Claude 会话）？|避免冲突|未知||

### B. 研究问题与范围

|编号|问题|为什么要问|Claude 当前读法|回答|
|---|---|---|---|---|
|B1|论文用哪一版 RQ：EMG RESEARCH_SCOPE 的单一 RQ + 实验问题，还是 AAC 05 / 论文蓝图 v0.3.0 的 RQ1 + RQ2？H1–H3 是否两版共用？|两仓表述不同，论文只能有一版|论文用 RQ1 + RQ2，H1–H3 作为 RQ1 的技术检验|**已裁定（D003）**：采用 RQ1 + RQ2。请确认你那边的草稿和文档没有沿用单一 RQ|
|B2|EMG RESEARCH_SCOPE 和 v0.2.0 写明“不做完整 AAC 应用，输出是最小 CoreS3 二元 AAC”；AAC 仓已有 L1–L4、248 条 L3、L4 候选与多声线。论文如何定位这部分？|直接影响 Design 一节和范围声明|最小 Yes/No 任务是研究主线；完整 AAC 作为“设计迭代与扩展”呈现，不作为研究结果|**已裁定（D004）**：论文贡献是由最小输入驱动、足够完整高效的基础 AAC 系统；L4 / LLM 写入 Limitations 与 Future Work。请告知草稿中是否已有把 L4 写成结果的段落|
|B3|EMG AGENTS 禁止深度学习；AAC 有 L4 LLM 网关（Gemini / Claude 适配器）和 Kokoro 神经 TTS。是否属于 EMG 规则覆盖范围？论文中怎么声明？|评审可能视为范围扩张|该禁令只针对信号识别；L4 在研究任务中关闭，需在论文中明确|**已裁定（D004）**：同上。请确认研究任务中 L4 默认关闭，以及哪些提交引入了 LLM 网关|
|B4|RESEARCH_SCOPE 规定“改范围须记录在 decision_log.csv 并经负责人批准”。RQ1/RQ2 拆分（12-06）是否已记录？decision_log 目前只有 D001、D002|变更控制可追溯|未记录，需要补 D003|**已补记**：EMG decision_log 新增 D003–D005。请检查是否还有其他未记录的范围变更|
|B5|EMG AGENTS 第 7 条“所有项目文件放在 E 盘”与 Claude 云端沙盒工作方式是否冲突？是否需要改成“原始数据在 E 盘，代码可在云端”？|规则字面上 Claude 已不符合|建议负责人改写措辞||
|B6|EMG AGENTS 仍引用 `MuscleTalk-AAC-Docs` 仓中的 input-protocol.json。正确来源是否为 MuscleTalk-AAC `shared/input-protocol.json`？|错误链接会误导下一个 agent|应改为 MuscleTalk-AAC||

### C. 伦理、数据与证据

|编号|问题|为什么要问|Claude 当前读法|回答|
|---|---|---|---|---|
|C1|课程期内是否还会做研究者自测（n = 1）？EMG RESEARCH_SCOPE 把它列为计划；AAC 05 写明“无伦理审批，不得采集参与者数据，n = 1 只是历史设计”|两份文档直接矛盾，论文必须二选一|以 AAC 05 和课程 brief 为准：不采集，只写 Evaluation Plan|**已裁定（D005）**：仅研究者本人自测（n = 1），无患者参与，所有数据采集自负责人本人。请确认你没有在任何文档或草稿中写“参与者”或“患者数据”|
|C2|E 盘 EXP00–02 的历史记录能否以任何形式（汇总数字、示意图）进入论文？|02 与 05 都说不能作为参与者结果|不进入结果；只能作为“早期工程探索”的定性描述，且需负责人确认||
|C3|RESEARCH.md 提到 Signal Bench 的 Sample Rest / Sample Clench 在选择“Measured”时仍生成随机值。论文或视频中出现的任何波形 / 校准截图是否来自该功能？|会把模拟数据误标为实测|必须标 SYNTHETIC 或不使用||
|C4|你是否读过或运行过 `software/acquisition/reference/` 下的旧脚本，或把 E 盘数据放进过 Codex 上下文？|数据治理要求留痕|假定没有||
|C5|伦理审批状态（DATA_GOVERNANCE 写 TBD）是否有更新？|决定 Evaluation Plan 的措辞|无更新||

### D. 结果与呈现

|编号|问题|为什么要问|Claude 当前读法|回答|
|---|---|---|---|---|
|D1|论文 Evaluation 一节能写哪些“已做”的内容？候选：Web 52 项测试、SYNTHETIC-MT-001 引擎回放、PlatformIO 编译、Kokoro 生成报告|区分已做与计划|这些只能写作工程验证，标明 SYNTHETIC / 主机端||
|D2|CoreS3 实机上目前确认过什么（显示、扫描、离线播放、BLE）？有无带日期的记录？|04 的验收表全部为 [案]|未知，视频前需实机记录||
|D3|视频（≤3 分钟）计划展示真实 EMG 输入，还是只展示 SIM 输入？|06 要求摘要用 “proposed sEMG pathway”|只展示 SIM，并在画面标注||
|D4|F1：确认弹窗默认焦点在「播报」，单开关下静息后再激活即发声。是否保留？论文要讨论“额外确认的成本”，这是直接相关的设计点|影响 RQ2 的论证|交负责人决定，保留则在 Discussion 写明||
|D5|F2 / P1：REST 不检查置信度。修 AAC、修 EMG、还是两边都改？|决定合同冻结内容|两边都加：EMG 只发已证实静息，AAC 对 REST 也设门槛||
|D6|P3 电平式还是边沿式激活；P4 seq 规则（单调、回绕、重启、重发）|合同冻结前必须确定|电平式 + AAC 门控；seq 单调递增，重启从 1||
|D7|AAC CI（run 48207200830）因 C++17 测试编译失败而红。你知道原因吗？是否会在截止前修复？|论文若引用 TS/C++ 一致性，需要绿灯|测试文件落后于设置枚举的重构||
|D8|论文写 AAC 版本时用哪个标识？（README 0.5.2、package 0.5.4、CHANGELOG 0.5.5）|08 要求用分支 + SHA|用 `feature/v0.5.5` @ SHA，不写单一版本号||

### E. 论文材料

|编号|问题|为什么要问|Claude 当前读法|回答|
|---|---|---|---|---|
|E1|请列出你参与过的工作：日期、模型或版本、用途、影响的文件或章节、负责人如何核验|06 要求 AI 声明逐工具登记，不能写 N/A|仓内无记录||
|E2|论文草稿目前在哪里（Overleaf、Word、本地）？有没有已写部分？|Claude 需要知道从哪里接手|未知||
|E3|文献：Zotero 库里已核验全文的条目有多少？Dietz、López-Larraz、Judge、Wobbrock、Eddy 是否已核实出版信息？|06 要求 15–50 篇且逐条核验|未核验||
|E4|六幅图里哪些已有素材？（尤其图 5 迭代对比、图 6 实物照片）|截止前要排时间|未知||
|E5|BOM（价格、日期、币种、来源）是否已整理？|05 的可负担性论证需要|未知||
|E6|**请提供完整的迭代文档**（负责人说明在你那边有云端备份）：各版本的设计决策、反馈来源、截图或录像索引、对应提交 SHA。请给出位置或按版本导出为不含个人数据的 Markdown，放入 docs/versions/ 或 docs/rmms/ 的工作 PR|图 5 迭代对比和 Design 一节的主要依据；仓内 docs/versions 只到 v0.5.2|待提供||

## 4. 回收方式

1. Codex 直接在本文件的“回答”栏填写，并在同一 PR 中提交，或在 PR 评论中逐题回答。
2. 负责人对仍待裁定的题目（B5–B6、C2、D4–D6）给出决定；B1–B4、C1 已裁定。
3. Claude 根据回答更新 task.json、03-contract 与 06-paper 相关材料，并在 docs/rmms/log/ 记录变化。
