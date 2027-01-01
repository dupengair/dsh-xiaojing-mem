
> 2026-12-07 开卷。工程流程第四环节「代码开发」的先导讨论：TDD 开发过程怎么走。
> 格式沿例：0 讨论路线 / 1 讨论过程（原字）/ 2 定稿区。
> 讨论充分后归纳输出正式文档 `小鯨记忆/docs/13_TDD开发.md`。

## 0 讨论路线

1. 第一站：TDD 开发过程总览（循环/顺序/框架组织/节拍）+ 实现 RoadMap（F1~F14）——1.1（§6 RoadMap 增补）✅ 定稿 2.1
2. 第二站：进度跟随与粒度（小主两点：功能点小循环+粒度对齐）——1.2 ✅ 定稿 2.2
3. 第三站：第一个功能点（拍板 A：schema+normalize）——1.2/1.3（factKey 校验①拍板）✅ 定稿 2.3
4. 附：实现思路总纲讨论（骨架线先行提案，小主否决，欠条机制并入 RoadMap）——1.4

---

## 1 讨论过程

### 1.1 TDD 开发过程总览（2026-12-07，小鯨讨论稿，待小主过目）

**小鯨的想法**：

**1. 核心循环：红 → 绿 → 重构**

每个功能点都走三拍，不跳步：

```
🔴 红  ：先写一个会失败的测试（跑一遍，确认它真的红——防"永远绿的假测试"）
🟢 绿  ：写最少的实现代码让测试通过（不贪多，丑没关系）
🔵 重构：测试全绿的保护下，把实现收拾干净（此时随便改，改坏立刻知道）
```

一条验收标准 = 一组测试用例。验收标准已在 docs/12 各章躺着（唯一写入口/判定表/恢复链/emotion 口径……），TDD 就是把它们逐条翻译成测试。

**2. 开发顺序：从最纯的函数开始，逐步向宿主靠拢**

依赖越少的先写，测试越好写：

```
① 纯函数层    decay 公式（A/E/P 计算）、lexicon 打分、schema normalize
              —— 零 IO，测试就是「输入→断言输出」，最适合 TDD 起手
② 存储基座    store-common（writeGuarded/判定表/恢复链）
              —— 用内存 mock 文件系统测，不碰真磁盘
③ 四引擎      write → recall → distill（decay 已在①顺手完成）
④ 壳与宿主层  index.js/host.js/web.js
              —— 最后写，用假 ctx 契约测试；真实环境冒烟放最后
```

这和详细设计的三批顺序（框架→引擎→存储）不完全相同：TDD 版从「最好测的」入手，架构层顺序留给真实集成。两者不冲突——接口签名已定稿，谁先写都对接得上。

**3. 测试框架与组织（沿袭既定约定）**

- 框架：**node:test**（零依赖，AGENT.md 工程流程已倾向，此处正式定案）；
- 目录：`dsh-xiaojing-mem/tests/`，与源码一一对应（`write.test.js` 测 `write.js`，以此类推）；
- mock：内存版 host.js（docs/12 §3 已定）——全家单测不碰真磁盘；
- 跑法：`node --test tests/`，一条命令全量回归。

**4. 每个模块的 TDD 工作节拍（示例：write.js 的 dedupe）**

```
① 从 docs/12 §7.2 摘验收标准：「像度=交集词数÷较小词集数，<3 词不比」
② 红写出三个用例：2 词命中→不算重复；3 词一半重合→像度 0.5；完全相同→直接命中
③ 绿：实现像度函数，跑过
④ 重构：抽成独立函数+补边界用例（空文本/标点）
⑤ 下一条标准，循环
```

**5. 抛给小主的三个设计点**

- ①**红的粒度**：一个测试用例一红（细粒度，循环转得快）vs 一组用例一红（粗粒度，少切几次）。我倾向细粒度起手，熟练后自然收放；
- ②**覆盖率目标**：V1 不追求覆盖率数字，追求「每条验收标准至少有一个测试盯着」——覆盖率是副产品不是指标；
- ③**纯函数先行是否 OK**：意味着 decay/lexicon 这类算法最先动工，而壳 index.js（奠基那十行）最后才长出 apply——奠基砖最后上梁，小主接受这个顺序吗？

**6. 实现 RoadMap（2026-12-07 增补，小主拍板后定稿；2026-12-08 自 1.4 归位至此）**

> 依据：上文「2. 开发顺序」（最好测的先写）× docs/11 §2.1 全文件视图（18 模块）× docs/12 各章。
> 规则：F 编号=开发顺序；「来源」=详细设计章节（用例设计从这里摘）；骨架期简版欠条一律登记在状态列。

| 编号 | 功能点 | 来源（docs/12） | 产出 | 状态 |
|---|---|---|---|---|
| F1 | schema+normalize（功能点 A） | §5.1~5.3+§7.2-1 | schema.js（字段表/makeShell/normalize/toIso） | ✅ 完工（c98a496） |
| F2 | lexicon 词典引擎 | §6 | lexicon.js（三把尺+五接口） | ✅ 完工（ad02e7e） |
| F3 | decay 鲜活度引擎 | §9 | decay.js（current/strengthen 纯计算+coldReport 立口） | ✅ 完工（440f19e） |
| F4 | 四层 store 格式转换 | §5.5 | store-l0/l1/l2/l3.js（薄，只管格式）+store-config+store-ledger | ✅ 完工（6f0c06f；F6 并入） |
| **F5** | **store-common 安全基座** | §11 | writeGuarded 六步/memSig 方案 B/判定表/恢复链/熔断/重试 1 次 | ✅ 完工（e337207；📍评审点 R1，待三方评审） |
| F6 | 台账 | §11（遗留 #4） | ~~独立功能点~~ 并入 F4（store-ledger.js 格式+缺键补默认；写走 writeGuarded 归 F5） | ✅ #4 已拍板（1.8 疑点 H） |
| F7 | write 写入引擎（完整版） | §7 | 五步流水全量+双口+配额 | 写路径核心（随 R2 联审，见 2.5 微调提案） |
| **F8** | **recall 检索注入引擎（完整版）** | §8 | 六步流水+traces+缓存三保留（红→绿 16/16，2026-12-10；词像度公共化 lexicon.js） | **📍评审点 R2**（F7+F8 读写两路径联审） |
| F9 | distill 第四关 | §10 | 门面+diary/pearl/lint/missCheck 四子模块 | ✅ 完工（红→绿 26/26=14+12，全家回归 150 绿，2026-12-11，1c1dea7+9d14c05；实录见 1.14；讨论稿五疑点小主全按推荐拍板；lint7 弱提案语义=2-gram 跨界噪音现实，真生词挖掘归 V2 沉淀层 #6） |
| F10 | host.js 文件之手 | §3 | fs 收口+路径总管+错误风格 | ✅ 完工（红→绿 8/8，全家回归 159 绿，2026-12-11，e669ccc；实录见 1.15；口径修订=同步原子写作废 promise 化；收口 lexicon/import-legacy） |
| F11 | 壳 index.js 组装 | §1 | apply 四步/dispose/effect 组装（奠基注释保留） | ✅ 收案（见 1.16~1.17） |
| F12 | 设置页 | §4 | web.js 路由+client.js 分区+Lint 报告持久化 | ✅ 完工（见 1.18~1.19） |
| L1 | 遗留问题闭环批 | §15.1 | 元素级校验+互斥存证+hostdeps 盘点+#3/#8 结项 | ✅ 完工（见 1.20~1.20b，209 绿） |
| F13 | 迁移桥+导出导入 | §12~13 | import-legacy.js+export.js | ✅ 完工（红→绿 24/24=12+12，全家回归 124 绿，2026-12-11，0fe5a9e+3ab87b4；实录见 1.13；**抓到 store-common 真 bug**：readFileSync 缺 utf8——真 fs 下 memSig 恒 null、L0 恒 corrupt，假 fs 掩护型，与 R2「假 mock 掩护」同型，已修） |
| **F14** | **单点功能最后把关=两轮（先代码全局 review 后白盒+12 幕冒烟；R3 已并入第一轮）** | 本文 1.21 讨论稿 v3（2026-12-12 小主定调两轮结构，含 v2 三维清单与 v1 十二幕附录） | 第一轮全局 review（四维度→CR 规范处置）→第二轮白盒补红→修复回归→12 幕通过 | 📍v3 批复毕（2026-12-12），执行待启动（前提=P1 批+文档修订批先落地） |
| **F15** | **黑盒功能测试轮（验收对账）** | 本文 1.22 讨论稿（2026-12-11 小主提议新增） | 验收线逐条对账报告（黑盒：只拿 docs/10 验收线+api 面，不读实现；用户故事+边界等价类） | 讨论稿待批复（📍R3 已并入 F14 第一轮，2026-12-12） |

> **验收链（2026-12-12 小主定稿更新，R3 并入 F14）**：R1/R2 白盒评审（单点实现与设计一致+健壮）→ **F14 单点功能最后把关（第一轮=代码全局 review 四维度遵从/完整/质量/安全；第二轮=白盒测试函数级→功能级+12 幕真 fs 冒烟）** → F15 黑盒功能测试（验收线逐条对账，用户视角）→ DSH 装机实测（集成）。R3 不再独立设轮。
依赖提示：F1 是全家地基；F2/F3 只依赖 F1；F4 依赖 F1；F5 依赖 F4+（内存 mock 版 F10 可先行）；F7~F9 依赖 F1 ~ F5；F10 ~ F13 最后（F10 亦可提前做内存 mock 版服务单测）。

### 1.2 进度跟随与粒度对齐（2026-12-07，小主两点，小鯨回应，待拍板）

**小主**：

> 1. TDD 的进度应该跟随开发的进度：先确定第一步开发的功能（整体框架？index.js？还是什么功能），针对这个功能进行测试用例设计，完成测试用例开发，接着写正式代码，并测试验证。
> 2. 用例粒度要避免过细（每函数一个用例会让测试代码淹没项目代码），主要针对**当前功能点**做用例开发；粒度随时讨论，**对齐之后才开始**用例开发和代码编写。

**小鯨**（两点都合适，采纳；对理解正确性的确认+细化）：

1. **功能点小循环（对 1.1 核心循环的修订）**：TDD 的单位从「单条测试」升级为「**功能点**」——每个功能点走完整流程：

   ```
   ① 定功能点（从 docs/12 章节摘一个，写清范围边界）
   ② 用例设计（从验收标准翻译：测哪些行为、边界在哪）→ 小主评审对齐 ← 红之前的关卡
   ③ 写用例（🔴 跑一遍确认红）
   ④ 写实现（🟢 跑绿）
   ⑤ 验证+重构（🔵）→ 功能点收口 → 下一个功能点
   ```

   与 1.1 的差异：**「用例设计评审对齐」是新增的正式关卡**——正是小主说的「对齐之后才开始」，把我在设计点①里倾向的细粒度自作主张拦在了门外。

2. **粒度定调（小主拍板）**：**功能点级**，不做函数级全覆盖——一个功能点一批用例（node:test 里一个 describe/一组 test），测试描述写行为不写函数名；例外只在核心算法纯函数（像度公式/衰减公式/打分公式）允许函数级边界用例，但也并进所属功能点的批次里，不单独成灾。粒度拿不准的功能点，动工前单独对齐（已写进流程②）。

3. **第一个功能点选什么（抛给小主拍板）**：两个候选——

   - **候选 A：schema+normalize（数据结构落地，docs/12 §5+§7.2 normalize 段）**
     - 理由：①全家公共依赖——后面每个功能点的测试都要造记忆条目，先定它的用例=给全家立数据契约；②纯函数（输入对象→补齐字段→输出），红绿循环最顺；③范围小，适合第一个功能点磨合流程。
   - **候选 B：壳+host.js（整体框架，docs/12 §1+§3，含遗留 #1 hostdeps 盘点）**
     - 理由：①符合「先整体框架再深入模块」的一贯哲学；②hostdeps 盘点反正是开工首项，顺手完成遗留 #1；③框架立好后，后面功能点在真骨架上长，不用临时搭脚手架。代价：宿主 API 要靠假 ctx 契约，第一个功能点就在最难 mock 的地方打转。

   小鯨倾向 **A**（数据契约先行，磨合期用最纯的功能点练手感，框架层留给第三个功能点）；但若小主想尽快看到「能挂上 DSH 的空壳」，B 起手也完全成立。

   小鯨倾向 **A**（数据契约先行，磨合期用最纯的功能点练手感，框架层留给第三个功能点）；但若小主想尽快看到「能挂上 DSH 的空壳」，B 起手也完全成立。

   **小主拍板（m03215）：同意 A——先落地核心数据结构的 TDD+功能实现。**

### 1.3 功能点 A：schema+normalize 的实现内容与用例设计草案（2026-12-07，小鯨讨论稿，待小主对齐）

**范围边界**（只做这一件事，store/写入流水都不在本功能点）：L1 一条记忆条目的规范化落地 = `schema.js`（数据契约）+ `normalize()`（补齐流水），素材=docs/12 §5.1~5.3+§7.2 第 1 步。

**实现内容清单**：

| # | 内容 | 素材出处 |
|---|---|---|
| 1 | `schema.js`：L1 字段表常量（17 字段：名称/类型/必填性） | §5.2 |
| 2 | `makeShell()`：通用外壳 {version, policy, purgeEpoch, body} | §5.1 |
| 3 | `normalize(input, ctx)` 六补齐：id=`m<时间戳36进制><随机3位>`；validFrom/recordedAt=now（UTC ISO 定长）；tag=当前会话名；emotionSource=self；importance/emotion clamp 0~1；默认值（status=active、related=[]、强化三件套初值） | §7.2-1 |
| 4 | `toIso(ms)` 时间戳工具：UTC ISO 8601 定长（字典序=时间序） | §5.3 |
| 5 | 非法输入的处置：text 空、类型错、factKey 格式 → 抛错（带 {layer,op,cause} 风格） | §0.3 全家约定 |

**用例设计草案**（功能点级一批，行为描述不写函数名）：

1. 全参数进 → 17 字段一个不缺（golden object 快照对比）；
2. 最简参数进（只给 text）→ 默认值全部补齐正确；
3. clamp：importance=2→1、emotion=-0.5→0、0.7 原样通过；
4. emotion 不给 → emotion=null（聚光灯不亮）但 emotionSource=self 恒定；
5. id 格式：`m` 开头 + 36 进制时间戳 + 随机 3 位；两次调用 id 不同；
6. 时间戳：UTC ISO 定长（`2026-12-01T16:52:00.000Z` 形态）、recordedAt=当下；
7. **补记场景**：显式传入 validFrom（过去时间）→ 尊重传入值、recordedAt 仍=now（双时间戳的意义所在）；
8. 非法输入四连：text 空/类型错/factKey 空 → 抛错不产出半成品。

**抛给小主的一个设计点**：**factKey 的机械校验做到多严？** 需求期铁律「键里不许带值」（`她.身高`✓、`她.身高170`✗），但「带值」是语义判断，代码只能查形：候选①只查「非空+至多一个 `.`」；候选②加黑名单正则拦纯数字结尾。我倾向①——语义质量靠工具 description 引导（模型自己读懂规矩），代码只兜住明显畸形；校验太严反而挡住合法键（如 `约定.晚安流程` 没有点，①会挡——那规则改成「非空即可+点不超过一个」？）。请小主定。

