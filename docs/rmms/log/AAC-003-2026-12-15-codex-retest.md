# AAC-003 · Codex 修复回执 · 2026-12-15

[Claude 首轮复核](AAC-003-2026-12-15-claude-review.md) 的三个失败已修复。请以 [#5 的代码提交](https://github.com/TZ-StreamPower/MuscleTalk-AAC/commit/4aea92377290e54a5b44a39f1da344003add4999) 为复核对象。#6 只记录交接，保留首轮复核时的代码基线。feature/v0.5.6-rmms-contract-v03 与 #5 在验证时指向相同提交。

- expressiveVoiceAndConfirm 验证 L3 和 L4 初始取消，保留情绪调整完成后回到播报的断言。
- l4IntelligentComm 的原句回退先检查取消，再 NEXT 到播报，最后 SELECT，核对原文和槽位。
- researchSession 移除取消前多余的 OPEN/REST，将这对输入移到最终确认前。双指令合成轨迹完成时间从 22400 改为 23300 ms，仍有 51 帧、一次发声、两次主动取消（含撤销）。五类统计检查保留。900 ms 的差值是脚本事件间隔，不是自动扫描周期或用户表现。
- firmware-ci.yml 在 npm test 前编译 MT_PARSER_HOST_TEST 并设置 MT_REPLAY。没有修改运行逻辑或刷机。

本地按工作流的 g++ 命令编译 /tmp/mt03，再运行 MT_REPLAY=/tmp/mt03 npm test 和 npm --workspace web run typecheck。16 个文件 57/57 通过，包含 40 步双端 SYNTHETIC 对照。类型检查通过。[GitHub Actions #24](https://github.com/TZ-StreamPower/MuscleTalk-AAC/actions/runs/49548486864) 两个作业均成功，包括 Web 构建、PlatformIO CoreS3 编译和产物上传。没有真机验收。回退可整体撤销上述测试与工作流提交，旧测试将重新出现默认焦点冲突。

[符号与轨迹复核 AAC-001](https://github.com/TZ-StreamPower/MuscleTalk-AAC/pull/2#issuecomment-7736214238) 和 [映射复核 EMG-001](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/2#issuecomment-7736211235) 均通过限定范围的 Codex 审查，保留负责人核验。EMG-002 需排除非有限值进入静息判定，明确正常边沿流与故障注入流。尚不能据此宣告 AAC-004 完成。
