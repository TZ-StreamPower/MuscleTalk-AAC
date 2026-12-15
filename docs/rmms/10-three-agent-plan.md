# 10 · Antigravity × Codex × Claude 三方交接与统筹计划（至 12-21）

[目录](README.md) · [协作规则](../../.handoff/OPERATIONS.md) · [任务](../../.handoff/task.json) · [Codex 对齐问卷 09（AAC PR #2）](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/2) · [最终实验草案](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/2)

2026-12-14 · 起草：Claude · **状态：负责人已批准（2026-12-15）**。输入合同 v0.3 已批准，见 [11-contract-v0.3](11-contract-v0.3.md)。本文只安排分工和顺序，不改研究协议、代码、`task.json` 或任何任务状态。批准后，各任务由各自的工作 PR 认领。

**硬约束（不变）**：论文 ≈3000 词 + ≤3 分钟视频，2026-12-21 16:00（英国时间）提交；研究问题 RQ1 + RQ2（D003）；L4 / LLM 与深度学习不进研究任务，写入 Limitations（D004）；只做研究者本人自测，n = 1，无患者（D005）；原始生理记录、凭据、设备备份不进 AI 上下文和 Git；AGENTS.md 优先；**每仓只保留一个当前工作项**。

---

## 1. Antigravity 最后一次上线做了什么

### 1.1 证据来源

|来源|看了什么|边界|
|---|---|---|
|AAC 全部 17 个远端分支的提交历史与 commit trailer|作者、时间、`Co-Authored-By`|所有提交作者都是负责人账户，只能靠内容与 trailer 判断|
|本机 Antigravity 对话 `bfc6e9b0…`（只读，负责人授权）|27 条用户指令、最后 30 步、最终汇报|只读取与 AAC 开发有关的指令和汇报；未读 `.user_uploaded`、凭据或 E 盘数据|
|本机 Codex 会话目录名|只看到 12-06、12-08、12-09、12-10 有会话目录|未打开内容，不能确认 Codex 做了什么|
|RMMS 项目文件夹 `E:\A. UCL\RMMS_ Individual Project`|目录清单|其中没有 Antigravity 工作区或对话记录|

### 1.2 结论：Antigravity 的版本链与最后状态

Antigravity 在一个长对话里，从 12-04 22:26 到 12-07 12:41（UTC）连续完成 v0.1.0 → v0.5.4 审听阶段。模型以 Gemini 4 Carbon / Hydrogen 为主（12-06 有一轮切到 Claude Sonnet 5.5）。工作副本在 Antigravity 自己的 scratch 目录（`~/.gemini/antigravity/scratch/MuscleTalk-AAC`），不在 RMMS 文件夹。

|版本|提交|日期|Antigravity 的目标（来自用户指令）|
|---|---|---|---|
|v0.1.0|d853b98|12-04|CoreS3 + Web 模拟器基线，BLE 输入适配器，**副 ESP32 EMG 发射端（留待以后）**，GitHub Pages 与固件 CI|
|v0.2.0|22b736a|12-05|手势与导航命令解耦，三种输入模式，L1–L4|
|v0.3.0 / v0.3.1|90d19ec / 991083a|12-05|工业风 UI、多语言、248 条 L3|
|v0.4.0 / v0.4.1|9b1bf8d / 3319b82|12-05|研究模式、CSV 回放、离线 TTS、五类错误分类|
|v0.5.0–v0.5.2|210fc42 / 73e7450 / 0a7d7cb|12-05–06|L4 候选、网关、语气、确认后重新生成（**现已划出研究范围**）|
|v0.5.3|215e45a|12-07|全面色块的包容性设计，目标 WCAG 2.2 AA|
|**v0.5.4 审听（最后一次上线）**|未由 Antigravity 提交；12-08 12:58 以 [38238ef](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/38238ef048691f2f0884929f605913eece04725a) checkpoint 保存|12-07 12:41|Kokoro 本地神经 TTS，四个声线（Willow / Atlas / Reed / Nova），104 条双语审听（208 个 WAV），Voice Library，CoreS3 按声线的 manifest（`PENDING_VOICE_APPROVAL`），本地 Vitest 52/52、`pio run` 与 C++17 测试**在本机**通过。**停在等待负责人批准声线，未做 2,272 条批量生成**|

12-08、12-10、12-12 之后 Antigravity 对话里只有后台任务被重启的系统通知，没有新的开发。

### 1.3 之后的提交不是 Antigravity 做的

|提交|日期|作者线索|内容|
|---|---|---|---|
|7ad5d99（`hardware/cores3-first-test`）|12-08|`Co-Authored-By: Claude Sonnet 5.5`|CoreS3 原生设置中心、图标、持久化，去掉 Single|
|0267473 → 10e104c（`feature/v0.5.5-final-product-integration`）|12-08 23:31 – 12-09 01:43|同上（8 个提交都带该 trailer）|v0.5.5 Phase 1/2、Voice Library 固件端、TF 资源库、音频修复、2,272 条批量生成完成|
|ba90997 起（`docs/agent-handoff-v1`、PR #1/#2）|12-14|负责人 + Claude|RMMS 交接文档、AAC-001|

因此 [09 问卷](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/2) 中“完整迭代文档在 Codex 那边”的前提需要 Codex 自己确认（Q-A1、Q-E6）：远端没有任何带 Codex 标记的提交。

### 1.4 Antigravity 留下的未完成目标

|编号|目标|现状|本期处理|
|---|---|---|---|
|G1|v0.5.4 声线批准 → 批量生成|10e104c 已生成 2,272 条，但 TF 卡复制、设备逐条可播放未验收|**做**：并入 CoreS3 台架验收（AAC-005）|
|G2|副 ESP32 BLE 发射端（v0.1.0 起就“留待以后”）|AAC 侧只有 BLE 客户端；EMG 侧 Shield 识别固件未开放|**按门控 G2 决定**：12-17 前未过台架就走 V2（USB 串口），BLE 写进 Future Work|
|G3|固件 / Web CI 全绿|`feature/v0.5.5` 上 8 次 CI 全部失败，失败步骤为 C++17 跨平台测试；PlatformIO 编译通过|**做**：AAC-002|
|G4|v0.5.5 Phase 1 实机外观|CHANGELOG 写明 “flashed, visually unverified by agent”；04 的 CoreS3 验收表全部是 [案]|**做**：AAC-005|
|G5|WCAG 2.2 AA|只有设计目标，无审查证据|**部分做**：对比度与焦点用自动检查 + 截图；不宣称合规|
|G6|版本与发布|tag 只到 v0.5.3，Release 只有 v0.5.2 预发布；`docs/versions` 只到 v0.5.2|**做**：AAC-006 冻结一个论文引用用的 tag|
|G7|GitHub Pages|本会话无法查询 Pages 状态|Antigravity 在 AG-0 中核对，非必需|
|G8|scratch 工作区与远端是否一致|未知|**先做**：AG-0 只读核对，防止丢失未推送的工作|
|—|L4 / LLM 继续打磨、更多声线、声音克隆、四方向手势、v0.6、UI 再设计|—|**冻结**，写入 Future Work（D004）|

“把能量发挥到极致”在本期的含义：**把已经造出来的东西在真机上跑通、测准、讲清楚**，而不是再加功能。Antigravity 的雄心里，与 RQ1/RQ2 直接相关的只有 G1–G4 和 G6，其余全部进 Future Work。

---

## 2. 三方各自最擅长什么，本期怎么用

|角色|长处（就本项目已观察到的）|本期主责|不做|
|---|---|---|---|
|**Antigravity**（Gemini，本机 Windows；2026-12-15 起增加搭建任务 EMG-003、AAC-005，见 [12](12-antigravity-build-handoff.md)）|在负责人电脑上长时间自主运行；有浏览器代理和截图；视觉与交互设计能力强（v0.3–v0.5.3 全部 UI 出自它手）；本机已有 Kokoro 环境（E 盘）与 PlatformIO；掌握自己的完整开发史|本机核对与台架：scratch 工作区对账、Web/CoreS3 截图与录屏、实机验收、论文图 5/图 6 与视频画面；导出 v0.1–v0.5.4 的迭代史|不读 EMG 原始数据和私人实验目录；不加功能、不改设计；不经批准不刷机；不调用在线 LLM|
|**Codex**|小而准的代码改动；TS ↔ C++ 一致性；测试与 CI 修复；严格复核|CI 恢复（AAC-002）、输入合同的代码落地（AAC-003）、复核 Claude 与 Antigravity 的每个 PR，逐项核对论文中的数字与提交|不替另一仓宣布完成；不改研究协议|
|**Claude**|研究文档、合同与日志；跨仓协调；中英文写作；数据治理把关；已执行 AAC-001 / EMG-001|合同文本、EMG 合成事件（EMG-002）、AAC 回放（AAC-004）、版本冻结文档（AAC-006）、论文正文|不碰设备；不从 CI 绿灯推断真机效果|
|**负责人 Tony**|唯一能批准、刷机、自测、提交论文|裁定、授权、n = 1 自测、最终提交|—|

**交接方式**：三方都不自动启动，负责人把第 5 节的启动指令贴给对应工具。所有提交在正文末尾加一行 trailer，区分执行者：`Agent: Antigravity (Gemini …)`、`Agent: Codex`、`Agent: Claude (…)`，解决“作者都是 Tony”的追溯问题，也直接用于论文的 AI 使用声明。

---

## 3. 工作队列（遵守一仓一项）

三个仓库各自只有一个当前项，所以三方可以**跨仓并行、仓内串行**。不占仓库的工作（本机核对、导出、截图）可以随时并行。

|仓库|顺序|任务|执行 / 复核|前置|验收|
|---|---|---|---|---|---|
|AAC|1|AAC-001 复核收尾|Codex / 负责人|—|PR #2 上的复核意见；task.json → done 或退回|
|AAC|2|AAC-002 CI 恢复绿灯|Codex / Claude|AAC-001 done|`feature/v0.5.5` 上 Actions 全绿的 URL；只修测试与 CI，不改行为|
|AAC|3|AAC-003 输入合同 v0.3 落地（F2 REST 置信度门槛、F7 断连清除待确认、seq 规则）|先 Claude 写 03-contract 增补，再 Codex 改 Web + 固件 + C++ 测试 / Claude 复核|负责人批准合同（最终实验 D006）并**开放固件改动**|SYNTHETIC-MT-001 回放 + 新故障注入用例在 Web 与 C++ 两端都通过|
|EMG|1|EMG-001 复核收尾|Codex / 负责人|—|同 AAC-001|
|EMG|2|EMG-002 按合同 v0.3 生成 SYNTHETIC 事件|Claude / Codex|合同文本已冻结|事件文件 + 测试；文件名与内容标 SYNTHETIC|
|AAC|4|AAC-004 回放 EMG-002 事件，定位首个差异|Claude / Codex|AAC-003、EMG-002|对照表；首个差异写到层（L3–L7）|
|EMG|3|EMG-003 PC → CoreS3 串口桥（V2 路径，**搭建**，见 [12](12-antigravity-build-handoff.md)）|Antigravity / Codex|EMG-002 done；负责人批准 pyserial|dry-run 测试通过；一次 MT-001 真机回放摘要|
|AAC|5|AAC-005 CoreS3 结构化事件日志 `[EVT]`/`[PLAY]`（**搭建**）+ 台架验收与演示录制（见 [12](12-antigravity-build-handoff.md)）|Antigravity（本机，负责人在场）/ Codex 复核|AAC-004；负责人批准刷写的固件 SHA|Actions 全绿；04 验收表逐行填实测；每段视频注明模式、版本、SIM / 实测|
|AAC|6|AAC-006 冻结论文版本：tag、`docs/versions/v0.5.3–v0.5.5`、发布说明|Claude / Codex|AAC-005；AG-1 导出|tag + Release；论文只引用该 tag 的 SHA|
|论文仓|—|PAPER-002 正文、图表、AI 声明|Claude 起草 / Codex 核对数字 / Antigravity 出图|见第 4 节|3000 词以内；每个数字能追到提交或日志|
|本机（不占仓）|随时|AG-0 scratch 工作区对账；AG-1 导出 v0.1–v0.5.4 迭代史与 AI 使用记录|Antigravity / Claude 整理|无|写到 `E:\A. UCL\RMMS_ Individual Project` 之外的独立导出目录，或直接交负责人；不含个人数据|

自测（n = 1）的数据采集和整理属于负责人与另一线程“梳理本地迭代文件与 EMG 实验数据”，本计划不安排任何 agent 读取原始记录。

---

## 4. 按 12-21 倒排

时间为英国时间。每天开始先 `python .handoff/sync.py --live` 看两仓状态。

|日期|Antigravity|Codex|Claude|负责人决策点|
|---|---|---|---|---|
|**12-14 周一**（今晚）|—|—|本计划（本 PR）|批准本计划|
|**12-15 周二**|AG-0：scratch 工作区 `git status` / `git log origin..HEAD` 对账，Pages 状态；AG-1：导出迭代史|AAC-001、EMG-001 复核；09 问卷 A、E 组作答；开始 AAC-002|起草合同 v0.3 文本（03-contract 增补，和 EMG 合同同一份）|F1 默认焦点；批准合同；是否开放固件改动|
|**12-16 周三**|Web 模拟器各模式截图（同一 SHA），为图 5 准备|AAC-002 合并；AAC-003 代码|EMG-002 合成事件；复核 AAC-003|合并 AAC-002|
|**12-17 周四**|准备台架：确认设备、TF 卡清单、固件 SHA（只读，不刷）|复核 EMG-002|AAC-004 回放、首个差异|**门控 G2**：V3 BLE 还是 V2 串口；批准刷写哪个 SHA|
|**12-18 周五**|AAC-005 台架验收与录制（负责人在场）|复核 AAC-005 证据|论文 Method、System 节|开始 n = 1 自测|
|**12-19 周六**|补拍；图 5 迭代对比、图 6 实物标注|逐条核对论文数字与提交|AAC-006 冻结 tag；Results（只写工程验证 + 自测描述统计）|自测结束|
|**12-20 周日**|视频剪辑素材与字幕（≤3 分钟，标 SIM / 实测）|全文事实核对；引用格式|Discussion、Limitations（L4 / LLM、深度学习、n = 1）、AI 使用声明|通读|
|**12-21 周一**|—|最终核对|按负责人意见修改，生成 PDF|**16:00 前提交**|

**停止条件**：12-18 18:00 前 AAC-005 没打通，就停止一切实机工作，视频只用 SIM 路径并在画面标注，论文把实机部分写进 Evaluation Plan。12-19 之后不再合并任何功能代码。

---

## 5. 启动指令（负责人复制粘贴）

### 5.1 Antigravity

> 你之前在本机开发了 MuscleTalk-AAC v0.1.0–v0.5.4，停在 v0.5.4 声线审听。之后 v0.5.5 由别的 agent 完成，项目已转入 RMMS 论文收尾，截止 12-21。先读仓库 `docs/agent-handoff-v1` 分支的 AGENTS.md、`.handoff/OPERATIONS.md`、`docs/rmms/README.md` 和 `docs/rmms/10-three-agent-plan.md`。
>
> 本轮只做 AG-0 和 AG-1，均为只读：
> 1. 在你的 scratch 工作区运行 `git status`、`git branch -vv`、`git log --oneline origin/feature/v0.5.4-kokoro-voice-library..HEAD`，列出所有未推送的提交或未跟踪的修改及用途，不要提交、推送、删除或切换分支。
> 2. 从你自己的对话记录导出 v0.1.0–v0.5.4 每版的：用户目标、你做出的设计决定与放弃的方案、验证方式与结果、遗留问题、对应提交 SHA、你使用的模型。不要包含个人信息、设备地址、密钥、上传的图片或 E 盘实验数据。写成一个 Markdown 文件交给负责人。
>
> 不要加功能、不要改 UI、不要刷机、不要调用在线 LLM、不要读 EMG 或实验数据目录。用中文汇报。

### 5.2 Codex

> 先读 AGENTS.md、`.handoff/OPERATIONS.md`、`.handoff/task.json`，再读 `docs/rmms/10-three-agent-plan.md` 和 AAC PR #2 中的 `docs/rmms/09-codex-alignment.md`。本轮：
> 1. 复核 AAC PR #2 与 EMG PR #2（AAC-001 / EMG-001），意见写在 PR 评论，结论同步 task.json。
> 2. 在 09 问卷中作答 A1、A2、E1、E6。特别说明：12-08 至 12-10 你在本机是否改过这两个仓库；远端没有带 Codex 标记的提交。
> 3. 负责人批准后认领 AAC-002：只修 `feature/v0.5.5` 上 C++17 测试编译失败（run 48207200830），不改运行行为，交付 Actions 全绿的 URL。
>
> 提交正文末尾加 `Agent: Codex`。用中文汇报。

### 5.3 Claude

> 读取 CLAUDE.md 和 `docs/rmms/10-three-agent-plan.md`，按第 3 节队列接手当前分配给 Claude 的任务，用中文汇报。

---

## 6. 风险与回退

|风险|信号|处理|
|---|---|---|
|Antigravity 习惯扩展范围（历史上每版都加了新功能）|PR 出现新组件、新声线、新 L4 能力|复核时直接退回；本期只接受验收、截图、导出|
|本机通过、CI 不通过（v0.5.4 本机 C++ 测试通过，CI 一直红）|只有本机日志|以 Actions URL 为准；本机结果只作参考|
|scratch 工作区有未推送的修改，与远端分叉|AG-0 发现差异|不合并，先由负责人决定是否另开 checkpoint 分支保存|
|同一仓库两个 agent 同时动手|同 ID 两个开放 PR|按 OPERATIONS 第 2 条暂停，后来者只做复核|
|刷机破坏设备上的可用版本|—|刷机前记录当前固件、备份清单（不进 Git）；只刷负责人批准的 SHA|
|把 SIM 当实测写进论文|图或视频无标注|Codex 核对每幅图和每段视频的来源标签|

回退：本文是独立文档，删除本文件即可，不影响代码、任务状态或其他交接文档。
