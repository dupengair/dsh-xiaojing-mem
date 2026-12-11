// tests/client.test.js —— F12 前端设置页静态结构冒烟（1.18 定案②：不做前端逻辑单测）
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'client.js'), 'utf8');

test('c1: 五分区齐备（总览/Lint/人设/备份/迁移）', () => {
  for (const sec of ['总览', 'Lint', '人设', '备份', '迁移']) assert.ok(src.includes(sec), sec);
});
test('c2: 死规矩 —— 无记忆列表展示页（V1 砍掉的三条之一）', () => {
  assert.ok(!src.includes('mem-list'), '不许有记忆列表元素');
  assert.ok(!src.includes('/memories'), '不许拉取记忆清单数据');
});
test('c3: 导入界面带「融合不删除」说明', () => {
  assert.ok(src.includes('融合不删除'));
});
test('c4: 常驻显示最近报告 + 打开所在目录按钮（§4.3）', () => {
  assert.ok(src.includes('最近报告') && src.includes('打开所在目录'));
});