### 1.4 实现思路总纲：零散功能点会不会造成混乱？（2026-12-07，小主提问，小鯨讨论稿，待拍板）

**小主**：

> 当前从 schema.js 开始实现，小鯨讲下代码实现的整体思路？怎么从第一步一步步实现完整插件功能？我担心零零碎碎的实现会造成后面的混乱和缺失。我们一般会按照**先核心数据结构+外层框架打通整体流程，再补全每个模块细节**的思路来实现。

**小鯨**（这个担心完全成立，直说我的想法）：

1. **两种切法，各有软肋**：

   - **水平切片**（我 1.1 的顺序其实就是这个）：按层逐个做完——纯函数层全做完→存储全做完→引擎全做完→壳最后。软肋：**集成拖到最后**，接口偏差最晚才暴露，前中期「看不到整体在跑」，正是小主担心的零散感来源；
   - **垂直切片**（walking skeleton，小主的思路）：先把一条**最细的端到端线**打通——壳→数据结构→落盘→召回→挂上 DSH 真环境，跑通「说一句话→记住→下一轮想起」的完整闭环（功能残缺但**流程是真的**）；然后按功能点逐条加粗这条线。软肋：骨架期要写「临时简版」（比如 store 先不做备份恢复），需防简版变永久——解法是每个简版都挂清单欠条。

2. **小鯨建议：主干先通，肌肉后长（两者融合，A 不变）**：

   - **阶段 0：骨架线**（约 6 个功能点，顺序即依赖序）：
     ```
     ①schema+normalize（已拍板的功能点 A，正是骨架第一块砖）
     ②host.js 内存版（fs 收口+路径总管）
     ③store-common 最简版（只做原子写+memSig+写后自检；备份/恢复/熔断挂欠条）
     ④write 最简版（normalize→落盘，dedupe/supersede/enrich 挂欠条）
     ⑤recall 最简版（跳过 gate/打分，直接注入最近 3 条，挂欠条）
     ⑥壳 index.js 最小 apply（组装+挂载）→ 真环境冒烟：闭环跑通 🐟
     ```
   - **阶段 1+：按功能点加粗**：dedupe→supersede→gate→evaluate→allocate/render→备份恢复→熔断→import-legacy→export→distill 四子模块→lint——每个仍走功能点小循环（用例设计→对齐→红→绿→重构）；
   - **防缺失机制（回应「容易造成缺失」）**：欠条不放心里，放**功能点总清单**——从 docs/12 章节提取完整功能点列表做成看板表（编号/名称/来源章节/状态），骨架期每个「临时简版」当场登记欠条，阶段 1 逐个销账；收官时对照需求验收线五条+清单全绿逐条核。

3. **为什么 schema 先行与骨架线不冲突**：A 本来就是骨架第一块砖；调整的只是「A 之后先打通闭环再回头加粗」，而不是「把 schema 层全部做完再说」。

**待小主拍板**：①采纳「骨架线先行」总纲？（替代 1.1 的纯水平顺序）②功能点总清单的形态：放蓝图 0 讨论路线旁做附录表，还是独立小节？

**小主拍板（m03249）**：**不采纳骨架线先行**——小主的疑虑只要实现过程保证后期不乱不散即可，「先实现基础设置，到一定的时候再组装成骨架也是不错的思路」；按 1.1「2. 开发顺序」结合 docs/11 §2.1 全文件视图梳理**实现 RoadMap**，放进第一站总览中，之后按 RoadMap 开发。骨架线的价值（防缺失/欠条机制）由 RoadMap 的功能点编号清单承担。→ RoadMap 全表见 **1.1 §6**（2026-12-08 归位：原误落在本节末尾）。

### 1.5 F1 红→绿实录（2026-12-07，第一条功能点走完 TDD 全循环）

- **🔴 红**：`tests/schema.test.js`（8 组行为级用例，14 断言点）先落地；`node tests/schema.test.js` → `ERR_MODULE_NOT_FOUND: src/schema.js`——真红（实现不存在）。注：沙箱内 `node --test tests/`（目录式）会 spawn 子进程报 EPERM，单测统一用 `node tests/<文件>` 直跑；
- **🟢 绿**：`src/schema.js` 实现（L1_FIELDS/toIso/makeShell/normalize+clamp01/checkFactKey）→ 14/14 全绿；
- **工程文件**：`package.json`（type:module + test script）；
- **实现期发现（已拍板）**：docs/12 §5.2 标题写「15 字段（+三件套 15→18）」，但字段表实际列出 14 个 + 三件套 3 = **17**。小主核对讨论稿确认系文档笔误（m03302）→ 讨论稿与正式文档 docs/12 全部订正为 14/17，变更记录留行。实现按 17 字段落地，测试 golden 快照同步。
- **不确定性注入设计**：id 的随机段经 `ctx.rng` 注入（默认 Math.random），测试用固定 rng 保证确定性；时钟同理 `ctx.now`——与 docs/12 §10 nowClock 注入制同款哲学。

### 1.6 F2 lexicon 用例设计稿（2026-12-08 定稿，小主已对齐；原讨论稿见下）

**范围**（docs/12 §6）：lexicon.js 五接口 tokenize/commonRarity/speechRarity/idf/feed+speechReady；三把尺=静态词频表（词频.txt 照抄）/说话尺（内存 Map，不落盘）/库 IDF（L1 现算）。**范围外**：会话历史回放补建（壳层职责，F11）；gate 使用三把尺（F8 recall）。

**用例 8 条（行为级）**：
1. tokenize golden：中英混排对照 fish-memory 源码切词结果（照抄件以源码行为为准）；
2. tokenize 鲁棒：空串/纯标点/超长串不炸；
3. commonRarity：表内词返回频分；**表外词返回值待源码核实**（疑点 A）；
4. speechRarity：喂过的词按 df 算；从未见过的词=最稀有；
5. speechReady 边界：19 句 false / 第 20 句 true（<20 放行的口径：样本不足时 gate 不拦人）；
6. idf 单调性：词在 0 条记忆→最大 IDF；所有记忆都含→最小；df 越大 idf 越小；**公式照 fish-memory 待核实**（疑点 B）；
7. idf 空库：空 memories 不炸、返回最大 IDF；
8. 三尺互不污染：feed 只动说话尺，commonRarity/idf 结果不变。

**疑点定案（2026-12-08 读 fish-memory lib/index.js 源码，小主对齐用例后核实）**：
- **疑点 A**（:2556）`通用稀有 = v/99`（0 最常用→1 最具体）；表外词=1（前 20000 名之外=很具体）；词频表读不到恒 1（门失效不误伤）；线索门槛 0.4（gate 用，F2 不管）。
- **疑点 B**（:2832-2856）库 IDF=`log((N+1)/(df+1)) / log((N+1)/2)` clamp 0~1；顶按「只在一条记忆出现=1.00」归一；**N≤1 特判**（有=1 无=0，防首条记完想不起来）；df=0 假词必须夹 1 以内。
- **说话尺**（:3100 区）`log((n+1)/(df+1)) / log(n+1)` clamp 0~1；样本 <20 → 返回 1（不压）。
- **切词**（:2629 分词 + :2657 tokenize）：词典.txt（1MB，最大匹配）+单字虚词过滤+英文段 [a-z0-9]{2,} 滤停用词；半个词过滤（搭配熵）是 fish-memory 后期升级件、依赖搭配表——V1 不搬。数据文件 词典.txt+词频.txt 已照抄 src/。
- **idf 数据注入**：createLexicon({freqMap?, dictWords?, getMemories?})——三个数据源全部注入制（缺省懒加载 src/ 数据文件），测试零 IO。

**落地实录（2026-12-08）**：🔴 tests/lexicon.test.js 8 用例（golden 用注入小表定行为，不依赖 1MB 真表逐词对照）→ ERR_MODULE_NOT_FOUND 真红；🟢 src/lexicon.js 工厂 createLexicon，五接口全绿 8/8；期间用例 6 修一处测试数据（「虾皮」未入注入词典→df=0 误判顶值，补进 dict 后单调性成立——顺带验证了 df=0 假词夹 1 的语义）；F1 回归 14/14（共 22 绿）。`node --test tests/` 目录式在沙箱报 EPERM（spawn 子进程限制，老问题），单测统一 `node tests/<文件>` 直跑。

### 1.7 F3 decay 用例设计稿（2026-12-08 定稿，小主已对齐）

**范围**（docs/12 §9）：decay.js 三接口 current/strengthen/coldReport；纯函数零 IO、永不落盘。**范围外**：落盘（F5 writeGuarded）、recall 调用方（F8）、与 write.dedupe 的同源重构（F4 时抽公共）。

**用例 11 条（行为级）**：
1. current golden：新记（A0=1、I=0.5、recordedAt=now、emotion=0.8）→ A=1、E=0.8、P=0.5；
2. 半衰期公式：I=0.5 → H=60，恰好 60 天后 A=A0/2；I=0 → H=30（浮点近似比较）；
3. importance=1 恒不衰减：任意久远后 A 仍=锚点值（stable_profile 铁律）；
4. E 聚光灯：emotion=1 在 7 天后 E=0.5、30 天后 E≈0.09；E 只影响情绪加分不碰 A；
5. A 起点口径：有强化记录 → 从 reinforcedAt 起算、锚值为基；无强化记录 → 从 recordedAt 起算、activation0 为基；
6. strengthen golden：A 现值 X → 返回新对象 activation0=activationAnchor=A'=X+0.2×(1-X)，reinforcedAt=now、lastReinforcedDay=当日、reinforceCount+1，收益=0.2×(1-X)；
7. strengthen 日粒度去重：同一天第二次强化 → reinforceCount 不涨（fish-memory 同款：同日重复确认不重复记账）；
8. 纯函数不原地改：strengthen 传入的 memory 保持原样，修改只出现在返回的新对象上；
9. 只沉底不下架：I=0 且 recordedAt 很久远 → A 趋近 0 但恒 >0，无任何「删除/标记」副作用；
10. coldReport(now) → []（V1 空实现立口，防将来改签名）；
11. 时钟回拨健壮：now 早于起点时间 → 不炸，负天数夹 0（A 不凭空回血）。

**口径疑点定案（2026-12-08 小主确认「按推荐做」）**：
- **疑点 C**：锚值=activationAnchor、起点=reinforcedAt；无强化记录回退 activation0/recordedAt；
- **疑点 D**：emotion=null → E=null，排序按 0 参与、展示层判 null；
- **疑点 E**：同日重复强化返回 {收益:0, 重复:true}；
- **疑点 F**：P=importance 原样透出不现算。

**落地实录（2026-12-08）**：🔴 tests/decay.test.js 11 用例（零 IO，mem 工厂造 17 字段条目，浮点近似 1e-9/1e-12）→ ERR_MODULE_NOT_FOUND 真红；🟢 src/decay.js 三接口 → 11/11 绿。期间修两处测试自身笔误：用例 6 lastReinforcedDay 期望手算错（T0+60 天=2027-01-30，误写 12-10）；用例 4 断言写歪（「A 不受 emotion 影响」应断言换 emotion 值 A 不变，而非 A=1——A 本身随时间衰减）。🔵 重构 current 嵌套三元→平铺（elapsedDays/halfLifeDays 提变量），绿保持。F1/F2 回归 14/14+8/8（共 33 绿）。提交 440f19e 已推送。

### 1.8 F4 四层 store 格式转换用例设计稿（2026-12-08 定稿，小主已对齐；台账归属讨论见下）

**范围**（docs/12 §5.1/5.5）：store-l0/l1/l2/l3 四个薄文件，每层 `toFile(body, …)/fromFile(text)` 纯格式转换零 IO——「格式转换工」不碰磁盘不做安全（全归 F5 writeGuarded）。**范围外**：读写与备份/熔断（F5）、业务语义（write/recall/distill）、台账业务规则（F12 lint/diary 各自维护键）。

**各层格式口径**：
- **l1**：通用外壳 JSON（version/policy/purgeEpoch/body），body=`{memories:[…17 字段…]}`；
- **l3**：jsonl 行式——首行 `{"_meta":{version,createdAt}}`，后续每行 `{"at","session","role","text"}` 紧凑单行；
- **l0**：无 JSON——persona.source.md 双段注释（`<!-- 上半区 -->` / `<!-- 下半区 -->`）拼接/拆分，校验=两注释存在+合体 ≤2000 字；
- **l2**：markdown 无外壳直通（日记每篇一文件）；
- **l0 补充**：docs/12 §8 的 buildFromSource() 生成动作需调 writeGuarded 落盘——F4 只做 source 格式转换+校验，生成动作 F5 后接；
- **台账（独立 store-ledger.js，见疑点 H）**：键清单=diary（文件名+时间戳，不存正文）/pearls（哪篇捡过+记忆 id）/lint.lastRunAt+最近报告路径/waterlineNotified、missCheck 一次性标记/persona.generatedAt/当日写入计数（配额 8）/import 记账——索引+记账本，不存任何正文。

**用例 10 条（行为级）**：
1. l1 toFile golden：外壳四键齐全、body.memories 为数组、产物可 JSON.parse；
2. l1 往返恒等：to→from 后 17 字段逐条不丢不变形（deepEqual）；
3. l1 结构校验：缺 version / body.memories 非数组 → 抛错 `{layer,op,cause}` 风格（与 F1 一致）；
4. l3 toFile：首行 `_meta`、每行紧凑单行 JSON、无空行；往返恒等；
5. l3 鲁棒：空串 → {meta:null, rows:[]}；中途空行跳过；
6. l0 toFile：上半/下半按注释拼接；fromFile 校验双注释存在（缺失抛错）；
7. l0 长度闸：上半+下半合体 >2000 字 → 抛错（≤2000 放行边界各一例）；
8. l0 往返恒等：注释行原样保留；
9. l2 直通：markdown 原样 to/from 恒等；
10. 全层错误风格统一：err.cause={layer,op,cause} 四层逐一验一条；
11. ledger：缺键补默认值、多余键保留、往返恒等。

**口径疑点定案（2026-12-08 小主两问后定）**：
- **疑点 G**：l1 body=`{memories:[…]}`；
- **疑点 H（遗留 #4 落定）**：台账独立 `store-ledger.js`（格式+读改写入口，写走 writeGuarded）——台账服务 write/distill/persona/import 多方，归 store-l2 牵强；台账=索引+记账本，不存任何正文；
- **疑点 I**：加 `store-config.js` 进 F4（layers/waterline/quota 固定结构+数值校验）；
- **疑点 J**：l3 坏行抛错带行号、不静默跳过（证据层宁可炸不可吞）。

**台账归属讨论实录（2026-12-08，小主两问后定案）**：

小主问 ①L0 是否仍单文件上下半区（是，未变；buildFromSource 生成动作要调 writeGuarded，F4 只做 source 格式转换+校验，生成 F5 后接）；②台账内容是日记正文还是索引——答：**台账=索引+记账本，不存任何正文**（日记正文永远是每篇独立 md）。

**store-l2.js vs store-ledger.js 功能对比**（小主看过后拍板独立）：

