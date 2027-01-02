# 墨阅同机复测与离线试读

使用测试账户，先完整解压。应用与 Quick Look 另用同批次的安装包。请核对安装包架构、版本及应用内 `app.asar` 的摘要，保留两份构建的来源和 ZIP 校验值。试读样稿与测试目录均使用新的副本。

## 在 Mac 上测量

在解压出的 `Moyue-R02-V03` 目录打开终端。需要 Node.js 22.12 或更新版本。首次安装 Electron 和 Playwright 测试依赖需要联网。校验失败时先核对文件来源。测量前关闭高负载任务，计时过程中请勿操作测试窗口。

```sh
shasum -a 256 -c SHA256SUMS
cd mac-comparison
npm ci
npm test
```

脚本用独立配置打开虚构文档。两轮顺序为「基线、候选」和「候选、基线」，每次运行每种大小预热 3 次、热打开 30 次。终端会打印结果目录。请保留整个 `test-results/reading-*` 目录，含四份原始 JSON、`summary.json` 和 `report.md`。中断后重新运行会新建目录，各批记录分别保留。

## 复核结果

双击「离线试读 / index.html」，在「性能复核」选择同一批的四份原始 JSON，或一次选中全部六份文件。页面核对两份资源摘要，从原始值重算两轮中位数与 P95。确认使用 `7938214` 的基线，并手动记录真实机型和系统构建号。运行架构为 x64 时请另确认是 Intel 设备。

各轮分别要求 50 KiB 打开 P95 ≤ 400 毫秒，保存到可用更新提示 P95 ≤ 2,000 毫秒，1 MiB 中位数、P95 相比同轮基线各自退步 ≤ 10%。Linux 上的时间只作排查。Finder 冷热打开、真实输入法、选区保护和原处续读另在「设备验收」记录。复核页可与对应架构的设备资料比对。关闭页面后需重新选择原始文件。

## 设备验收与试读

在「离线试读」中先读「先读我.md」。使用独立账户和虚构样稿。分别实测 V01、R13 和 V04。临时签名包不能确认正式签名和公证。记录只在内存中，关闭前请导出 JSON。可以按架构单独导出设备记录再合并。阅读备份和原始观察记录留在本机，勿放入复测结果目录。

「总览」可以返回试读、版心或设备的缺项。「试读汇总」只统计读者任务和版心数据，不含设备资料、性能记录或逐条回答。

## 超标后的单独排查

完成同机测量后，在 `mac-comparison` 目录按需运行。以下诊断数据均与两轮验收分开。空操作的时间不可从打开结果中扣除。

```sh
# 轮换三条路径，交替测量打开和空操作
node scripts/reading-latency.mjs candidate.asar

# 重复打开当前文档，再分段测量 50 KiB 保存
node scripts/reading-active.mjs candidate.asar

# 重复打开当前 1 MiB 图文，等到本地图片重新解码
node scripts/reading-active.mjs candidate.asar --images

# 交替切换两篇和三篇 50 KiB 纯文字文档，检查正文节点复用
node scripts/reading-tabs.mjs candidate.asar

# 轮换不同的长文，记录首读、切回和连续滚动
TEST_ASAR="$PWD/candidate.asar" METRICS="cycle-$(date +%Y%m%d-%H%M%S).json" node scripts/reading-cycle.mjs

# 1 MiB 图文中段续读，前后同时换稿
node scripts/reading-revisions.mjs candidate.asar

# 连续换稿后单独检查正文监听器和二级标题
node scripts/reading-revisions.mjs candidate.asar --observe
```

两种同页测量分别生成新的 `active.json`。图文模式每次都核对本地图片地址已经更新，等图片解码完成后再等两帧，只记录打开耗时。命令输出的「复用当前正文」指原有正文节点仍在页面中。选区、章节折叠、同名换图和延迟返回另由下方的长文回归检查。

普通换稿计时保存在 `revisions.json`。加 `--observe` 后另存为 `observers.json`，检查首次打开、预热结束、每十次换稿和最后一次换稿。主动回收会影响耗时，性能比较请用普通模式。单独检查 `checks` 里的三项记录。

- `live` 是主动回收后仍存活的正文文本监听器数，应保持为 1。
- `original` 是仍沿用首次打开时节点的二级标题数，应等于 `headings`。本样稿只改一级标题和正文。
- `canvases` 是缩略图画布的累计替换次数。用最后一次减去首次打开的值，观察连续换稿是否有重复绘制。

## 可选桌面回归

自动化中的文件对话框使用预设返回值。需要复核时继续在 `mac-comparison` 目录运行。

```sh
export TEST_ASAR="$PWD/candidate.asar"
node tests/long-reading.mjs
node tests/continuity.mjs
node tests/note-opens.mjs
node tests/scale.mjs
node tests/reading-recovery.mjs
node tests/reference.mjs
node tests/backup.mjs
node tests/document-diff.mjs
node tests/accessibility.mjs
```
