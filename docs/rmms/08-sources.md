# 08 · 证据索引与冲突处理

[目录](README.md) · 本轮覆盖可检索的项目对话、文件与远端快照。历史检索有片段和摘要，无法保证逐条完整，也未访问个人 Windows 工作区。本文保留与决策有关的内容，省略身份、原始生理记录及无关对话。

|来源与时间|本轮采用内容|边界|
|---|---|---|
|Individual_project_assessment_brief_2026.pdf|Evaluation Plan、提交格式、评分、AI 声明|课程范围优先于旧自测提案|
|Individual Project Proposal、研究问题与评估计划、传统 AAC、CareThread 工作稿 11/20|目标、最初的控制器与辅助表达、sEMG 转向|早期方案不可当现版|
|中风后失语症类型、EMG 原理、面部与手部比较、肌肉电脑接口、导师反馈 11/21–24|聚焦残余激活与自主选择，排除刺激与康复|动机和范围，不作为临床文献|
|采购以及实验设计、Research_Question_Development_v0.2.0.docx、Experimental_Design_EN_v0.2.0_Monochrome.docx 12/02|H1–H3、候选动作、阈值、双节点和失败分支|预实验计划|
|PhysioKit 教程、定制 AAC、定位肌电文件夹、分仓记录 12/03–09|EXP00–02 文件线索、EXP03 方向、PC 网关|脚本配置见 02，不转载个人测量结果|
|检索相关文献、项目开发统计、MuscleTalk_AAC_Paper_Reference_v0.3.0_Bilingual.docx 12/06|双 RQ、章节预算、六幅图、文献管理|论文蓝图不是协议替代品|
|研究方法课程笔记、统计与 SPSS 讨论|评估单位、条件顺序、描述统计、未来混合方法|课程介绍的方法不等于本项目已采用|
|CoreS3 调试与恢复反馈 12/07–09|布局约束、存储、备份与共享设备风险|设备状态按每次演示重新记录|

## 版本冲突表

- AAC main 的 README 为 0.1.0，开发分支 README 标 0.5.2，package.json 标 0.5.4，CHANGELOG 为 0.5.5 in progress。引用源代码时写分支加 SHA，不能用一个数字统一覆盖。
- AGENTS 保留早期 Single 和旧词库描述。新视觉目标与旧文档有差异。保留离线、确认、模拟标注、同步规则，若要修改冲突行为，单列协调 PR。profile 中的 List 与设备 Carousel 启动默认要分开测试。
- 旧描述称语音批次待生成。[10e104c](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/10e104c4863eae47c15130e4c23bd06475071f7b) 已更新生成报告，设备播放仍待验收。
- EMG 的 main 是框架，旧脚本在 reference。原研究仓“没有结果”与本地探索记录可以同时成立。不要直接拷贝旧脚本到生产模块。
- 旧文档的二元 True/False、动作 OPEN/CLOSE、操作 SELECT/NEXT 与回答 Yes/No 分属不同层。跨仓按实际 shared/input-protocol.json 与配置逐项核对。
- 课程约束以 brief 为准。实施事实看对应提交和可复现实验条件。设备事实看匹配固件与日期的实机记录。回忆用来定位，不足以覆盖前述证据。

更新时同步目录日期、来源 SHA、当前缺口与下一步，保留旧判断变化原因。若新增证据涉及人体或私有素材，只记录合规范围内的设计决定。