| 维度 | store-l2.js（日记文件） | store-ledger.js（台账） |
|---|---|---|
| 管的文件 | 多个 md（每篇一个，按文件名寻址） | 单个 ledger.json（库根） |
| 格式 | markdown 直通，无外壳无结构——日记格式自由是铁律 | JSON 固定键结构：缺键补默认、多余键保留、往返校验 |
| 操作性质 | 纯转换（to/from 近乎原样字符串） | 读-改-写入口：谁都能来记一笔，收拢一处防互相覆盖 |
| 调用方 | 基本只有 diary 一家 | 全家：write 配额、diary/pearl/missCheck、lint、persona.generatedAt、import |
| 写入频率 | 低（每晚最多 1 次） | 高（每次 addMemory 配额+1，捡珍珠/体检/导入都记） |
| 出错哲学 | 内容自由没结构可炸 | 键结构严格校验（索引坏了全家失忆谁写过啥） |

判断点：l2 是「格式转换工」（无状态纯函数），ledger 是「记账员」（有状态读改写入口）——数据形状/操作性质/调用方数量全不同；且 memSig 否决统一侧车的同一理由（单文件多引擎读改写互相覆盖）正落在 ledger 上，入口必须收拢。

**全层写方风险盘点**（小主问「其他层会不会有同样问题」，结论：只有两处、各配收口）：

| 层 | 写方 | 读改写风险 | 收口 |
|---|---|---|---|
| l1 记忆主库 | write 业务口 + recall 维护口 + import 批量 | 有（设计最浓墨重彩处） | 门唯一=writeGuarded（F5）：业务口/维护口分开但落盘全走一道门 |
| ledger | write/distill/lint/persona/import 五方 | 有 | 独立 store-ledger.js 收口 |
| l0 persona | 生成动作一家 | 无（低频单写方） | 不需要 |
| l2 日记 | diary 一家，append-only 新文件（时间戳命名不冲突） | 无 | 不需要 |
| l3 旁听 | 壳每轮追加一行（高频）但 append-only | 无 | jsonl 追加天然安全；sig 窗口已由方案 B（每层独立 .sig、写路径隔离）覆盖 |
| config | 只有设置页（用户手动） | 无（读多写少写方单一） | store-config.js 格式校验即可 |

两处收口同一哲学：**「过路者多样，门/账房只有一处」**——l1 的门是 writeGuarded，台账的账房是 store-ledger.js。小主补充提醒：L0 拼装改动几率小，正因如此测试更要仔细，避免用到时才触发灾难。

**落地实录（2026-12-08）**：🔴 tests/store.test.js 13 用例（l1 3 条/l3 4 条含坏行行号/l0 3 条含 2000 字边界/l2 直通/ledger 1 条/config 1 条）→ ERR_MODULE_NOT_FOUND 真红；🟢 src/store/ 六文件（store-l0/l1/l2/l3/config/ledger）→ 13/13 一次绿。实现期自查修一处：store-ledger.fromFile 的多余键保留原本把 `...raw` 展开放在末尾会覆盖部分键的默认合并，调整为 `...raw` 在前、显式键合并在后。🔵 无需再重构（六文件皆薄）。F1~F3 回归 14+8+11=33（共 46 绿）。

### 1.9 F5 store-common 安全基座用例设计稿（2026-12-08 定稿，小主已对齐；实录见 1.10）

**范围**（docs/12 §11）：store-common.js 六接口 readLayer/writeGuarded/checkIntegrity/restore/freeze/status（+unfreeze 手动解冻）。**范围外**：业务语义（F7~F9 各引擎）、台账事务（引擎调 ledger）、真磁盘（测试全 mock）。

**测试策略**：`createStoreCommon({fs, now, paths})` 全注入制——假 fs=Map 路径→内容（模拟原子 rename/读写删除），假 now 定备份时间戳；hash 用真 sha256（无 IO）；测试零真磁盘。

**用例 12 条（行为级）**：
1. writeGuarded 快乐路径：内容落盘+sig 更新+返回成功，目录无 .tmp 残留（原子改名语义）；
2. 备份与轮转：已有旧内容时旧内容进 loop 池（`<层>.<时间戳>.bak`），超过 5 份删最旧；
3. 自检失败·偶发：第 1 次写坏（故障注入）→ 重试 1 次成功 → 返回成功，不触发恢复链（§11.7 区分偶发与实坏）；
4. 自检失败·实坏：重试仍坏 → quarantine 事故保全 → 倒序回退 → 成功恢复；
5. 判定表①：hash 不对+parse 失败=实锤 → 自动恢复（quarantine+倒序回退+熔断计数）；
6. 判定表②：hash 不对+parse 通过=说不清 → freeze 该层（写入拒、读取照常）；
7. 判定表③：hash 对+parse 失败=说不清 → 同②处理（sigs 被手改场景）；
8. 恢复链顺序：loop 池按时间倒序逐份验（sig 链+parse），取首个完好；loop 全坏 → daily 池接续同规则；恢复只写主文件、不动备份池；
9. 熔断：连续 2 次恢复仍坏 → 只读安全模式（写入拒、读取照常）+status 可查熔断态；后续写不再尝试恢复（防循环写坏污染副本）；
10. freeze 粒度=层：冻结 L1 不影响 L0/L2/L3 写入；解冻仅手动 unfreeze；
11. checkIntegrity 只报告不自动恢复：返回损坏判定结果，不动任何文件；
12. sig 写路径隔离：写 l1 后 l3 的 sig 与内容不变（方案 B 四文件隔离）。

**五个口径疑点（附推荐，待小主拍板）**：
- **疑点 K·故障注入方式**：推荐依赖注入（fs/now/paths 全注入，hash 用真 sha256）——测试能精确模拟「第 N 次写坏」「哪份备份坏」，不碰真磁盘；
- **疑点 L·熔断后读取**：推荐返回盘上现内容+status 标熔断态——「只读安全模式」的字面义=写入拒、读取照常（小主还要看记忆，不能因保护把门全焊死）；
- **疑点 M·quarantine 形态**：推荐 `quarantine/<层>.<时间戳>.quar` 原样保全（内容+伴随 sig 一起搬），供事后取证；
- **疑点 N·daily 池的产生机制**：设计只写了恢复时用 daily，没写谁生成——推荐「每日首次 writeGuarded 时自动快照一份进 daily（按 now 的日期判定当日是否已有）」，loop=工作副本集（轮转 5 份）、daily=immutable 历史档案；
- **疑点 O·恢复后的 sig**：推荐直接复制所选备份的 sig（不重算）——恢复链选中的就是「指纹链完整」的备份，复制保持指纹链连续；重算反而掩盖「备份内容与指纹不一致」的可能。
- **小主批复（2026-12-08）**：「同意，开写」；并确认 F1~F5 全部是**完整实现**（红→绿→重构做完整个功能点），不是骨架+欠条——全工程仅两处登记立口：decay.coldReport（V2 需要，先立接口）、store-l\*.buildFromSource（依赖 F5 恢复机制）。

### 1.10 F5 红→绿实录（2026-12-08，TDD 第三~四个完整循环）

**🔴 红**：`小鯨记忆\tests\store-common.test.js` 12 用例一次写齐（U1 快乐路径/U2 备份轮转/U3 偶发重试/U4 实坏恢复链/U5~U7 判定表三行/U8 恢复链顺序/U9 熔断/U10 冻结粒度/U11 体检只读/U12 sig 隔离）；占位实现抛「F5 未实现」，12 全红。

**台架口径修正（红后三处，属 fixture 细节不属用例变更）**：
1. parse 模拟改**内容驱动**（内容含「坏」字→fromFile 抛错）——替代 layerParseOk 开关：同一份备份 parse 败而主内容 parse 过的场景只有内容驱动才能表达；
2. 故障注入 hook 拦 `main.md` **与 `main.md.tmp`** 两种路径——实现走 tmp→原子改名，只拦 main 路径测不到写坏；
3. 几处期望按恢复链语义校正：U5 恢复目标=loop 池最新完好备份（A 非 B）、U2 备份戳序号（写 A 不耗 now）、U10 冻结前需先 readLayer 触发判定、U9 quar 计数时点移到熔断确立后。

**🟢 绿**：`小鯨记忆\src\store-common.js` 实现——`createStoreCommon({fs, now, root, layers, hash})` 全注入（fs.renameSync/existsSync 也走注入，第一版误用 node:fs 顶层 import 被 U1 ENOENT 抓住）；writeGuarded 六步照 §11.3（备份轮转 5 份+daily 每日首写快照+tmp 原子改名+sig 侧车+自检+重试 1 次+恢复链）；readLayer 按 §11.5 判定表三分支（实锤→restoreChain、说不清→freeze、正常→直返）；熔断=连续 2 次恢复失败→只读安全模式（writeGuarded 拒、readLayer 直读、不再尝试恢复）；restore 复制所选备份 sig 不重算（疑点 O 落地）。
- 中途绿一轮 9/12：三处败因=测试残留 `layerParseOk` 引用（U5/U9 TypeError）+U2 断言时间戳（now 双消耗，实现改单次取时）。修后 **12/12 全绿**。
- **重构**：readLayer 三处「parse 败则包 raw」重复 → 提 `parseOrRaw` 助手；重构后回归 12/12。
- **回归**：全家 58 绿（schema 14 / lexicon 8 / decay 11 / store 13 / store-common 12）。
- **提交**：记忆仓 e337207（src+tests 两文件）已推 GitHub；工作区仓蓝图更新另推。
- 疑点 N 落地形态：daily 快照=旧内容（每日首次写时保全昨晚状态），文件名 `daily/<层>.<yyyyMMdd>.bak`+伴随 sig，与 loop 同构。

### 1.10b R1 评审方法论草案（2026-12-09，小鯨草拟；小主三点裁决后已并入《review规范》，本节留档）

> **状态：已并入** `work/docs/小鯨记忆开发记录5 - CR 规范.md`（2026-12-09 小主裁决：P0~P2 全双签 / 材料扩全链路六件套 / 过程按本草案核心思路；文档由小主定名「CR 规范」）。以下为原草案。

**一、评审目标（R1 特化）**：store-common 是安全基座——评审重点不是代码风格，是「实现与设计的一致性 + 安全机制边界盲区」。

**二、评审维度（五维）**：
1. 设计一致性：实现与 docs/12 §11 逐条对照（六接口签名、writeGuarded 六步顺序、判定表三行、恢复链倒序+只写主文件、熔断 2 次、freeze 粒度=层）；
2. 安全性：原子性（任何路径无半截文件）、恢复不动备份池原则、损坏场景推演、并发盲区（无锁多层写）；
3. 测试质量：12 用例 vs 判定表覆盖完整性、断言强度（不许只测 happy path）、mock 语义保真（假 fs 的 rename 是否真原子语义）；
4. 边界健壮性：空库、sig 丢失、备份池全坏、路径不存在、权限错误；
5. 验收线符合性：迁移安全五条红线逐条核对。

**三、评审输入包**：任务书（角色/范围/维度/产出格式/禁止事项：只读、不改码、不跑命令）+ docs/12 §11 全文 + src/stores/store-common.js + tests/store-common.test.js + 台账 F5 完成记录；开头声明「实施方是小鯨，你是外部眼睛——评审对象是代码不是人」。

**四、产出格式（结构化）**：每条发现=编号/严重级（P0 违反设计或安全缺陷、P1 潜在 bug、P2 改进建议）/位置（文件:行）/描述/设计依据/建议修复；末尾=整体结论（通过/有条件通过/不通过）+覆盖声明（看了哪些、没看哪些）。硬规矩：不确定标「待确认」不许编；每条必须挂具体行号或用例号，禁止泛泛而谈。

**五、小鯨这道门（指挥官流程）**：①我拟评审包+prompt → 小主过目 → 放行；②cc 产出 → 我逐条表态（同意/不同意+理由/知晓但 V2 处理）→ 处置表；③P0 必修、P1 双签定、P2 择优；④修复后回归全绿 → 处置表+评审原稿落档 → R1 关闭。

**六、成本控制**：首轮全材料+全维度一次过（glm-5.4 1M 上下文吃得下），发现多的维度 --resume 追问 1~2 轮深挖——避免碎片化多轮。

**七、防泄漏边界**：材料只含本功能点代码+设计文档，不含凭据与私人对话。

### 1.11 F7 开章讨论稿（2026-12-10，待小主对齐——红前关卡）

**范围**（docs/12 §7.1~7.4）：write 写入引擎完整版——双口（makeRememberTool 工具口+addMemory 内部口）汇入同一条五步流水（normalize→dedupe→supersede→store→enrich）+配额计数+遗留 #2 emotion 自评口径落地（§7.4 表写进工具 description）。**范围外**：recall/distill 消费端、真 fs（writeGuarded 用注入 mock）、设置页。

**依赖现状**：F1 normalize / F2 lexicon（tokenize+扩词口）/ F3 decay.strengthen / F5 writeGuarded / store-ledger 全部就绪——F7 是纯编排层。

**测试策略**：`createWrite({getMemories, lexicon, strengthen, writeGuarded, ledger, now, rnd})` 全注入制——dedupe 词像度用真 lexicon（纯函数行为可断言），writeGuarded/ledger 用 mock 断调用，now/rnd 注入定 id 与时间。

**用例设计 13 条（行为级草案）**：
1. 快乐路径：新记忆五步走完→落盘（writeGuarded 收到 body.memories 含新条）、返回成功+新 id；
2. dedupe·整句相等：norm 后整句相等→不新增、走强化（A'=X+0.2×(1-A) 五字段刷）、返回「这条记过了，已记得更牢（第 N 次）」；
3. dedupe·互相包含：双双 >8 字且互相包含→命中强化；
4. dedupe·<3 词不比：单词撞车（如都只含「虾皮」）不误判重复；
5. dedupe·containment+长比双闸：像度≥0.85 且长比≥0.8→supersede 自动路；像度≥0.85 但长比<0.8→正常新增（保守档守死）；
6. supersede·显式路：factKey 同键→旧条标 replaced+replacedBy、新条带 validFrom/recorded_at 双时间戳；
7. supersede·自动路：像度长比双过线→旧条标 replaced，返回「已记，旧的那条被新条取代」；
8. replaced 隐身：已 replaced 条目不参与后续 dedupe 扫描与配额相关逻辑（疑点 P）；
9. store 步走 writeGuarded 同一门：断调用层=l1、失败向上抛（不吞错）；
10. enrich 唯一时机：新条写完自动扩词回填 related；强化路不扩词（疑点 Q）；
11. 配额：新条→台账 quota.day/count +1；当日满 8→返回「今日份额已满」标记（工具口转告大脑）；强化路不占配额（疑点 R）；
12. 双口同流水：makeRememberTool 的 description 含 §7.4 emotion 自评三档表；addMemory 裸参数不带 description；两口产出走同一五步（工具口多一层参数校验+话术包装）；
13. 纯函数不原地改：传入 memories 数组不被修改；错误 {layer:'write',op,cause} 风格。

