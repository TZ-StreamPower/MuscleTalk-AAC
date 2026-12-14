# MuscleTalk · RMMS 个人项目交接

[论文迭代档案](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/tree/91d5810b608121ef7a7988f750166bd1ef3904f8/report) · [PAPER-001](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/blob/91d5810b608121ef7a7988f750166bd1ef3904f8/report/06-handoff.md) · [最新论文 PR](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/pull/1)

**[Claude 新会话 · 从这里开始](START-HERE.md)**

[当前任务](../../.handoff/task.json) · [协作与自动刷新](../../.handoff/OPERATIONS.md)

2026-12-14 · COMP0145 · 研究基线 v0.2.0 / 论文蓝图 v0.3.0 / AAC v0.5.5 开发中。三个版本号各管一件事。本文是开发记录与评估计划，不是完成研究的声明。

**本轮先证明一条最短路径。** 给定可重复的模拟输入，能否让用户在 Yes / No 间等待、选择、撤回、明确确认，并只在确认后产生一次预期输出？把识别、传输、界面、播放分开验收。没有信号质量证据也能独立检查后三层。

|接手任务|先读|读完应能回答|
|---|---|---|
|理解立项和范围|[01 设计决策](01-decisions.md)|为什么从沟通修复缩到一个输入，为什么仍保留完整 AAC|
|复查实验与电脑资产|[02 实验记录](02-experiments.md)|哪些是旧脚本、聊天记录、未来计划，哪些不能传给模型|
|连接 Python 与终端|[03 接口](03-contract.md)|什么可以触发选择，什么必须保持沉默|
|继续 UI、语音和固件|[04 终端](04-product.md)|哪一版正在运行，如何分辨屏幕、状态和音频问题|
|设计评估|[05 方法](05-evaluation.md)|RQ、假设、测量单位、分母与局限|
|撰写和录制|[06 文章](06-paper.md)|每节论证、图表、引用与提交检查|
|在 VS Code 继续|[07 工作单](07-next.md)|第一次会话、分 PR 范围、验收与回退|
|查证与更新|[08 来源](08-sources.md)|每项事实来自哪里，冲突时如何处理|
|与 Codex 对齐|[09 协作与问卷](09-codex-alignment.md)|谁执行、谁复核，收尾分工，待 Codex 回答的问题|

## 工作区地图

- [MuscleTalk-AAC @ 10e104c](https://github.com/TZ-StreamPower/MuscleTalk-AAC/tree/10e104c4863eae47c15130e4c23bd06475071f7b) 负责 RQ2、输入消费、模拟器、CoreS3 和离线表达。本文基于 `feature/v0.5.5-final-product-integration`。不要从 main 的演示倒推本版。
- [MuscleTalk-EMG @ b4f4a1e](https://github.com/TZ-StreamPower/MuscleTalk-EMG/tree/b4f4a1ec7a4ac2e8cc14adb6917498d5b5504990) 负责 RQ1。保留原研究仓历史。主流水线是骨架，另有已脱敏的旧脚本。研究规则见该仓 AGENTS、RESEARCH_SCOPE 和 docs/DATA_GOVERNANCE。
- [研究原仓 @ 5ae4050](https://github.com/TZ-StreamPower/EMG-MCI-AAC-RMMS-Individual-Project/tree/5ae4050954419c4f5d62f4bce33991b37e7617cf/docs/research/v0.2.0) 保存预实验设计。沿用而不在三个仓库分别改写协议。若修订协议，在 EMG 仓新增版本和差异说明。
- Design-Skills-Library 可供设计复盘，Zotero / literature agent 用于查文献。均不应成为离线运行依赖。研究与语音资产保留在本地。

**证据标识**　[仓] 指可定位的版本、代码或报告，代码存在不证明已运行。[述] 指此前对话或设备反馈，尚未复核原件。[案] 指历史方案或下一步。[缺] 表示无足够证据。课程 brief 优先约束提交范围。不得将原始记录、私密对话、参与者资料、密钥或设备镜像带入 PR 或 AI 上下文。
