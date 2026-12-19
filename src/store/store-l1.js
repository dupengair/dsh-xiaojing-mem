// store/store-l1.js —— L1 记忆主库格式转换（纯格式零 IO；读写安全归 store-common.writeGuarded）
// 依据：docs/12 §5.1 通用外壳 + 定案 G：body={memories:[…]}
import { makeShell } from '../schema.js';

function fail(cause) {
  const err = new Error(`l1 fromFile 失败：${cause}`);
  err.cause = { layer: 'l1', op: 'fromFile', cause };
  throw err;
}

/** memories 数组 + policy 快照 → 外壳 JSON 字符串（F15-D15：两空格缩进多行——人能直接读的规范形式） */
export function toFile(memories, policy = {}) {
  return JSON.stringify({ ...makeShell({ policy }), body: { memories } }, null, 2);
}

/** 外壳 JSON 字符串 → memories 数组（结构校验） */
export function fromFile(text) {
  let shell;
  try {
    shell = JSON.parse(text);
  } catch {
    fail('不是合法 JSON');
  }
  if (shell.version === undefined) fail('缺 version');
  if (!Array.isArray(shell?.body?.memories)) fail('body.memories 不是数组');
  return shell.body.memories;
}