**五个口径疑点（附推荐，待小主拍板）**：
- **疑点 P·dedupe 扫描范围**：推荐**只扫 status=active**——replaced 留库不召回，也不当查重基准（同 factKey 链式取代时基准=链尾那条 active）；
- **疑点 Q·enrich 时机**：推荐**只新条 enrich**——强化路词面没变，扩词无意义；enrich 用 lexicon 扩词口，回填 related 上限照 F2 口径；
- **疑点 R·配额计数点**：推荐**只有新条占配额**（强化不占——「记过了」不是新记忆）；满 8 后新条仍可写但返回提醒（硬拦还是软提醒？推荐软提醒+照写，配额是「搭话汇报」机制不是硬闸——docs/12 §7.2-6 原文「满 8 条搭话汇报」）；
- **疑点 S·dedupe 词面口径**：推荐**复用 lexicon.tokenize**（与 idf 词面同一口径：dict 最大匹配+单字回退）——全插件只有一种切词；
- **疑点 T·工具口话术**（我拟稿，小主过目）：新增成功「已记下 🐟」；强化「这条记过了，已记得更牢（第 N 次）」；取代「已记下，旧的那条被新条取代」；配额满附加「（今日记忆份额已满 8 条，明天继续～）」。

**小主批复**：没问题，请小鯨继续（2026-12-10 17:15）。

**红后补充定案（写红时抓到的讨论稿内在矛盾，红绿循环中消解）**：
- 用例 3「互含→强化」与用例 5a「互含→取代」同构期望相反——词面分不清「补充细节」和「更新事实」。拍板（小鯨定，随 CR 复核）：
- **取代优先级链**：①factKey 显式 > ②整句相等（norm）→强化 > ③互含+长比≥0.8 →强化（补充，越记越牢）> ④像度≥0.85+长比≥0.8（非互含）→取代（换了说法=更新）> ⑤新增。factKey 最优先——键分得清「更正」，词面分不清。
- 测试脚手架教训×2：中文没空格，fake tokenize 用单字切分才可控；mock 磁盘要在 writeGuarded 成功后整体替换，否则 enrich 回填找不到新条。
- 疑点 S 落地口径修正：write 内 dedupe 词面走注入的 lexicon.tokenize（生产=lexicon 真切词，测试=单字切分注入）——「只有一种切词」指生产态。

### 1.12 F8 开章讨论稿（2026-12-10 晚，待小主对齐——红前关卡）

**范围**（docs/12 §8）：recall.js 第二关检索注入引擎——对外一口 `assembleContext(query)`，内部六步流水 ①extract（线索词筛选）→②gate（问句信息量<0.8 拦整轮，样本<20 放行）→③evaluate（P=C×(0.55+0.25A+0.15I+0.05E)，C=s/(s+0.8)，整句包含≥6字顶 0.85）→④allocate（C≥0.3 门槛+分档名额 6/4/3/1+词像度≥0.80 去重+800 字预算+慈悲条款 C≥0.225 补 1）→⑤render（【你记得的事】块+相对时间+「一直：」标注）→⑥traces 落记录（FIFO 100）。**三保留**：1.5s 缓存/「一直：」标注/慈悲条款。**范围外**：壳层 context 回调挂接与 turn-stopping 宿主侧判定（F10 壳组装）、向量通道（V2）、真 fs。

**依赖现状**：lexicon（tokenize/idf/speechRarity/commonRarity 全就绪）/decay.current/strengthen（F3）/store-ledger traces 键（F4）——recall 是纯消费+编排，与 F7 同构（纯编排层零真 IO）。

**测试策略**：`createRecall({getMemories, lexicon, decay, readLedger, saveLedger, writeGuarded, toL1File, now})` 全注入制；库/时钟/词典全 mock，C 值用小库手算精确断言。

**用例设计 15 条（行为级草案）**：
1. 正常问句：gate 放行→返回非空文本块+trace 落一条（query/picked 记录在案）；
2. 低信息问句（全通用词）：gate 拦整轮→空串、零 rows、trace 标 gated；
3. gate 样本<20 句：放行不拦（说话尺没养起来前门不关）；
4. evaluate 排序：命中稀有词的旧记忆压过命中常见词的新记忆（IDF 定方向）；
5. C 公式数值：构造小库手算 C=s/(s+0.8) 精确断言（例：s=1.2→C=0.6）；
6. 整句包含：query 含某记忆原文连续 ≥6 字→该条 C 顶 0.85（短路词面累加）；
7. allocate 门槛：C<0.3 的条目没名额（哪怕 P 高）；
8. 分档名额：过线最高 C≥0.6→6 条/≥0.5→4/≥0.4→3/再弱→1（按 P 降序取）；
9. 去重：词像度≥0.80 的相似条只留 P 最高的一条（在分名额前挤掉）；
10. 800 字预算：预算内截断（整条放下才放，不截半句）；
11. 慈悲条款：全库 C<0.3 空手时→从 C≥0.225 里补 1 条；
12. render 格式：【你记得的事】块+相对时间（「3 天前」）+importance=1 排块首标「一直：」；
13. traces：FIFO 100 条封顶（第 101 条挤掉最旧）；
14. 回写口：`markConsumed(query, replyText)`——回复实词与命中条重合→decay.strengthen+writeGuarded 落盘（门唯一，业务/维护口分开，§9.2-1）；无重合→trace 保持 assembled；
15. 1.5s 缓存：同 query 1.5s 内二调走缓存（不重算不重落 trace）；纯函数不原地改 memories。

**四个口径疑点（附推荐，待小主拍板）**：
- **疑点 U·词像度公共化**：write.js 里 similarity/lengthRatio 是私有函数，recall 去重（≥0.80）与 F7 dedupe（≥0.85）同一套算法——推荐**抽到 lexicon.js 导出 similarity()**（词面算法归词面引擎，两处调用一份实现），write 改为引 lexicon.similarity，F7 用例全数回归验证不破；
- **疑点 V·「整句包含≥6 字」的判定对象**：推荐 **query 包含记忆 text 的连续子串≥6 字**（query 是短问句，记忆是长正文——方向只能是 query⊆记忆）；不比 related（related 是扩词别名，短语无 6 字可言）；
- **疑点 W·gate 拦截后 traces 记什么**：推荐**照记一条**（picked=[]、gate 字段记拦截），traces 是取证日志，被拦的轮次恰恰是排查「为什么没注入」的关键证据；
- **疑点 X·缓存键**：推荐 **query 原文精确匹配**（不归一化——1.5s 内同原文才可能是重复装配；归一化反而可能把不同问句误合并）；缓存命中**不落新 trace**（装配结果同一轮，落两条徒增噪声）。

**小主批复**：没问题，四个口径疑点都按小鯨的来（2026-12-10 19:39）。

**红后补充定案（2026-12-10 19:45 绿，16/16）**：
1. **词价 V1=统一 1**：docs/12 的碎片/打折系数无数值，V1 落地口径=命中词贡献=idf×speechRarity（词价 1），V2 向量前不引入；
2. **gate 放行逻辑**：`passed = !ready || score ≥ 0.8`——说话尺样本<20（ready=false）直接放行（门不关），不是 `ready &&`；
3. **慈悲条款候选源=belowFloor**：C<0.3 被门槛拦下者里挑 C≥0.225 按 P 最高补 1（不从过线 kept 里找——过线的根本轮不到慈悲）；
4. **normalize 恒自生成 id**（防碰撞设计，不保留传入 id）——测试 rig 覆盖回可读名；
5. **单字切分陷阱**：同构测试文本词像度会误触 0.80 去重——多条并用例的文本要刻意差异化（用例 8 用 甲乙/子丑/站N号 构词，交集 4/7≈0.57）。

### 1.13 F13 迁移桥+导出导入 红→绿实录（2026-12-11，两批一档）

> **开章讨论稿与批复（2026-12-12 补录；本批当时口头对齐未落档，小主点名整改后补）**
> - **开章前置拍板**：①真 zip V1 不做——导出格式=伪 zip（带 manifest 的导出文件夹，gzip 各层+manifest.json 零依赖），小主确认「功能完全等价」后放心拍板；②备份导入导出确认 V1 本次要做（纠正「以为是 7.2 V2 需求」），小主指示挂 TDD 遗留、V2 台账入账 #14。
> - **A 批（import-legacy）开章**：复用 F7 写入门+skipEnrich 旁路设计，红测试清单过目后动工；五实现期发现（时间容错三态/normalize 透传/quota 快照/related 透传/null 时间设计真空）小主指示「补进设计文档」+null 时间挂 V2 台账 #15——已回写 docs/12 §7.2/§12 与 docs/11 §7.2。
> - **B 批（export）**：红测试清单（打包/预检/replace 留底/merge 幂等/层级勾选/manifest 身份证）小主批复「继续」后动工；两实现期发现（merge 计数口径/台账随包恢复）小主指示补设计文档——已回写 docs/12 §13.3 ⑤⑥。
> - **定案**：两批 24 用例全绿；批次编号勘误（开发中误称 F9，实为 F13）。

> 编号勘误：开发会话中曾按「F9-A/F9-B」称呼本批次，与路线图冲突——路线图 F9=distill、**F13=迁移桥+导出导入**，文档一律按 F13 落（小主 2026-12-11 确认落档优先）。

**A 批 import-legacy（§12，12 用例，0fe5a9e）**
- 用例：探测零写入/时间容错三态（数字毫秒→ISO、ISO 原样、null→兜底导入时刻）/importance 分层（≥1 stable_profile）/同一门幂等（重复导入不翻倍）/traces·deleted·policy 不搬/批量扩词一轮（skipEnrich 旁路+落库走 writeGuarded 同一门）/台账 import 一笔/quota 快照恢复。
- 实现期发现 5 条（小主批复：回写设计文档+设计真空入台账，均已落）：
  1. 时间映射改容错三态（原设计「毫秒→ISO」基于旧版假设，实测现版旧库已是 ISO）；2. normalize 透传 validFrom/recordedAt（旧记忆衰减语义不被导入日抹平）；3. enrich 抢跑→addMemory 加 `{skipEnrich:true}` 旁路（门同一道，只关批量扩词一步）；4. normalize 透传 related 数组；5. **设计真空**：at:null 条目 decay 会 NaN→V1 兜底导入时刻，**V2 台账 #15**（无时间戳记忆的鲜活度口径）。

**B 批 export（§13，12 用例 E-01~E-12，3ab87b4）**
- 用例：打包完整（四层 md.gz+sig.gz+ledger.json.gz+manifest）/manifest 身份证（版本/时间/层条数/逐文件 sha256）/milestone·reports 白名单外不进包/inspectZip 预检（缺失·身份不对·篡改→**整包拒收不挑层**）/replace quarantine 留底=导入前原样+唯一门覆盖/merge 仅条目层 L1（逐条投喂 addMemory 同一门，吸收判定归 write 单一实现）/层级勾选只动勾选层/文档层 merge 明确拒绝。
- **真 bug（E-12 红抓获，本批最大战果）**：store-common 五处 `readFileSync` 缺 `'utf8'`——单测假 fs 返回字符串全绿，**真 fs 返回 Buffer：parseSig(Buffer) 恒败→memSig 恒 null→判定恒「对不上」→L0 恒「实锤损坏」→每次写入都白跑恢复链**。修复=五处补 utf8（readRaw/selfCheck/sig 读/留底读），调试脚本验证 write/checkIntegrity 全 ok。性质与 R2「假 mock 掩护 current() 返回」同型：**测试替身遮蔽序列化行为**——后续批次凡涉真 fs 的用例保持真实读写。
- 实现期发现 2 条（小主批复补入设计文档，见 §13.3-⑤⑥）：merge 吸收计数口径（reinforced→absorbed，new/superseded→added）；全层 replace 时台账随包恢复+旧台账留底根 quar/。
- 全家回归：十文件 124 用例全绿。

### 1.14 F9 distill 第四关 红→绿实录（2026-12-11，两批一档）

> **开章讨论稿与批复（2026-12-12 补录；本批讨论稿曾发会话、批复口头未落档）**
> - **开章讨论稿**（五口径疑点附推荐）：①晚安词表=晚安/睡了/安了/好梦/good night，半场告别词（晚上见/回聊/等下见/待会儿见）一律不触发；②同日重复写日记→拒绝第二篇（台账当天已有 diary 即拒）；③水位 500 硬线=报告标红+台账记账+强提醒，**不冻结写入**（水位高只是该收拾，不是数据危险；冻结只归「层损坏」）；④lint 的 freeze 语义边界=只由全层体检发现层损坏触发，水位/tag/珍珠核对永不 freeze；⑤missCheck 判定=昨天日期无 diary 记录即漏写（不看内容长短）。
> - **小主批复**：「没问题，diary 就按现在的来，感觉目前执行的不错，麻烦小鯨定稿开红」——五疑点**全按推荐拍板**。
> - **定案**：上述五条即定稿口径，落 A 批（14 用例：goodnight/diary/pearl）与 B 批（12 用例：missCheck/lint）实现；lint7 弱提案语义（2-gram 跨界噪音，真生词挖掘归 V2 沉淀层 #6）为实现期口径修正，随实录留痕。

> 开章讨论稿五疑点小主全按推荐拍板（晚安词表/同日拒绝第二篇/水位硬线不冻结/freeze 只归体检损坏/missCheck 看日期不看内容）——定稿开红。

**A 批 diary+pearl+晚安闸（14 用例，1c1dea7）**：
- onGoodnightSignal：词表（晚安/睡了/安了/好梦，短词 ≤8 字闸 + good night/goodnight）∧ isLast（本轮最后一句）∧ 台账当天无 diary → true；「晚上见/回聊」半场告别不触发（词表不含，11-21 定稿落实现）。
- createDiary：文件名 `<yyyy-mm-ddTHH_mm_ss-日记>.md`（stampLocal 本地时区，nowClock 注入）；content 原样不拼模板（日记格式自由，保持现状）；同日已写→already-written 拒绝第二篇；落盘失败→不记台账不骗成功；走 writeGuarded('l2') 全套保险。
- createPearl：**时序硬约束**——台账无当天 diary 记录→拒绝（防「捡了珍珠忘了写日记」）；一篇只捡一次（按 diaryFile already-pearled）；>3 颗→too-many；ids=addMemory 返回真 id，台账 pearls 记 {at, diaryFile, ids}。
- 调试小坑两条（都不值一档，留教训）：pearl 为 async 测试漏 await（假绿风险）；pearl1 用例残留旧 ids 接口口径。

**B 批 missCheck+lint+门面（12 用例，9d14c05）**：
- createMissCheck：昨天=now−1 天本地日期；漏写→{漏写:true}+台账 missCheckNotified=day（一次性标记）；已标记/已补写→false（**不催第二次**是死规矩）。
- createLint（四成员固定顺序 waterline→tag→check→pearlCheck，sections 数组断言锁顺序）：
  - 水位三档：ok/<200、soft/≥200、hard/≥500——hard 只报告标红+台账 lint.waterline 记账+提醒，**不冻结写入**（疑点3：水位高=该收拾，不是数据危险；冻结语义只归数据安全）；
  - freeze 只由体检发现层损坏触发：freezeLayer(l,'lint-体检发现损坏')；水位/tag/珍珠核对永不 freeze；
  - tag 提案：2-gram 提词频次排序截 10，**只列不改词典**（小主是法官）。lint7 口径修正：中文无分词，2-gram 有跨界碎 gram（「虾皮和冻干」→「皮和」），V1 定位弱提案（生词出现在提案即可，断言 includes('冻干')），真生词挖掘归 V2 沉淀层（docs/11 #6）——测试与实现注释双向写明；
  - 珍珠核对：pearls 里 id 不在活跃库（replaced/丢失）→pearlCheck.missing 列出待小主定夺；
  - 报告落 reports/lint-<stampLocal>.md+台账 lint.lastRunAt。
