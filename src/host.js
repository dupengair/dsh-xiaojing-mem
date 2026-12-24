// src/host.js —— F10：路径总管 + fs 同步包装 + 错误统一包装（docs/12 §3）
// 口径修订（小主拍板 2026-12-11）：同步原子写（全链路一致，fish-memory 同款）——原稿「promise 化」作废。
// 分工：host 管「怎么安全地碰文件」；store-common 管「什么时候备份/校验/恢复」（自身注入 fs，
// 由壳把本模块的真 fs 传进去）；引擎/迁移不许裸 import node:fs（tests/host.test.js 用例 6 grep 兜底）。
import * as fs from 'node:fs';
import { join, dirname } from 'node:path';

/** 包一层带上下文标签的错误：{ layer, op, cause } —— 上层判定损坏/熔断不用猜错从哪来 */
function wrap(op, layer, e) {
  const err = new Error(`host ${op} 失败：${e.message}`);
  err.layer = layer;
  err.op = op;
  err.cause = e;
  return err;
}

/**
 * createHost({ root }) —— root 注入制：测试传 tmp 目录，生产由壳传 DATA_DIR。
 * 全同步；写永远 tmp+rename 原子落盘。
 */
export function createHost({ root }) {
  /** paths() —— 路径总管：全家路径常量集中此一处（改目录布局只动这里） */
  const paths = () => {
    // F15-D19（2026-12-20 小主定）：磁盘目录=层+语义混合名；与 store-common DIR_OF 同口径（改布局两处同步）
    const D = { l0: 'l0_persona', l1: 'l1_memory', l2: 'l2_diary', l3: 'l3_session' };
    const p = {
      DATA_DIR: root,
      l0: `${root}/${D.l0}/l0.md`,
      l1: `${root}/${D.l1}/l1.json`,
      l2: `${root}/${D.l2}/main.md`, // 日记镜像（真 markdown，名实相符）
      l3: `${root}/${D.l3}/l3.json`, // F15-D15：l1/l3 主文件=JSON 外壳 *.json（原「各层统一 main.md」为开发期命名滑坡，文档性字段已同步；实际读写走 store-common pMain）
      ledger: `${root}/ledger/ledger.json`, // F15-D19：台账收 ledger/ 目录（五件套归队）
      config: `${root}/config.json`,
      personaSource: `${root}/${D.l0}/persona.source.md`,
      persona: `${root}/l0_persona/l0.md`, // F15-D35：注入产物（自动生成缓存），源=同目录 persona.source.md
      reports: `${root}/reports`,
      snapshot: `${root}/snapshot`, // F15-D34：purge 留底快照目录（archive/ 已废——软删原地保留，物理删前快照进这里）
      loop: (l) => `${root}/${D[l] ?? l}/loop`,
      daily: (l) => `${root}/${D[l] ?? l}/daily`,
      quar: (l) => `${root}/${D[l] ?? l}/quar`,
      sig: (l) => `${root}/${D[l] ?? l}/${l}.sig`,
    };
    return p;
  };
  // 原生 fs api（供 store-common/exporter 等注入制模块使用——它们不许自己 import node:fs）
  const fsApi = {
    existsSync: (p) => fs.existsSync(p),
    readFileSync: (p, enc) => (enc ? fs.readFileSync(p, enc) : fs.readFileSync(p)),
    writeFileSync: (p, data) => fs.writeFileSync(p, data),
    renameSync: (a, b) => fs.renameSync(a, b),
    unlinkSync: (p) => fs.unlinkSync(p),
    mkdirSync: (d, o) => fs.mkdirSync(d, o),
    readdirSync: (d) => fs.readdirSync(d),
    copyFileSync: (a, b) => fs.copyFileSync(a, b), // F15-D34：snapshotLayer 整层快照用
    rmSync: (p, o) => fs.rmSync(p, o), // F15-D34：pruneSnapshots 滚动修剪用
  };
  return {
    fs: fsApi,
    paths,
    /** 读文本；ENOENT → null（「没写过」不算错），其余异常带标签抛出 */
    readText(p, layer = 'fs') {
      try {
        return fs.readFileSync(p, 'utf8');
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw wrap('read', layer, e);
      }
    },
    /** 原子写：先写 <p>.tmp 再改名（半截文件永不出现）；写前 ensureDir 兜底 */
    writeTextAtomic(p, content, layer = 'fs') {
      try {
        fs.mkdirSync(dirname(p), { recursive: true });
        fs.writeFileSync(`${p}.tmp`, content);
        fs.renameSync(`${p}.tmp`, p);
      } catch (e) {
        try { fs.unlinkSync(`${p}.tmp`); } catch { /* tmp 都没建成 */ }
        throw wrap('write', layer, e);
      }
    },
    exists(p) {
      return fs.existsSync(p);
    },
    mkdirp(d) {
      fs.mkdirSync(d, { recursive: true });
    },
    rename(a, b) {
      try {
        fs.renameSync(a, b);
      } catch (e) {
        throw wrap('rename', 'fs', e);
      }
    },
    remove(p) {
      try {
        fs.rmSync(p, { recursive: true, force: true });
      } catch (e) {
        throw wrap('remove', 'fs', e);
      }
    },
    readdir(d) {
      try {
        return fs.readdirSync(d);
      } catch (e) {
        if (e.code === 'ENOENT') return [];
        throw wrap('readdir', 'fs', e);
      }
    },
  };
}

export default createHost;
