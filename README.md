# 黑塔Blacktower · 仓库分区

黑塔仓库的物品分类分区方案：8 区冷热布局（624 存储单元 / 1823 条规则），由 `tools/build.js` 从规则定义生成点位 JSON 与审计 CSV，并附带 2D 平面图查看器。

导航页分两章：**01 仓库分区**（库区图、别名、指令、报告）与 **02 腾讯文档**（[黑塔旗下领地](https://docs.qq.com/smartsheet/DQ0d1VkdHcWdvakhK)，需要授权）。

## 目录结构

```
warehouse-partition/
├── viewer/                    # 交付物：浏览器打开
│   ├── index.html             # 导航页：01 仓库分区（各页面入口）、02 腾讯文档（黑塔旗下领地，需要授权）
│   ├── partition-2d.html      # 库区图：2D 平面图（v3 + 导入视图、搜索、名称/别名就地编辑、导入导出、黑名单）
│   ├── aliases.html           # 物品名/别名配置编辑器（生成 warehouse-items.json，与地图页同步）
│   ├── commands.html          # Bot 指令速查（/wh、/isort、/dump 等，点击复制）
│   ├── unmapped.html          # 未收录物品报告
│   ├── opened-containers-report.html  # 开箱容器统计报告
│   └── assets/                # 查看器静态资源（贴图 tex/、points-io.js、warehouse-store.js、clipboard.js、xlsx）
├── data/
│   ├── items.json             # 输入：游戏物品注册表
│   ├── enchantments.json      # 输入：附魔列表
│   ├── effects.json           # 输入：药水效果
│   ├── partition.csv          # 输入：旧版布局基准
│   ├── partition_new.csv      # 输出：880 行全量布局
│   ├── storage_units.csv      # 输出：624 个存储单元
│   ├── storage_units-v2.csv   # v2 冻结基准（报告对比用）
│   ├── item_map.csv           # 输出：1823 行逐物品映射
│   ├── item_map-v2.csv        # v2 冻结基准（报告对比用）
│   └── points/
│       ├── itemsorter-points-v1.json    # 冻结基准（只读；已不在地图页加载）
│       ├── itemsorter-points-v2.json    # 上一轮快照（冻结；已不在地图页加载）
│       ├── itemsorter-points-v3.json    # 工作版本（主交付物，地图页默认视图）
│       └── itemsorter-points.json       # bot 兼容副本，与 v3 同步
├── docs/
│   ├── 分区方案.md             # 主方案：分区表、归位规则、验证
│   ├── itemsorter-points-spec.md        # 点位 JSON 格式规范
│   ├── 本次改进.md             # 本轮重排说明
│   ├── 合并编组报告.md / .csv  # 生成：合并编组单元
│   └── 改进物品清单.md / .csv  # 生成：逐物品变化
└── tools/
    ├── build.js               # 主构建：生成点位 JSON 与审计 CSV
    ├── build-html.js          # 用模板生成 viewer/partition-2d.html
    ├── families.js            # 族定义（含跨材质变体单元）
    ├── attributes.js          # 附魔等级、药水效果 ID 与中文名
    ├── report-merged.js       # 生成合并编组报告
    ├── report-unmapped.js     # 生成未收录物品 HTML
    ├── diff-items.js          # 生成改进物品清单
    ├── validate.js            # 覆盖率、点位、每侧单元数校验
    ├── validate-coldhot.js    # 冷热归属、重组、顺序校验
    ├── validate-load.ts       # 用 bot loader 实际加载
    ├── validate-match.ts      # 物品匹配冒烟测试
    ├── test-points-io.js      # points-io 回导测试
    ├── test-warehouse-store.js # 名称/别名共享存储与合并测试
    └── template/              # HTML 模板与注入数据（build 中间产物）
```

## 查看平面图

需本地 HTTP（fetch 点位 JSON）。在项目根目录：

```bash
python -m http.server 8000
```

打开 `http://localhost:8000/viewer/`（导航页），库区图为 `http://localhost:8000/viewer/partition-2d.html`。

地图页默认只有 `v3` 工作视图；通过「数据 → 导入 Excel / JSON」生成导入视图后，顶部才出现 `v3 / 导入` 切换，删除导入视图后切换栏隐藏。v1/v2 冻结 JSON 仍保留在仓库供报告与校验脚本使用，页面不再加载，也不再显示版本差异。

点击任意货位，可在右侧栏「名称 / 别名」区查看该格物品（含附魔/药水变体），就地编辑中文名、别名与变体条目，或跳到别名页维护更细的匹配规则。修改写入浏览器共享存储（`warehouse-bot.warehouse-items.v1`），与别名页及其它标签页实时同步。货位详情带「复制点位信息」（货位、坐标，合并单元附物品清单，方便发给其他人定位），搜索结果带「复制 /wh find」；复制优先走 Clipboard API（HTTPS），HTTP/局域网自动回退。

「数据」弹窗可导出/导入 Excel/JSON、编辑当前视图的黑名单、导出 `warehouse-items.json`；未提供 blacklist 时默认仅木锄。

点位文件使用 bot 新版格式（见 `docs/itemsorter-points-spec.md`）：`base` 为必填站位点，`trash` / `minecart` 只含 `yaw` / `pitch` 投掷方向。导入 v1/v2 等旧 `collector` 格式时会自动迁移为 `base`；导出始终输出新格式。Excel「汇总」sheet 中 `trash` / `minecart` 行只填 yaw/pitch，x/y/z 留空。

## 配置物品名/别名

`viewer/aliases.html` 给 warehouse-bot 的 `/wh find <关键词>` 生成 `warehouse-items.json`：玩家不用记物品全名，输入中文名、ID、俚语或口头禅即可定位仓库槽位。

1. 在项目根目录启动本地 HTTP 服务（`python -m http.server 8000`），打开 `http://localhost:8000/viewer/aliases.html`。
2. 页面自动读取 `data/item_map.csv`，按唯一物品 ID 生成基础条目（中文名来自 `name_cn`）。
3. 搜索物品，补充别名；附魔书/药水可点“添加变体条目”生成带 `variant` 的条目（如“经验修补”“瞬间治疗”）。
4. 点“导出 warehouse-items.json”，把文件放到 bot 的 `config/warehouse-items.json`（或 `plugins.warehouse.itemNamesFile` 指向的路径）。
5. bot 按文件 mtime 热加载，下一条 `/wh find` 自动生效，无需重启。

页面支持深链与联动：地图侧栏的「在别名页打开」带 `?key=<条目>` 定位精确条目；别名页「在地图中查看」跳回 `partition-2d.html?unit=A-L1`（无位置时用 `?item=<id>`）。两页共用 `viewer/assets/warehouse-store.js`，同一浏览器内任一标签页的修改都会通过 localStorage + BroadcastChannel/storage 事件同步到其它标签页。

同步范围：名称/别名配置、黑名单覆盖、导入的点位视图。已知限制：同一条目（`id::variant`）在两标签页同时编辑时后写胜出，不同条目按 dirtyKeys 合并；跨标签同步依赖同源 localStorage，`file://` 下不保证，建议用本地 HTTP；导入视图整包存 localStorage（上限 2.4MB）。

配置结构（`items` / `id` / `name` / `aliases` / `variant`）见 warehouse-bot 的 [docs/warehouse-items.md](../warehouse-bot/docs/warehouse-items.md)。直接双击 HTML 时浏览器禁止 fetch 本地 CSV，页面会提示手动选择 `data/item_map.csv`，其余功能相同（跨页同步不可靠）。

## Bot 指令速查

`viewer/commands.html` 汇总 warehouse-bot 的操作员指令（`/wh find`、`/wh locate`、`/isort …`、`/dump inventory`、`/say`、`/execute`），按分组展示并附示例，点击「复制」即可得到可粘贴指令；顶部可搜索过滤。页面只说明“仅操作员可用”，不列出操作员名单。默认带私信前缀，展示/复制 `/tell <bot账号> <指令>`（账号默认 `unequaled7149`，可在页面修改）；取消勾选「带私信前缀」则只保留指令本身。`reload` 类与 `/dump` 指令标注「慎重执行」警示，提示会中断当前任务或写入文件。

复制优先使用 `navigator.clipboard`（HTTPS / localhost 安全上下文），不可用时自动回退到隐藏 textarea + `execCommand`，因此 HTTP 局域网访问也能用。地图页与别名页的「复制 /wh find」共用同一个 `viewer/assets/clipboard.js`。

## 常用命令

均在项目根目录执行：

| 命令 | 作用 |
|---|---|
| `node tools/build.js` | 生成点位 JSON（v3 + bot 副本）与三个审计 CSV |
| `node tools/build-html.js` | 重新生成 `viewer/partition-2d.html` |
| `node tools/validate.js` | 覆盖率、点位、每侧单元数、黑名单校验 |
| `node tools/validate-coldhot.js` | 冷热归属、重组、顺序校验 |
| `node tools/report-merged.js` | 生成 `docs/合并编组报告` |
| `node tools/report-unmapped.js` | 生成 `viewer/unmapped.html` |
| `node tools/diff-items.js` | 生成 `docs/改进物品清单` |
| `node tools/test-points-io.js` | points-io 81 项回导/黑名单测试 |
| `node tools/test-warehouse-store.js` | 名称/别名存储：键生成、条目校验、rev 合并、跨标签订阅 |

`validate-load.ts` / `validate-match.ts` 依赖 warehouse-bot 源码，在 bot 目录下运行：
`npx tsx ../warehouse-partition/tools/validate-load.ts`。

## 重新布局流程

改 `tools/families.js` / `tools/build.js` → `build.js` → `validate.js` → `validate-coldhot.js` → `build-html.js` → 三个报告脚本。

## 发布

`.github/workflows/deploy-viewer.yml`：push 到 main/master（或手动触发）时，先跑校验与测试脚本，通过后把 `viewer/` 的内容**直接发布到站点根目录**（不再保留 `/viewer/` 前缀），并把 `data/points/` 与 `data/item_map.csv` 放到站点 `data/` 下；组装时会把页面里的 `../data/` 引用改写为 `data/`。首次使用需在仓库 Settings → Pages 将 Source 设为 **GitHub Actions**。发布后访问 `https://<user>.github.io/<repo>/`；本地开发仍按 `viewer/` 目录访问。

点位版本（地图页只加载 v3 与浏览器内的导入视图；v1/v2 仅供报告与校验脚本读取）：

- `data/points/itemsorter-points-v1.json`：冻结基准，build 不覆盖。
- `data/points/itemsorter-points-v2.json`：上一轮快照（冻结）。
- `data/points/itemsorter-points-v3.json`：工作版本，重新布局的唯一目标。
- `data/points/itemsorter-points.json`：每次 build 与 v3 同步的 bot 兼容副本。

启用到 bot：复制 `data/points/itemsorter-points.json` 到 `../warehouse-bot/config/` 并重启 bot。