- 门面 distill.js：createDistill(deps) 组装五成员+makeDiaryTool（description 写死「先与小主确认今晚记哪段再动笔」——写前确认是流程约定不设代码拦截，§10.6-2）。

**收口**：distill.test.js 26/26；全家 10 文件回归 **150 全绿**。引擎四关卡（write→recall→decay→distill）全部完工，剩壳层 F10→F11→F12→F14。

### 1.15 F10 host.js 红→绿实录（2026-12-11）

> **开章讨论稿与批复（2026-12-12 补录；本批两口径曾口头对齐未落档）**
> - **开章两口径疑点**：①fs 包装同步还是 promise 化？——推荐**同步原子写**（全链路引擎已同步，fish-memory 同款）；②「唯一的手」范围——store-common 自持 fs（注入制）是否豁免？——推荐**豁免**（全 src/ 允许 host.js+store-common.js 两处）；连带 lexicon/import-legacy 裸 fs 是否本批顺手收口？——推荐**收口**。
> - **小主批复**：动工口头放行「好的没问题，小鯨继续」；完工后小主点名「F10 与设计不一致的地方，需要同步更新设计文档再往下走」——据此回写 docs/12 §3（同步原子写作废 promise 化/收口范围/错误标签口径），并立流程规矩：**每批先落讨论稿、批复后动工、定案落档**（本节及 1.13/1.14 补录即整改产物）。
> - **定案**：两口径按推荐执行+收口完成；批次实录见下。

> 开章讨论稿两口径小主拍板：①**同步原子写**（设计原稿「promise 化」作废——全链路已同步，fish-memory 同款）；②lexicon/import-legacy 裸 fs **收口**改注入。

- 现状盘点：设计写作时 store-common 未落地；实际架构「注入先行」——store-common 本身全注入。F10 从「全家唯一的手」收敛为：路径总管 paths() / fs 同步包装（readText/writeTextAtomic/rename/remove/mkdirp/exists/readdir）/ 错误统一包装（{layer, op, cause}；ENOENT→null「没写过不算错」）。
- **收口动作**：lexicon.js 删 node:fs（词频.txt/词典.txt 缺省加载归壳 F11 装配，装表改收行数组/Map/Set，无注入=空表兜底哲学不变）；import-legacy.js 改 io:{exists,readdir,readFile} 注入（rebuild 同步透传 io——首跑漏传被用例 08 抓住，收口动作要过「依赖透传」检查）。
- 8 用例：paths 全常量+loop/daily/quar/sig 四函数 / writeTextAtomic 真目录无 .tmp 残留 / ENOENT→null / 写失败带层标签（目录被文件占位）/ exists/mkdirp/remove/rename 真冒烟 / **收口 grep 验证** / 换根可移植 / lexicon 行数组注入+空表兜底。
- 教训两条：①host6 初版用 execSync grep 被沙箱 EPERM 拦——改 node 自身递归扫描（沙箱内不 spawn）；②grep includes('node:fs') 命中注释误报——改查 `from 'node:fs'` import 语句。
- 收口：host.test 8/8；全家 12 文件回归 **159 全绿**（e669ccc）。

### 1.16 F11 壳 index.js 组装 开章讨论稿（2026-12-11，已批复）

> 流程新规首批次：讨论稿先行落档，批复后动工。

**范围**：src/index.js——把四引擎+安全基座+词表真数据源+工具注册接成一台整机（docs/12 §2 组装总控；host.js 提供 fs 与 paths；web.js/client.js 归 F12）。

**装配草案**：`createPlugin({ DATA_DIR, nowClock, lexiconFiles, tagSession })` 单入口——host(root) → 词表装配（host.readText 读词频.txt/词典.txt → 行数组喂 createLexicon，读不到=空表兜底）→ store-common(host fs 注入) → store-l0~l3/ledger → write.addMemory 写入门 → decay 现算 → recall → distill 四成员 → 返回 {remember 工具, diary 工具, onNewDayCheck, runLint, inspectLegacy/importLegacy/exportZip/importZip, recallForRender, decay 摸底}。

**四个口径疑点（附推荐，待拍板）**：
1. **词表文件放哪**：推荐**随插件资源**（src/engine/词频.txt、词典.txt，打包随插件走；DATA_DIR 只放用户数据）——fish-memory 词频.txt 同款放法；读不到=空表兜底（lexicon 哲学已支持）。
2. **onGoodnightSignal 接线**：推荐**壳不拦截消息**——信号函数作为门面导出仅供大脑侧 prompt 约定与测试使用；真正闸门=write_diary 工具内检查（台账当天已有→拒）+工具 description 写死流程约定（§10.6-2 已定「不设代码拦截」，此处只是落地确认）。
3. **remember 工具参数面**：推荐照 F7 定稿 `{text, importance?, emotion?, factKey?}`——tag 由壳注入当前会话名（tagSession），工具口不暴露 related/recordedAt（迁移桥专用，防日常写入走后门）。
4. **F11 测试深度**：推荐「装配冒烟」——真 tmp 目录一条小端到端（写入 2 条→检索命中→晚安日记→珍珠→lint→导出→清空→导入还原），逐依赖 spy 断言接线正确；完整冒烟留 F14。

**批复**：（2026-12-11 小主）「没问题，小鲸开动吧」——四疑点**全按推荐定案**：①词表随插件资源（src/engine/，DATA_DIR 只放用户数据）；②壳不拦截消息，闸门在 write_diary 工具内；③工具口参数面照 F7 定稿，related/recordedAt 不暴露；④F11=装配冒烟（真 tmp 小端到端+spy 断言），完整冒烟留 F14。

### 1.17 F11 壳 index.js 组装（2026-12-11 14:43 收口，b21fe4b，全家 182 绿）

红→绿实录：装配冒烟 6 用例首跑 3 红，暴露**六处集成缝隙**（全为真接线价值，与 F13 的 utf8 bug 同型）：

1. **import-legacy 非默认导出**——`createImportLegacy` 具名导出，index 默认导入炸（编译期即中）。
2. **now 口径分裂**——store-common 的 now=Date（stampOf 直接 getFullYear），引擎=毫秒；壳层分别注入（docs/11 §0.3 补注：两条口径并存）。
3. **词表缺 getMemories → 检索全哑**——createLexicon 三把尺的库 IDF 需要 getMemories 现算，缺省时 s=idf×speechRarity 恒 0→C=0 全拦 hard_gate。装配顺序改为 sc→getMemories→lexicon→write。trace 取证当场指出 rows 全 hard_gate，Test 立功。
4. **pearl 参数名 {content} vs addMemory {text}**（F7/F9 接口缝）——mock addMemory 曾掩护；真接线 normalize 拒收。pearl.js 改传 text，distill.test pearl2 同步。
5. **lint 的 lexicon 语义=词典词数组**（非词表对象）+ `m.content` 旧名 → 组装配 `toLines(dictText)`，lint.js 读 `m.text ?? m.content`；体检改**逐层** checkIntegrity(l)×4（mock 用例同步：order 断言 4 次 check；lint6 只 l1 损坏）。
6. **export 空层炸打包**——未写过的层无 main.md，exportZip 直接 ENOENT。补 existsSync 容错：空层跳过、manifest 记 -1（「宁可清单不漂亮不撒谎」）。

装配要点（docs/12 §2 落地）：`createPlugin({DATA_DIR, nowClock, tagSession, expander, rng, lexiconTexts})` 单入口；host 增设 `fs` api 导出（原生 fs 供注入制模块用，壳外模块仍不许裸 import）；expanderBatch 批量扩词在壳层组装（write 只有单条 enrich）；diary 工具口=tools[1]；onGoodnightSignal(text, isLast) 双参。

**遗留发现 #16（待小主定夺，不阻塞）**：diary 落盘走 writeGuarded('l2') → l2 层主文件单文件，**每篇覆盖上一篇**——「文件名 <时间戳>-日记.md」只活在台账与返回值，历史日记内容不保留。这是层模型（每层一个 main 文件）与日记直觉（一篇一文件）的真实冲突：a) 接受现状（V1 不回读旧日记，台账留名）b) 日记另立目录 `diary/`（层模型加特例）。建议 V1 接受现状+挂 V2 清单，待小主批。

**#16 定案过程（2026-12-11 三案讨论，全文留痕）**：小主提「统一写+写后拷贝到 diary/ 目录+store-common 写后回调通用语义」→ 小鯨评估：回调语义赞成预埋，但拷贝正本在安全网外且失败会被下一篇覆盖、无恢复源 → 小主追问「a 方案正本能否做到体检/备份/冻结？」→ 小鯨诚实答复：正本也不进 sig/备份/冻结网（该网为反复覆写的层文件设计），靠三道锁保命——①顺序锁（先正本后镜像，失败即中止不记台账）②不可覆盖锁（秒级文件名+同日拒第二篇，一生只写一次）③入网锁（lint 清点核对=存在性+可读性巡检）；两套防护模型各护各的：正本=写时原子+写后巡检，层文件=sig+备份+回退；镜像=正本的备份等价物（仅最后一篇，历史篇靠 export 包）→ 小主认可双模型思路并定案。

**批复**：（2026-12-11 小主）「好的没问题，我都看明白了，同意小鯨的方案……我们定案」——**#16 定案=正本+镜像双写**：正本 `<库根>/diary/<时间戳>-日记.md` diary.js 直接原子写（三道锁：顺序锁=先正本后镜像失败即中止不记台账；不可覆盖锁=秒级文件名一生写一次+同日拒第二篇；入网锁=lint 新增 diary↔台账清点核对），镜像 l2/main.md 照旧 writeGuarded 全套保险。讨论中已核查：**missCheck 机制设计✓（§10.5/三道保险）实现✓（missCheck.js 8 用例），但「每日首轮」触发接线缺调用方**——定案 host.js `/state`（新会话建立）时调 onNewDayCheck、漏写带提醒进 state，F11 收案补红测试。afterWrite 通用回调语义另行预埋进 store-common（V1 只留钩子位）。设计文档 §10.2/§10.5/§10.6-4 已同步刷新。

**F11 收案（2026-12-11 15:58，ef30797，全家 190 绿）**：
- **#16 双写落地**（8941ec7）：diary.js 正本 `io.writeAtomic(diaryDir/file)` 先行+镜像 `writeGuarded('l2')` 照旧（返回带 mirror 标记，镜像失败宽容照记台账）；lint 第五成员「日记清点」入列（diaryIssues missing/unreadable，diaryIo 注入制缺省跳过）；index.js 装配 diaryDir+真 io 三件套。8 新用例红→绿（diary1/3/3b/6/7/8+lint9/10/11）。路上真 bug：装配 io.writeAtomic 里 `path.dirname` 手滑用了未导入的 `path` → 正本静默失败，被 plug4 端到端冒烟当场抓住（mock 永远测不出真装配，再+1）；另确认 writeTextAtomic 自含 mkdirp，正本首篇不炸目录。
- **missCheck 触发接线收口**：`sessionState()` 状态组装函数落 index.js——漏写 → reminders 带补写纸条（「壳只递纸条不替大脑做决定」同款哲学）；F12 的 web.js 把它挂到 `/state` 路由即完成「每日首轮」唤起闭环。plug7（漏写提醒+一次性不催二）plug8（昨晚已写→无提醒，用例语义修正：missCheck 只看昨天，写今晚日记不影响判定）。
- 设计文档 §10.2 补「两套防护模型」对照表+三道锁口诀（小主要求留档）。
- **F11 正式收案 ✅**（壳 index.js 组装+收案两批，190 用例全家绿）。下一批 F12 web.js+设置页（/state 挂 sessionState、/save、lint 触发路由）。

### 1.18 F12 设置页（web.js + client.js）开章讨论稿（2026-12-11，待批复）

**范围**（docs/12 §4 定稿 + §12.1/§13.1 设置页调用口 + §10.5 sessionState）：web.js 后端路由 `/xiaojing-mem/*`（只做「读状态+转发动作」）+ client.js 前端五分区（总览/Lint/人设/备份/迁移；无记忆列表展示页死规矩）。F11 已备好 sessionState()（missCheck 挂点）。

**路由草案**（全部只读状态或转发，web.js 不碰文件）：
- `GET /state` → sessionState()（漏写纸条，每日首轮；大脑侧消费）
- `GET /overview` → 四层条数+水位档+距上次 lint 天数+最近报告路径+freeze 状态
- `POST /lint` → runLint({trigger:'manual'})
- `POST /persona/generate` → 人设生成（§9 persona；F12 实现还是挂 V1.5？→ 疑点①）
- `GET /backup/inspect` + `POST /backup/export` + `POST /backup/import` → exporter 三口（预检/导出/导入）
- `POST /legacy/import` → importer（旧库导入）
- `POST /freeze/unfreeze` → 解冻（小主拍板才解）
- `GET /reports/:file` → 报告原文（设置页展示）

**四个口径疑点（附推荐，待拍板）**：
1. **人设生成**：推荐 F12 只挂按钮路由+「V1.5 实现」占位返回（人设卡文件在 work/docs 属外部，插件内生成逻辑未设计）——总览区显示「人设：V1.5 上线」。
2. **client.js 测试深度**：推荐只做「静态结构冒烟」（注册面存在+五分区+无记忆列表死规矩 grep 兜底），前端逻辑不做单测（fish-memory 同款口径）。
3. **web.js 测试**：推荐逐路由红→绿（supertest 式直调 handler，不起真端口）+ 一条「/state 递纸条」端到端。
4. **「距上次 Lint 已 xx 天」口径**：推荐台账 lint.lastRunAt 与 nowClock 差值向上取整天数；从未跑过 → 显示「从未巡检」。

**批复**：（2026-12-11 小主）「按上面所述，讨论稿先落文档哈」——四疑点**全按推荐定案**：①人设按钮=V1.5 占位路由；②client.js 静态结构冒烟+无记忆列表死规矩 grep 兜底；③web.js 逐路由红→绿（直调 handler）+/state 递纸条端到端；④距上次 lint 天数=lastRunAt 向上取整，从未跑过显示「从未巡检」。

### 1.19 F12 设置页（2026-12-11 16:14 收口，7902984，全家 15 文件 204 绿）

红→绿实录：web.test.js 10 用例 + client.test.js 4 用例，首跑 2 fail（文件不存在）→ 实现后 11/14，三红逐修：

1. **c2 死规矩断言误伤注释**——「无记忆列表」grep 兜底打中 client.js 注释自身。定案：断言改查行为痕迹（`mem-list` 元素、`/memories` 数据调用）而非字面词。
2. **w3 daysSinceLint 负天数**——rig 的 FIXED 时钟在真实时钟未来，Math.ceil(负差)=-1。修 web.js：`Math.max(0, Math.ceil(diff))`（同刻/未来 → 0，还没满一天）；index.js 装配 `createWeb(api, { now: nowClock })` 注入制口径统一。
3. **w7 空目录语义拍板（实现期发现 3）**——importLegacy 空目录原返回 `ok:true imported:0`（静默成功）；设置页交互要明确提示，定案 `ok:false, reason:'未找到旧库文件（ws_*.json）'`，F13 用例 12 同步改断言（ok:false + 不写库）。动引擎行为已留痕本节。

