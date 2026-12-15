# 12 · 交给 Antigravity 的搭建任务（EMG-003、AAC-005）

[三方计划](10-three-agent-plan.md) · [合同 v0.3](11-contract-v0.3.md) · [协作规则](../../.handoff/OPERATIONS.md)

2026-12-15 · 起草：Claude · 负责人要求“给 Antigravity 也交接一些搭建工作”。本文把计划中原本只有核对与录制的 Antigravity 部分，扩展为两项**搭建**任务。两项都放在它最有优势的位置：负责人的 Windows 电脑、USB 上的 CoreS3、本机浏览器与截图。

两项任务都不新增 AAC 功能，也不改界面设计。它们只做一件事：让同一条事件链在真机上**跑得起来、看得见、留得下证据**。

## 0. 先决条件与排队（一仓一项）

|任务|仓库|何时可认领|谁复核|
|---|---|---|---|
|EMG-003 PC → CoreS3 串口桥（V2 路径）|MuscleTalk-EMG|EMG-002（[EMG PR 5](https://github.com/TZ-StreamPower/MuscleTalk-EMG/pull/5)）经 Codex 复核为 done 后|Codex|
|AAC-005 CoreS3 结构化事件日志 + 台架验收|MuscleTalk-AAC|AAC-003（Codex）done、AAC-004（Claude 回放）done 后|Codex|

两项可以跨仓并行。在认领之前，Antigravity 可以先做 AG-0 / AG-1（只读，见计划 5.1），也可以在本机读代码、搭好环境，但**不提交、不开 PR**。

需要负责人**事先**明确的授权（贴启动指令时一并说明即可）：

1. EMG-003 需要新增依赖 `pyserial`（EMG AGENTS 第 6 条要求先问）。
2. AAC-005 需要改 CoreS3 固件的串口日志，并把固件**刷到负责人指定的那台设备**。刷写前要记录当前固件版本，只刷 Codex 复核通过的 SHA。

## 1. EMG-003 · PC → CoreS3 串口桥（V2 路径）

**为什么交给 Antigravity**：只有它能在负责人电脑上接 USB 设备，实际跑通串口和计时，并当场截图核对。

**做什么**（`software/aac_bridge/`，目前只有 `.gitkeep`）：

|模块|要求|
|---|---|
|`serial_bridge.py`|读取 EMG-002 生成的事件文件（`tests/fixtures/SYNTHETIC-MT-v0.3-emg-events.json`），按其中的 `t` 依次把 `SEQ,SIGNAL,CONFIDENCE\n` 写入 CoreS3 串口（115200）。含 `raw` 的注入包原样发送。链路标记 `LINK_DOWN` / `LINK_UP` 在串口路径上**不发送**，只记录为跳过（合同第 6 节：串口不注入断连）|
|日志采集|同时读取 CoreS3 串口输出，每一行加上主机单调时钟时间戳；发出的行同样记录。写入 git 忽略的 `data/raw/bridge/`，文件名带 `SYNTHETIC`|
|`--dry-run`|不连设备，用内存回环代替串口，供 CI 和云端测试使用|
|延迟表|从日志中配对“发出的 seq”和设备回显（依赖 AAC-005 的 `[EVT]` 行），输出 CSV：seq、发出时间、设备判定时间、`[SPEAK]` 时间、`[PLAY]` 开始时间|
|测试|`tests/test_emg003_bridge.py`：只用 `--dry-run` 和合成数据；检查行格式、发送顺序、链路标记被跳过、时间戳单调|

**验收**：

- `pytest` 全部通过，且不需要设备。
- 在负责人电脑上，至少用 MT-001 跑一次真机回放，附上脱敏的日志摘要：行数、各类拒绝原因的计数、`[SPEAK]` 次数。日志里不能有设备地址。
- 日志里写明 Windows 串口号（只写 `COMx`）、Python 版本、`pyserial` 版本。

**不做**：读取 `E:\PhysioKit` 或任何真实记录；实现识别算法；做 BLE（那是 V3，看 12-17 的门控 G2）。

**可直接写入 EMG `.handoff/task.json`（认领时）**：

```json
{
  "repo": "MuscleTalk-EMG",
  "baseline": "b4f4a1ec7a4ac2e8cc14adb6917498d5b5504990",
  "id": "EMG-003",
  "owner": "Antigravity / review by Codex",
  "status": "active",
  "blocker": "none",
  "scope": "software/aac_bridge 串口桥：回放 SYNTHETIC 事件到 CoreS3 并采集带主机时间戳的串口日志；新增 pyserial（负责人已批准）；不读真实记录、不实现识别算法、不做 BLE",
  "next": "实现 serial_bridge.py 与 --dry-run 测试；AAC-005 的 [EVT]/[PLAY] 日志就绪后，在负责人电脑上跑一次 MT-001 真机回放",
  "accept": "pytest 全部通过且无需设备；一次 MT-001 真机回放的脱敏日志摘要（行数、拒绝原因计数、SPEAK 次数），注明 COM 口、Python 与 pyserial 版本",
  "evidence": "TBD",
  "branch": "antigravity/emg-003-serial-bridge"
}
```

## 2. AAC-005 · CoreS3 结构化事件日志 + 台架验收

**为什么交给 Antigravity**：v0.1–v0.5.4 的固件和界面都是它写的；它能在本机编译、在负责人在场时刷写，并当场拍屏核对。

**搭建部分**（固件，改动尽量小）：

|项|要求|
|---|---|
|`[EVT]` 行|每个到达仲裁器的包输出一行：`[EVT] t=<ms> src=<SERIAL|BLE|TOUCH> seq=<n|-> sig=<名> c=<0.00|-> dec=<ACCEPT|REJECT> reason=<名|-> focus=<id> pending=<0|1> speech=<n>`。拒绝原因用**名字**，不用数字（现在 `[ARBITER] REJECTED reason=%u` 只有数字）|
|`[PLAY]` 行|离线音频真正开始和结束播放时各输出一行：`[PLAY] start id=<id> t=<ms>`、`[PLAY] end id=<id> t=<ms> ok=<0|1>`。用来把“请求发声”（`[SPEAK]`）和“扬声器实际播放”分开（AAC-001 的未实测项）|
|兼容|保留现有 `[SPEAK]` 行，格式不变；新增行不影响 BLE 和触摸路径|
|测试|C++ 主机测试覆盖原因名映射；Web 不改|

**台架部分**（负责人在场，按 [04 的 CoreS3 验收表](04-product.md) 逐行填实测）：

1. 记录设备当前固件，刷写 Codex 复核通过的 SHA。
2. 用 EMG-003 的串口桥回放 MT-001、MT-003、MT-004（MT-002 需要断连，只在 Web 回放里做）。保存日志，并截取 `[EVT]` / `[SPEAK]` / `[PLAY]` 摘要。
3. 冷启动、确认弹窗默认焦点为「取消」、取消路径、确认后只发声一次，每一项拍照或录屏。
4. 离线声音：静音、缺卡、缺文件三种情况各看一次反馈。每个声线抽查短句、长句、修复句各一条。
5. 所有照片和视频都标明固件 SHA、输入来源（SIM / SERIAL）和日期。素材放在本机，不进 Git。

**验收**：Actions 全绿，包括 C++ 主机测试和 PlatformIO 编译。日志 `docs/rmms/log/AAC-005-<日期>.md` 要写出 04 验收表的逐行实测结果、回放摘要、哪些没测成及原因。照片和视频清单只写文件名和用途。

**停止条件**：12-18 18:00 前没有跑通，就停止实机工作，按计划第 4 节回退，视频只用 SIM 路径。

**可直接写入 AAC `.handoff/task.json`（认领时）**：

```json
{
  "repo": "MuscleTalk-AAC",
  "baseline": "<AAC-003 合并后的 SHA>",
  "id": "AAC-005",
  "owner": "Antigravity / review by Codex",
  "status": "active",
  "blocker": "none",
  "scope": "CoreS3 串口结构化日志（[EVT]/[PLAY]）与台架验收；刷写仅限负责人批准的 SHA；不加功能、不改界面设计、不启用 L4",
  "next": "实现 [EVT]/[PLAY] 与 C++ 测试，取得 Actions 绿灯后由 Codex 复核；负责人批准 SHA 后刷写，用 EMG-003 串口桥回放 MT-001/003/004 并填写 04 验收表",
  "accept": "Actions 全绿；04 验收表逐行实测；MT-001/003/004 的真机回放摘要；照片和视频清单注明 SHA、来源、日期",
  "evidence": "TBD",
  "branch": "feature/v0.5.6-aac-005-bench"
}
```

分支名以 `feature/` 开头，是为了让现有 CI 在 push 时自动运行。`codex/…`、`claude/…` 开头的分支不会触发 CI，见 AAC-003 的复核记录。

## 3. 给 Antigravity 的启动指令（负责人复制粘贴）

> 你之前在本机开发了 MuscleTalk-AAC v0.1.0 到 v0.5.4。项目已经进入 RMMS 论文收尾，截止时间是 12-21。现在交给你两项搭建任务。
>
> 先读 AAC 仓 `claude/three-agent-handoff-plan` 分支上的 `AGENTS.md`、`.handoff/OPERATIONS.md`、`docs/rmms/10-three-agent-plan.md`、`docs/rmms/11-contract-v0.3.md` 和 `docs/rmms/12-antigravity-build-handoff.md`，再读 EMG 仓的 `AGENTS.md`、`RESEARCH_SCOPE.md` 和 `docs/DATA_GOVERNANCE.md`。
>
> 1. 先做 AG-0：在你的 scratch 工作区只读对账，列出未推送的修改，不提交、不删除。
> 2. 认领 EMG-003 之前，先确认 EMG 仓 `.handoff/task.json` 里 EMG-002 已经是 done。按 12 号文档第 1 节实现串口桥，负责人已批准新增 `pyserial`。
> 3. 认领 AAC-005 之前，先确认 AAC 仓 `.handoff/task.json` 里 AAC-004 已经是 done。按 12 号文档第 2 节实现 `[EVT]` / `[PLAY]` 日志，分支用 `feature/v0.5.6-aac-005-bench`，拿到 Actions 绿灯后交 Codex 复核。负责人批准具体 SHA 后才能刷写。
>
> 每个任务都要更新 task.json，并在 `docs/rmms/log/` 下写日志。提交正文末尾加 `Agent: Antigravity (<模型名>)`。
>
> 不要加功能，不要改界面设计，不要启用 L4，不要调用在线 LLM，不要读 `E:\PhysioKit` 或任何真实记录。不要把编译通过写成实机成功。用中文汇报。