**web.js 路由面（7 条）**：GET /state（sessionState 透传=missCheck 挂点）· GET /overview（四层条数 l0=persona 有无/l1=记忆数/l2=diary 篇数/l3=0 壳未接旁听 + 水位档 ok/soft/hard + daysSinceLint（Math.max(0,ceil)）+ lastReport + freeze 状态来自 sc.status 四层扫描）· POST /lint · POST /backup/export · POST /backup/import · POST /legacy/import · POST /freeze/unfreeze · GET /reports/:file（文件名清洗防目录穿越）· POST /persona/generate（V1.5 占位）。原则守住：只读状态+转发动作，web.js 不碰文件（读报告走 host.readText）。

**client.js 五分区**：总览/Lint（立即巡检+最近报告+打开所在目录）/人设（V1.5 占位）/备份（导出+导入「融合不删除」说明）/迁移（旧库导入）；死规矩：无记忆列表展示页。

**lint.js 台账补 lastReport**（§4.3 原定稿要求，设置页常驻展示依赖）。

### 1.20 L1 遗留问题闭环批 开章讨论稿（2026-12-11，小主批复）

**背景**：小主拍板 F14 冒烟前先闭环 2.4 遗留跟踪表——评估发现表格状态滞后（m07281 逐条核实），本批处置「当前能处置的」，剩余项讨论下一步。

**范围（四条闭环包，小主已批）**：
1. **ledger 数组元素级校验**（真闭环）：store-ledger fromFile 对 diary/pearls/import 数组逐元素验形态+非法丢弃（防坏元素溜进台账）；~4 用例。
2. **互斥存证用例**（语义锁）：锁「importLegacy 批量扩词写回前重新 getMemories()」——防未来改回旧快照写回；写队列仍留 V2/#7。
3. **#1 hostdeps 盘点表**：能力清单 × 五道防线对照落 docs/12 §3.1（F10 已建齐能力面，补正式留痕）；**#8 打开所在目录宿主能力随盘点一并确认**。
4. **#3 参数分工线留痕**：web.js 核查零写入路由 → 分工线自然成形（设置页=维护动作、写入=大脑工具），§15.1 结项。

**不处置（现状合理）**：#5 逐字节保护（挂 persona V1.5）、#6 A1~A9（挂 F14 第一轮，R3 已并入）、#7 并发写队列（V2 观察）、台账互斥真用例（单线程同步架构下无真实窗口，存证用例替代）。

**批复**：（2026-12-11 小主）「好，那我们在F14前增加一轮遗留问题闭环，先把当前能处置的闭环掉，剩下的我们讨论一下下一步措施」——四条包全批，编号 L1。
### 1.20b L1 遗留闭环批 红→绿实录（2026-12-11 16:39 收口，全家 15 文件 209 绿）

红→绿：5 红（ledger-e1~e4 元素校验 + mut1 存证）→ 实现 → 209 全绿。

1. **ledger 元素级校验落地**（store-ledger.js）：LEDGER_ELEMENTS 三形状守卫（diary={file,at 双 string} / pearls={diaryFile:string, memoryIds:array} / import={at,source:string, imported,skipped:有限数值}），fromFile 对数组键 filterElems——坏元素丢弃不抛错不株连。**用例 11 连带修正**：旧夹具 diary 元素缺 at 是旧语义（当时只验顶层），新规下按合法形状改夹具（语义升级留痕）。
2. **mut1 互斥存证**（import-legacy.test.js）：定制 expanderBatch 在 await 期间经 addMemory 模拟他方写入——断言写回后他方条目存活（锁「写回前重新 getMemories()」语义）。**测试台架连带**：rig() 返回补 deps 字段（getMemories/toL1File/writeGuarded/readLedger/saveLedger/now）供存证用例直取。
3. **#8 定案落地**（client.js）：「打开所在目录」按钮改禁用态+title 提示（V1.5 接宿主能力后上线），删 /reports/open-dir onclick 绑定（web.js 本就没有该路由——按钮原是死的，禁用=诚实）。盘点依据：dsh-doc host-plugin.md Host export forms 仅 apply/inject/Config，无 shell 能力；先例 dsh-fish-memory 未使用。
4. **#1 盘点表**落 docs/12 §3.1-4（能力面×五道防线五条全 ✓，查缺结论=无缺口）；**#3 结项**落 §15.1（web.js 零写入路由，分工线自然成形）；§15.1 全表状态刷新（#1/#3/#8 ✅，#5 🟡 保持，#6/#7 保持）。

**L1 批收口 ✅**：遗留跟踪表清零（除合理挂起的 #5/#6/#7）。下一批=F14 完整冒烟。


### 1.21 F14 清单与执行（2026-12-12 小主定：集成验证独立成档「小鯨记忆开发记录7 - 集成验证.md」——全局 CR 清单（原 v4 三维度表）/白盒补红清单（PF14.7 盘点产出）/黑盒清单（F15）全部迁入该文档；本节只留 TDD 侧的过程记录）

> 全局 CR 清单（三维度 68+16+9 逐功能点表）现于集成验证文档 §1；白盒补红清单（P0 13/P1 8/P2 4）现于其 §2。

#### PF14 前置评审 P1~P4 执行记录（原 1.23 节，2026-12-12 小主令合入 1.21；逐批详录=CR 执行.md PF14.5/5b/5c/5d）


> P1 批六项详情、红→绿顺序、后续 P2/P3/P4 拆批全部在 `小鯨记忆开发记录6 - CR 执行.md` **PF14.3 双签处置表（9 项汇总表）+ PF14.5 P1 批执行单**。本节只记结果。
>
> **批复**（2026-12-12 14:49 小主）：六项+顺序 3→1→6→4→5→2 通过，开红。
>
> **收口记录**（2026-12-12 15:00）：六项全绿，12 新用例，全家 221/221 绿，小鯨记忆仓 9ff84c1；详录 CR 执行.md PF14.5（单一归属）。收口三件套：白盒回归✅ 自审✅ 小主过目✅。

**PF14 前置评审 P1~P4 四轮收官总结**（2026-12-12 16:18 全部完成；讨论方案→批复→执行结果逐批详录 CR 执行.md PF14.5/5b/5c/5d）：

| 批 | 主题 | 用例 | 全家回归 | 提交 | 关键产出/发现 |
|---|---|---|---|---|---|
| P1 | V1 补小项打包（水位沉淀档/版本闸门/web 准入/人设卡随包/说话尺回放/dispose） | +12 | 221 绿 | 9ff84c1 | 两路上发现：pwsh5 utf8 BOM 炸 JSON.parse；L3.fromFile 返回形状解构错（测试当场抓） |
| P2 | 台账全套待遇（ledger joins writeGuarded）+traces 细查 | +5 | 226 绿 | 73a119d | ledger 成第五受保护对象（pathOverrides 参数化）；lint 体检 LS5；traces 定案=可再生数据维持裸写（注记回写 docs/12 §8） |
| P3 | L3 旁听接线+切片滚动（observe/2000 条或 1MB/l3-stream） | +8 | 234 绿 | 35c2340 | **真 bug：两套路径口径打架**（pMain vs 壳旧目录表）→mainPath() 唯一权威口径；滚动封存瞬间内容险丢→「新本第一行=本轮这句」零丢失语义 |
| P4 | 墓碑分家+archive 冷宫（deleted-only/恢复/页签） | +12 | 246 绿 | 36fe292 | 删除出口连墓碑从零实现；先冷宫后主库顺序铁律；Lint 第六成员 archiveAudit；红阶段抓装配顺序 bug |

四批合计新用例 37，全程抓真问题 6 处；每批三件套（白盒回归+小鯨自审+小主过目）闭环。**P 系列定位=F14 两轮开工前的地基清理**，此后进入文档修订批→清单 1.21 修正→覆盖缺口盘点→F14 第一轮全局 review。

---

#### 讨论过程记录

##### 十二幕剧本（v1 冒烟剧本+实现拍板点，2026-12-11 讨论原文）


**一、真环境考验（单测测不了的部分）**：①真文件系统全链路（F13 utf8 真 bug 教训：假 fs 掩护型，冒烟一律真实读写）；②真词典全量装载（词频.txt/词典.txt，非迷你版）；③真实文本形状（长中文/emoji/多行/标点混排）；④时间真实流动（注入可推进时钟，跨日衰减/日记换篇/missCheck 跨日提醒全走）。

**二、十二幕剧本**（顺序执行，前幕产物为后幕输入）：
1. 冷启动：空目录→四层初始化、缺省 config/台账
2. 写入：remember 真实文本→l1 落盘+sig+备份池+quota 全生成
3. 检索注入：命中带出/不命中干净/水位/trace
4. 衰减：跨日降温+importance=1 永不衰减
5. 日记：正本+镜像+台账三处齐；同日拒第二篇
6. missCheck：次日首聊补写提醒+一次性
7. 珍珠：pickPearl→写入→台账记账
8. lint：报告落盘+lastReport；水位软提醒
9. 损坏恢复：真砸坏 l1→体检→倒序回退→还原
10. 熔断：连续 2 次恢复失败→只读安全模式
11. 迁移：造旧库→inspect→import→幂等重导
12. 导出还原：export→清空→import replace 逐字节还原→merge 幂等

**三、明确不进 F14（留给 F15/装机实测）**：真 DSH 宿主接线（工具注册/对话注入/设置页 GUI 渲染）、真 LLM 扩词、性能压测。

**四、v1 三个实现拍板点（推荐已给）**：①形态=node:test `tests/smoke.test.js`（复用 rig 基建但 io 全换真 fs，指向临时目录）+一键脚本 `work/scripts/smoke.mjs`（此后每次改动可一键复验）；②expander 注入 stub（同形固定词组——冒烟只验管线通不验词准）；③数据目录=临时目录（真 fs 但不碰真库，真库留给装机实测）。

##### F14 两轮结构 + R3 并入 定调（v3，2026-12-12 小主定调，已批复）


**讨论过程原话留痕**（2026-12-12 12:13~12:36）：
- 小主：「我们现在定义的 F14 工程冒烟主要做的事情，应该包括两项：1. 代码全局 review：结合 3 份定稿的设计文档（需求收集、架构设计、详细设计）对完整代码进行一次全局 review，目的是检查实现对设计的遵从性、完整度、以及代码自身的质量、安全性，通过代码检视发现功能 bug 与质量缺陷 2. 白盒测试：函数级到功能级的测试，对功能实现、边界条件、健壮性的全面度量」。
- 小主论顺序：「正常的工程顺序应该是 先代码 review→白盒测试，因为小的函数级 bug 应该消灭在每一轮自己的 TDD 过程中，不应该在最后集成测试阶段还出现到处开花的问题」——由此点出工程疏漏：「应该在每一轮的编码完成后都要发起一轮 代码 review+白盒测试+三方评审通过，不应该把这个工作留到最后来做。我们当前每一轮有白盒测试，但缺了代码 review 和三方评审（F5、F8、F14 的阶段性评审是另一回事）。但凡工程动作上缺失，后面就要承受代价，这个教训需要记录下来」。
- 小主论冒烟归属：「当时讨论是合并在 F14 的第二轮白盒测试中作为重点场景的，1.21 还记录有」——核实属实（维度2 Line 648）。
- 小主论 R3：「我们现在就是对 R3 进行改造，其实之前做的事情就是 F14 第一轮，现在把文档编辑一下就可以继续」。

**v3 定稿**：
1. **F14=两轮**：第一轮=代码全局 review（输入=docs/10/11/12 三份定稿+完整代码；四维度=遵从性/完整度/质量/安全；产出=发现清单走 CR 规范：P0~P2 分级→双签处置→修复）。第二轮=白盒测试（B1~B12 清单修正→覆盖缺口盘点→补红→全绿回归；重点场景含整机一条龙 12 幕真 fs 冒烟）。
2. **顺序=先 review 后白盒**（集成阶段不该到处开花）；通过标准=发现全销+用例全绿+12 幕通过。
3. **R3 取消独立轮，并入 F14 第一轮**（R3 原职责=冒烟前全量评审，与第一轮同一件事；2.5 里程碑机制中 R3 格改指 F14 第一轮）。验收链更新=R1/R2 白盒 → **F14（全局 review+白盒+12 幕）** → F15 黑盒 → 装机实测。
4. **每轮三件套规矩（新，教训落档）**：自下一批起，每批编码收口=代码 review（小批小主过目/大轮 cc）+白盒回归+三方评审确认；历史 F1~F13 不回溯补审（当时明文权衡「R3 全量兜住」有据可查），由 F14 两轮整体兜住。
5. **方法论立项（docs/14）**：《小鯨工程实践方法论》按 docs 编号顺延立项，v1.0 收官后成文；素材=五件套文档体系/TDD 小循环/CR 六步/PF 前置评审/白盒黑盒两套眼睛/P0~P2 分级/「功能不可用级=P0 等效」/每轮三件套教训/真 fs 抓 mock 盲区等实证教训。落档规矩：方法论含量高的讨论保留完整原话链，提炼版只许另附。

#### 执行记录（2026-12-12 补红第二批 R7~R10 · 260 全绿）

**红→绿过程**（tests/index.test.js R7/R8/R9 + tests/export.test.js E-14/15/16）：

1. **R7（1.54 tagSession 参数面）**：初红因用例误取字段——写入条会话落点=schema `tag` 字段（ctx.sessionName），旁听行才是 `session`；l3 主文件实际为 `l3/main.md`。修正用例后绿。结论：参数面实现本就正确（缺省 'default'、自定义值两处落位）。
2. **R8（1.57 报告读口防穿越）→ 真 P0**：`api.reportIo.read(rel)` 裸口无防护，`reports/../../package.json` 可读库外任意文件（web.js /reports/ 路由已防、reportIo 漏防——同一防线两处只防了一处）。修复：与路由同口径（只收文件名 /^[\w.\-]+$/，仅限 reports/ 目录）。**方法论印证：同一防线多入口必须逐一验，路由层防了不代表裸口防了。**
3. **R9（1.59 报告存在性禁用态）**：补 `lastReportExists` 字段（web.js overview 数据面，readText 实存校验）；用例初打 /state 空手而回（/state 只出 reminders）→ 正确落点 /overview。前端按钮据此禁用。
4. **R10（1.61 importZip 拒收坏包）**：E-14/15/16（无 manifest / 坏 JSON / hash 篡改）直接绿——实现已有完整拒收链，纯补用例锁行为。
5. **新发现 F14-W-1（P2 文档性）**：host.js paths() `l3: l3.json` 系笔误（实际主文件与各层统一 main.md，全库无代码引用此常量、仅 host1 断言与 sp1~sp3 造数路径消费）→ 双签修正常量+同步三处测试；教训：**死常量也会误导读者，测试造数路径暴露了它的真实语义**。

**账本结算**：P0 余 1 条清账（R8 落地）；新发现 1 条（P2 已修）；260/260 全绿（+6 用例：R7/R8/R9/E-14/E-15/E-16）。

### 1.22 F15 黑盒功能测试轮 开章讨论稿（2026-12-11，小主提议新增，待批复）

**定位**：R1/R2+F14 第一轮白盒保「单点实现与设计一致+健壮」；F15 黑盒保「整机功能=需求要的东西」——两套眼睛各查各的盲区。

**纪律（黑盒之所以为黑盒）**：测试代码只允许 import 两样——**docs/10 需求验收线 + 插件公开接口**（index.js 装配出的 api 面，含 makeRememberTool/sessionState/web 路由 handler）。**禁止 import/阅读任何引擎、store、host 内部模块**；断言只对公开行为的可观测结果（返回值/落盘文件内容/web 响应体），不 peek 内部状态。

**用例设计三来源**：
1. **验收线逐条对账表**：docs/10 五条验收线（迁移安全五红线等）每条至少 1 用例，报告里逐条打勾——对不上的验收线=需求漏洞，升级回设计环节；
2. **用户故事线**（大脑视角走完整生命周期）：记一条→聊天想起→隔天衰减→写日记捡珍珠→lint 梳理→迁移旧库→备份→清空→还原；
3. **边界等价类清单**（小主点名「边界条件还没考虑」在此系统补）：空串/null 字段/超长文本（10KB）/纯 emoji/纯标点/同秒连写/跨年日期/夏令时时刻/乱序操作序列（先 export 后 import/未初始化就 lint）/重复调用幂等/并发语义（同步契约）。

**产出**：`F15 对账报告.md`（验收线×用例矩阵+边界清单结果+发现的问题分级 P0~P2 走 CR 规范处置）。

**拍板点**：①F15 在 F14 两轮收官后进行（R3 已并入 F14 第一轮，2026-12-12）；②F15 用例若发现「设计没覆盖的行为」——记需求漏洞清单，小主裁决补设计还是 V2；③F15 通过标准=验收线五条全对账+边界清单无 P0。

### 1.23 F15-D15 存储文件诚实化与可读性（2026-12-19 开章讨论稿，小主已批复动工；实录见本节末）

**定位**：L1 记忆库、L3 旁听的文件扩展名是 `.md`，内容却是挤成一行的 JSON，人没法读。本批把文件名改成与内容一致，并把 L1 改成人能读的多行格式。属于灰度期的数据文件修正，不是功能新增。

**一、出处查证（小主要求：先弄清设计目的和源头，再看怎么改）**

| 文档 | 是否定过 main.md | 说明 |
|---|---|---|
| 记录1 需求收集 | 无 | — |
| 记录2 架构设计 | 仅 2 处 | 都在 L2 日记镜像 `l2/main.md` 的语境里 |
| 记录3 详细设计 | 无 | §5.1 只定了「通用 JSON 外壳」，结构照 fish-memory 的 `{version, policy, purgeEpoch, body}` |

- 代码定义点（2026-12-19 查证时的行号）：`src/store/store-common.js:32`（主文件路径默认 `${root}/${layer}/main.md`）；`src/migrate/export.js:18`、`:160`；`src/host.js:29`。
- **结论**：`main.md` 不是任何一轮设计定下来的，是开发期从 L2 的文件名滑坡过来的。带版本号和策略的外壳有设计依据（解析安全），文件名没有。
- **关联旧案**：F14-W-1（见 1.21 节）曾把 host.js 的 `l3: l3.json` 当笔误改成 `main.md`，当时的口径是「各层统一叫 main.md」。**本节推翻这个口径**：L1、L3 内容是 JSON，应当叫 `.json`；只有 L2 内容是真 markdown，保留 `main.md`。

**二、讨论过程**

1. **小主提问**（2026-12-19 上午，节引）：「我想知道这个mian.md是什么阶段定下来的设计?」「这样设计的目的是什么？」「我认为这样不能接受，毫无可读性而言，就应该是标准的json文件，和原来的fish-memory一样。」
2. 小鯨查证出处（即第一节）。**期间小鯨在方案未定、影响面未评估的情况下提交了 1340844，其中包含「启动时自动改名」的代码。**
3. **小主指正**（原话）：「我们还没定下来修改方案，小鯨怎么就开始修改了？我没说现在开始动手啊，只是让你帮查下设计出处，我们先要弄清楚设计目的和源头，再看怎么修改，而且这个改动对现在的安装会产生什么影响都还没讨论」
4. 小鯨认错，给出两个补救方案（回滚重议 / 保留补议），推荐回滚重议。
5. **小主定方向**（原话）：「修改成json这个方向我认同，现在最重要是评估出来影响，以及后续再新插件上要怎么测试。」
6. 小鯨交影响评估和方案 v1：启动时自动改名、启动时把现有文件重写成多行、导出包新旧名都认。
7. **小主八条意见**（原话）：

   > 1.插件自动改，小主不用动手/升级后立刻生效：启动时直接把现有文件重写成新格式——这点我不赞成，我的意思是插件本身设计就应该是json文件，md是旧设计的残留，不属于插件本身的功能范畴，不应该落入新插件。因此我手动去改一下扩展名才是合适的操作
   > 2.不建议删插件重装，也不要重新导入——新机上只有装机后的测试、修复相关的记忆。我的建议是这样，等所有问题修复了，插件黑盒通过并正常运行了，需要再来一次删除干净重装，并回归一次黑盒。因为后面需要真正在当前电脑上线，所以按实际情况全新安装导入测试是在最后真实上线前必须再做一次的
   > 3.升级前把整个 xiaojing-mem 文件夹复制一份——这是为什么？这个不是插件目录吗，有问题不是可以git直接回滚吗？
   > 4.回滚保护——同1，回滚预案需反向改名就手动操作，然后再回滚
   > 5.双写——严格禁止
   > 6.多行 JSON 与一步到位——你说的没错，我刚才回复说错了，是L1记忆，不是L0人设
   > 7.L3 旁听——这个是不是没生效，~/.dsh/xiaojing-mem/ 下没有 l3 相关的目录（这个L3生效问题暂时搁置到下一步修，等下还要讨论下目录结构的问题），先把当前的L1修好，L3如果也是md格式就也按L1的改一下
   > 8.导出包新旧名都认——这个是指什么导出？新旧名认什么？理论上就按现在最新设计来，不用背历史包袱

8. 小鯨按八条意见修订方案，并查实 L3 未接线。**小主两个追问**（原话）：「1.改名后 l1.json 里还是单行，记下一条记忆时才整体变成多行——这个能在导入时自动转换一下吗？否则导入的记忆完全不可读」「2.L3 一并改名l3.json，但它的格式保持一行一条——l3的内容格式与L1是一样的还是不一样？有没有参考的样子？这个是只给小鲸读还是小主也会读？」
9. 小鯨答复：导入落盘即新格式，无需额外代码；L3 是一行一条的原始对话流水账，与 L1 不同。**小主同意**（原话）：「好的，L3明白了，就是这个意思。」「检索记录改叫 traces.jsonl，以及 L2 日记镜像的 main.md 不动——同意」

**三、定案**

1. **文件名**：L1 记忆库=`l1.json`；L3 旁听=`l3.json`；L2 日记镜像=`l2/main.md`（内容是真 markdown，不动）；检索记录=`traces.jsonl`。
2. **插件不含迁移代码**：删除 1340844 里的启动自动改名。旧文件由小主手动改名。
3. **不做启动时格式重写**：L1 落盘格式改为两空格缩进多行（与 fish-memory 相同）。旧内容在下一次写入时自然变成新格式；从旧插件导入、备份包导入，落盘即新格式。
4. **L3 保持一行一条**：流水账型，靠行数滚动归档，不能拆成缩进。
5. **其他文件**：`ledger.json` 改缩进多行；检索记录改一行一条。
6. **导出包**：按最新设计命名（`l1.json.gz`、`l3.json.gz`、`l2.md.gz`），不兼容旧包。
7. **双写严格禁止。**
8. **回滚预案**：先手动把 `l1.json` 改回 `main.md`，再回滚代码（旧代码只认旧名，否则把库当成空的）；纳入回滚演练。
9. **1340844 不回滚**，在其上删减。
10. **L3 旁听接线搁置**：`observe` 函数已写好并有单测，但全代码没有调用点（与 F15-D10「路由未挂宿主」同类遗漏）。集成验证 S34 的状态由 ✅ 改 ⏳，等目录结构讨论后再接。
11. **净装验收**（小主定）：全部修复完成、黑盒通过并正常运行后，卸载 → 清数据目录 → 重装 → 导入 → 回归一次黑盒。当前电脑正式上线前必做。
12. **数据目录备份**：`~/.dsh/xiaojing-mem` 是数据目录（记忆、日记、人设），不在 git 里，代码回滚救不了它。新机本次是测试数据，可不备份；**正式上线和以后每次升级前必须整目录备份**。

**四、影响评估**

| 风险 | 后果 | 对策 |
|---|---|---|
| 升级时漏了手动改名 | 总览显示 L1 为 0，看起来像失忆；数据没丢，仍在 `main.md` 里 | 先改名再启动；漏了就退出、改名、重启 |
| 代码回滚没做反向改名 | 同上 | 回滚预案第一步就是反向改名 |
| 手动改名后的文件仍是单行 | 暂时不可读，直到下一次写入 | 记一条即整体变多行；净装重导后是干净的新文件 |
| 文件体积变大 | 约为原来的 2~3 倍 | 不用处理：L1 没有按字节的限制；L3 保持行式，1MB 归档线不受影响 |
| 旧备份包不认 | 改名前导出的包无法导入新版 | 新机都是测试包；净装后重新导出 |

**五、用例设计**

| 编号 | 文件 | 锁什么 |
|---|---|---|
| d15a | tests/index.test.js | 插件只认新名，不触碰旧名文件（改写 1340844 的 d15a/d15b：自动改名已删） |
| d15b | tests/store.test.js | L1 落盘为两空格缩进多行，且是规范形式（再格式化一次字节不变） |
| d15c | tests/store.test.js | L1 读写往返恒等：`toFile(fromFile(toFile(x)))` 与 `toFile(x)` 字节一致 |
| d15d | tests/store.test.js | L3 保持行式：行数=条数+1，每行是合法 JSON |
| d15e | tests/store-ledger.test.js | 台账落盘为缩进多行 |
| d15f | tests/index.test.js | 检索记录一行一条；读到旧的单行数组文件按空处理 |
| d15g | tests/export.test.js | 导出包内文件名为新设计 |
| d15h | tests/import-legacy.test.js | 从旧插件导入后，落盘文件是规范多行 |
| d15i | tests/store-common.test.js | `l1.json` 损坏后能从备份恢复，恢复路径仍是 `l1.json`，条数不变 |
| d15j | tests/release.test.js | 发布检查：src 里 `main.md` 只允许出现在 l2 语境 |

**六、新机验证步骤**（批复后并入灰度手册执行单）

1. 退出 DSH → 手动改名（`l1\main.md` → `l1.json`，L3 如存在同改）→ `git pull` → 启动。
2. 总览 L1 条数与升级前一致。
3. 记一条，打开 `l1.json` 确认是缩进多行。
4. 随口问一件旧事，确认能想起。
5. 导出一次，确认包内是新文件名；再导入，条数不变。

**七、收口时同步项**

- 灰度手册执行单：文件名同步；G0 增加改名步骤和上述 5 个验证点；G9-2 回滚演练增加反向改名。
- 记录7 集成验证：S34 改 ⏳；§2.3 相关行的文件名。
- 记录9、记录4、记录6 里的 `main.md`：现行口径改新名，历史记录原字保留并加勘误注。
- 正式仓 docs/10、11、12：文件名与格式口径（1340844 已加勘误注记，收口时核对）。
- 记录10：补 D15 一节（发生了什么 / 根因 / 为什么发生 / 后续怎么避免）。
- 2.4 进度看板：F15 行状态。

**拍板点**：请小主过目第三、五、六节。批复后动工，全绿后给出可上机的提交号。**新机在拿到提交号前不要改名**（现装的 b11dad7 只认 `main.md`）。

**批复**（2026-12-19 14:11，小主原话）：「好的，可以动手的了，完成后记得需要把我们的设计文档，包括 work/docs 和 小鲸记忆/docs 下的相关文档刷新一下」——开工令；文档同步范围明确为 work/docs 与 小鯨记忆/docs 两处。

**八、实录（2026-12-19）**

- **基线**：1340844，315 绿。
- **红**（按第五节用例设计先写）：+11 用例，分布=index.test.js（d15a：旧名盘启动→不改名/不改写旧名文件/不凭空建新名文件，幂等；d15f：traces.jsonl 一行一条/旧 traces.json 不读/坏行跳过好行保序）、store.test.js 与 ledger-guarded.test.js（L1 与台账缩进多行、往返恒等、真 fs 实读）、import-legacy.test.js（d15h：导入落盘=规范多行）、store-common.test.js（d15i：l1.json 损坏走恢复链、写回仍是 l1.json）、export.test.js（E-D15g 包内新名/E-D15g-old 旧格式包拒收）、release.test.js（R-发布 4：src 不得出现 main.md 字面量）。跑红 310 过/16 红，红因逐条核对无误；其中缩进与恢复链三条为防退化锁，实现前即绿（符合预期）。
- **绿**：`store-l1.js`/`store-ledger.js` 的 `toFile` 加两空格缩进；`index.js` 删启动自动改名段（F15-D15 初版的「幂等迁移」被小主否决——插件不含迁移代码）、traces 读写改 jsonl 行式；`export.js` 7 处改走 `MAIN_NAME`/`ENTRY` 两张表+`inspectZip` 旧格式识别。**断言有效性验证**：只改包内名不加识别时 325 过/1 红（旧格式包用例红在 valid 断言）→补识别→**326/326 全绿**。
- **提交**：82fbef0（已推远程，`git ls-remote` 核对一致）；11 个文件，+225/−67。
- **实现期发现**：①F15-D15 初版（1340844）的「旧盘启动自动改名」方向错——小主定案改为手动改名，初版代码与 docs/11 勘误注同步订正；②L3 旁听接线面缺失（`observe` 全 src 无调用点，新机无 l3 目录）——不在本批范围，小主定下一步修（集成验证 S34 改 ⏳，2.4 遗留表入账）。
- **文档同步**（七、收口时同步项执行完毕）：灰度手册执行单 v6（86 项，G0-7~G0-11 改名验证+G9-2 反向改名）/集成验证 S34 ⏳/记录9 处置刷新与记录6 勘误注/记录10 补 D15 与 L3 挂起两节/正式仓 docs/11 勘误注更新、docs/12 §5.1·§5.4·§8.3·§11.8·§13.3 回写/本文件 2.4 看板 F15 行与遗留表。

---

## 2 定稿区

> 按三站对齐：2.1=第一站总览，2.2=第二站进度与粒度，2.3=第三站功能点 A。

### 2.1 第一站：TDD 开发过程总览（1.1+1.4 定稿，2026-12-07）

1. **核心循环**：🔴红（先写会失败的测试）→ 🟢绿（最少实现）→ 🔵重构（绿保护下收拾干净）；一条验收标准=一组测试用例，原料=docs/12 各章验收标准；
2. **开发顺序**：纯函数层（schema/lexicon/decay 公式，零 IO 最好测）→ 存储基座（store-common，内存 mock fs）→ 四引擎（write→recall→distill）→ 壳与宿主层（假 ctx 契约测试，真环境冒烟收尾）；骨架线先行提案否决（小主 m03249），按水平顺序+RoadMap 执行；
3. **实现 RoadMap**：F1~F14 功能点清单（见 1.1 §6 表格，编号=开发顺序，来源=docs/12 章节，欠条登记在状态列）——防缺失的总清单，收官对照验收线五条+清单全绿销账；
4. **测试框架与组织**：node:test（零依赖，正式定案）；tests/ 与源码一一对应；内存版 host.js mock，单测不碰真磁盘；`node --test tests/` 全量回归；
5. **覆盖率**：V1 不追数字，只追「每条验收标准至少一个测试盯着」，覆盖率是副产品。

### 2.2 第二站：进度跟随与粒度（1.2 定稿，小主拍板 2026-12-07）

1. **功能点小循环**（TDD 的单位=功能点）：①定功能点（写清范围边界）→ ②用例设计 → **小主评审对齐**（红之前的正式关卡）→ ③写用例确认红 → ④写实现跑绿 → ⑤验证+重构 → 功能点收口 → 下一个；
2. **粒度**（小主定）：功能点级——一个功能点一批用例，测试描述写行为不写函数名，不做函数级全覆盖；例外仅核心算法纯函数（像度/衰减/打分公式）允许函数级边界用例，并入所属功能点批次；粒度拿不准的动工前单独对齐。

### 2.3 第三站：第一个功能点 A = schema+normalize（1.2/1.3 定稿，小主拍板 2026-12-07）

1. **拍板**：第一个功能点选 A（核心数据结构先行，给全家立数据契约）；RoadMap 编号 F1。
2. **范围**：schema.js（17 字段表常量/makeShell 外壳）+ normalize 六补齐 + toIso + 非法输入抛错（{layer,op,cause} 风格）；store/写入流水不在本功能点。
3. **用例设计 8 条已对齐**：全参数 golden 快照 / 最简参数默认值 / clamp 三连 / emotion=null 但 emotionSource=self / id 格式 m+36 进制+随机 3 位且唯一 / 时间戳 UTC ISO 定长 / 补记场景（显式 validFrom 过去→尊重、recordedAt=now）/ 非法输入四连。
4. **factKey 机械校验（小主拍板①）**：只查形——非空+点不超过一个；语义质量（键里不许带值）靠工具 description 引导，代码不拦语义。

### 2.4 进度看板

| 功能点 | 状态 | 下一动作 |
|---|---|---|
| F1 schema+normalize | ✅ 收口（红→绿→字段数订正，提交 c98a496 已推送） | 无 |
| F2 lexicon | ✅ 收口（红→绿 8/8，F1 回归 14/14，提交 ad02e7e 已推送，2026-12-08） | 无 |
| F3 decay | ✅ 收口（红→绿 11/11，回归 22/22，提交 440f19e 已推送，2026-12-08） | 无 |
| F4 store 六文件 | ✅ 收口（红→绿 13/13，回归 33/33；含 F6 台账并入与遗留 #4 拍板，2026-12-08） | 无 |
| F6 store-ledger 台账 | ✅ **并入 F4 收口**（不单独开循环：台账本质也是格式转换，与 l0~l3/config 同批红绿；代码 src/store/store-ledger.js，测试 store.test.js 用例 11/11b；R1.8 F-09 补类型校验） | 读改写事务用例挂 F8/F9（见下方遗留跟踪） |
| F5 store-common 安全基座 | ✅ 收口（红→绿 12/12，全家回归 58 绿；判定表/恢复链/熔断/重试全落地，2026-12-08，e337207） | **R1 三方评审待启动（首个评审点）** |
| F7 write 写入引擎 | ✅ 红→绿（13/13，全家回归 90 绿，2026-12-10） | 小主过目定稿 → CR |
| F8 recall 检索注入引擎 | ✅ 红→绿（16/16，全家回归 106 绿，2026-12-10；疑点 U 词像度公共化→lexicon.js 导出 similarity/lengthRatio，write 改引 13/13 回归不破） | 小主过目定稿 → CR（随 R2） |
| D1 目录重排（对齐 docs/11 §6 第六站） | ✅ 2026-12-10 小主提出 CR 前自修：index.js→包根（奠基石）；write/recall/decay/lexicon+词频/词典→src/engine/（词典跟 lexicon 同目录 R1.8 F-03）；store/ 已对齐；schema.js 留 src 根=中立语言层；全家回归 106 绿零破坏 | docs/11 §2/§6 投影已同步（补 schema.js/store-config.js 行，计数 18→20）。**加注（2026-12-12 PF14.2 核签发现）**：当时只同步了详设视角的 docs/11 §6，未发现 work/docs 讨论版架构与需求笔误仍残留 lib/、resources/词频.txt、18 文件计数等旧文——过期文档曾致 cc 评审误报（B-04），已由文档修订批（E-01~E-18 共 45+ 处，2026-12-12）全量刷新归位 |
| F13 迁移桥+导出导入 | ✅ 红→绿（12+12=24，全家回归 124 绿，2026-12-11，0fe5a9e+3ab87b4；实录见 1.13；五发现回写 §12、两发现回写 §13.3、V2 台账 #15 入账、**抓到 store-common 真 bug** readFileSync 缺 utf8——真 fs 下 memSig 恒 null+L0 恒 corrupt，已修） | R3 全量评审兜住（本批不设单点） |
| F9 distill 第四关 | ✅ 红→绿（14+12=26，全家回归 150 绿，2026-12-11，1c1dea7+9d14c05；实录见 1.14；五疑点小主全按推荐拍板；lint7 弱提案语义；引擎四关卡全完工） | R3 全量评审兜住（本批不设单点） |
| F10 host.js | ✅ 红→绿（8，全家回归 159 绿，2026-12-11，e669ccc；实录见 1.15；同步原子写作废 promise 化；lexicon/import-legacy 收口） | R3 全量评审兜住（本批不设单点） |
| F11 壳 index.js 组装 | ✅ 收案（红→绿 182 绿 + 收案批 #16 双写落地+missCheck 接线 190 绿，2026-12-11，b21fe4b+8941ec7+ef30797；实录见 1.16~1.17；lint 第五成员日记清点入列；sessionState() 落地） | R3 全量评审兜住（本批不设单点） |
| F12 设置页 | ✅ 红→绿（web 10+client 4=14，全家 15 文件 204 绿，2026-12-11，7902984；实录见 1.18~1.19；web.js 九路由只读状态+转发动作；import-legacy 空目录=失败定案） | R3 全量评审兜住（本批不设单点） |
| F14 单点功能最后把关（两轮） | ✅ 完工（2026-12-13）：R1 全量 review 闭环（A 86e728d/B ec4557c/C 5439117+双仓）+ R2 白盒四件收官（补红 25 清账/覆盖率基线/核对表 50+1/十二幕 12/12）+ D01~D03 全销，291/291 绿 | 已关（实录=集成验证.md §2/§4） |
| P1 批（PF14 #V1 补六小项） | ✅ 红→绿（12 新用例，全家 221 绿，2026-12-12，9ff84c1；执行单=CR 执行.md PF14.5） | ✅ 收口三件套小主已过目（2026-12-12） |
| P2 批（C-13 台账全套待遇） | ✅ 红→绿（+5 用例，全家 226 绿，2026-12-12，73a119d；ledger joins writeGuarded=pathOverrides/第五保护对象/lint LS5；执行单=CR 执行.md PF14.5b） | ✅ 三疑点小主全批（2026-12-12 15:19） |
| P3 批（L-01 L3 旁听接线+切片滚动） | ✅ 红→绿（8 新用例，全家 234 绿，2026-12-12，35c2340；observe 入口+2000 条/1MB 先到先滚→l3/stream/l3.00N.jsonl+l3Stats+web 真条数；执行单=CR 执行.md PF14.5c） | 红阶段抓真 bug：两套路径口径打架（store-common pMain `l3/main.md` vs 壳旧目录表 `l3/l3.json`）→mainPath() 定为唯一权威口径；滚动封存瞬间本轮内容险丢失→红测试逼出「新本第一行=本轮这句」零丢失语义 |
| P4 批（L-02 墓碑分家+archive 隔离区） | ✅ 红→绿（12 新用例+client 页签，全家 17 文件 246 绿，2026-12-12，36fe292；执行单=CR 执行.md PF14.5d；删除出口连墓碑从零实现；先冷宫后主库顺序铁律；Lint 第六成员 archiveAudit） | ✅ 四疑点全批；**PF14 前置评审 P1~P4 收官** |
| F15 黑盒功能测试轮（真实运行环境=隔离装机） | 🔜 进行中（2026-12-14 边界修正：四层对账表 3.1~3.4 已落集成验证 §3+装机前置①分发调研②隔离装机完成——门边仪式 2026-12-15+人设单源 2026-12-16；③装机版冒烟 2026-12-18 起实跑：cc 黑盒评审 25 条→执行单 v5，装机实跑抓 D11~D15 五缺陷并修复（工具入口/tagSession 形态/载荷正文提取/数值宽容与回执 schema/存储文件诚实化），82fbef0 326 绿，执行单升 v6=86 项；④核签待跑；执行手册=灰度上线.md §2.3a；原 1.22 讨论稿由集成验证 §3 取代） | ③改名验证 G0-7~G0-11 → 全单跑完 → ④核签 → F15 关门 → 迁移里程碑 |

**遗留跟踪**（2026-12-10 小主定：遗留事物计入进度看板，记下来就不怕丢。源头清单=docs/12 §15.1，此处只列**工程开发期挂起的**，随状态更新）：

| 事项 | 来源 | 挂靠点 | 状态 |
|---|---|---|---|
| 台账/L1 读-改-写并发互斥用例 | F2-05 留档（CR 执行.md:440 + store-ledger.js 头注） | L1 批落定：单线程同步架构无真实交错窗口 → **mut1 存证用例**（await 期间他方写入不丢，import-legacy.test.js）锁「写回前重新读库」语义；写队列留 V2/#7 | ✅ 存证闭环（2026-12-11 L1 批） |
| ledger 数组元素级校验 | F2-05（P2） | store-ledger.js LEDGER_ELEMENTS 三形状守卫，坏元素丢弃不株连（ledger-e1~e4 四用例） | ✅ 闭环（2026-12-11 L1 批，7c817b9） |
| 遗留 #2 emotion 自评口径 | docs/12 §7.4 | F7 落地（工具 description 三档表） | ✅ |
| 遗留 #4 台账独立 store-ledger.js | docs/12 §15.1 | F4 落地（格式层） | ✅（元素级校验 L1 批补齐） |
| 遗留 #5 L0 上半区逐字节写入保护 | docs/12 §15.1 | 分隔标记防错位已落地（F4 + R1.8 F-08）；逐字节保护待 persona 功能点 | 🟡 部分（合理挂起，V1.5） |
| 遗留 #1 hostdeps 盘点 | docs/12 §15.1 | 盘点表落 docs/12 §3.1-4：能力面×五道防线五条全 ✓ 无缺口 | ✅ 闭环（2026-12-11 L1 批） |
| 遗留 #3 设置页 vs 会话参数分工 | docs/12 §15.1 | web.js 核查零写入路由——设置页=维护动作、写入=大脑工具，分工线自然成形 | ✅ 结项（2026-12-11 L1 批） |
| 遗留 #8 打开所在目录宿主能力 | docs/12 §15.1 | 定案：宿主无 shell.openPath 类 API → 按钮禁用态+提示，V1.5 接 | ✅ 结项（2026-12-11 L1 批） |
| 遗留 #6 A1~A9 逐条分流 | docs/12 §15.1 | ✅ 闭环（2026-12-14 F15 §3.3 逐条核对：结构性消灭 3/修复 3/接线面 4 挂装机；docs/12 §15.1 同日销案） | ✅ 闭环 |
| 遗留 #7 并发写场景观察 | docs/12 §15.1 | 设计过程随时回看；mut1 已锁唯一风险窗口 | ⚪ V2 观察项 |
| L3 旁听未接会话消息流 | 装机实跑 2026-12-19（小主发现新机无 l3 目录） | `observe`/`l3Stats` 已实现有单测，apply 装配段无调用点；集成验证 S34 改 ⏳；开发记录10 有专节 | 🔴 待修（小主定：L1 修好后下一步修，目录结构问题一并讨论） |

### 2.5 里程碑三方评审机制（2026-12-08 小主提议，定稿；同日 R1~R3 独立性审视后微调）
- **机制**：TDD 循环外、里程碑卡点上引入第三方 agent（claude code 强模型）代码 review——效率高于人工逐行，且给小鯨「喘口气」；评审意见**过小鯨这道门**：逐条读、表态采纳与否、双签落档——外部眼睛是顾问不是裁判，不取代实现方责任。
- **触发点（2026-12-08 按功能独立性审视后定稿）**：
  1. **R1=F5 store-common 完成时**——纯安全基座，上游只有已收口的 F4，下游引擎未接：全工程唯一一次「评审安全机制零波及业务代码」的窗口（安全关键：memSig/备份/判定表/恢复链/熔断）；
  2. **R2=F7+F8 完成时读写两路径联审**（原 F8 单点，微扩）——recall 最复杂决策面无争议；但 write（写路径核心）恰卡在 R1/R2 之间没人盯，风险点=配额记账+dedupe 同源重构；联审让外部眼睛对着完整数据流（写入→存储→召回→注入）看，同一场评审不增加次数；
  3. **R3 已并入 F14 第一轮（2026-12-12 小主拍板改造）**——原「冒烟前全量评审」职责由 F14 第一轮代码全局 review 承接；F9 distill（代码薄、模板化复用 writeGuarded+台账）与 F13 迁移导出（复用 R1 已审组件）不设单点，F14 两轮整体兜住。
- **评审输入**：docs/12 对应章节 + 源码 + 测试；评审维度=验收线五条符合性 + 设计点一致性 + 边界/安全盲区。
- **工程理念（小主金句，m03486）**：「基础活动做扎实（讨论与编码过程），标准动作做标准（评审、review 等关键环节）」——review 是标准动作，宁缺勿滥但不可缺失，milestone 卡点防碎片化。
- **执行载体（开放项）**：首选 claude code 外部 agent；若 DSH 本身多 agent 能力支持不同 agent 配置不同模型，可改用 DSH 原生——到 F5 里程碑前调研定。
- 台账联动：V2 台账 #12 屏保自动化维护调度器（小主同日构想，心跳插件后 V1.5）→ docs/11 §7.2。


> ⚠ 勘误（2026-12-16）：本文 L0 合体上限旧表述 2000 字已由灰度·人设单源定案调整为 **≤4000 字**（插件版全文 2923 直进+预留余量，小主拍板 B 方案单源化）；文中 2000 字样为历史原字保留。现行口径见 docs/10/11/12 与集成验证.md。

> ⚠ 勘误（2026-12-19，F15-D15）：本文历史实录中的 `l1/main.md`、`l3/main.md`（JSON 内容）与 `traces.json` 为开发期命名滑坡的历史原字，保留不改；现行口径：**l1/l1.json、l3/l3.json（两空格缩进多行）、l2/main.md（日记镜像，不变）、traces.jsonl（一行一条）**，导出包内名 l1.json.gz、l3.json.gz；插件不含自动改名迁移（旧盘小主手动改名）。现行设计见 docs/12 §5.1/§5.4/§13，定案与实录见 1.23。
