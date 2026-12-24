// src/engine/distill.js —— 第四关门面：只做组装与导出（docs/12 §10.1）
// 混合制铁律：触发与保险=代码，内容与挑选=大脑
// 四子模块：engine/distill/{goodnight,diary,pearl,lint,missCheck}.js（lint/missCheck F9-B 批接入）
import { createGoodnightSignal } from './distill/goodnight.js';
import { createDiary } from './distill/diary.js';
import { createPearl } from './distill/pearl.js';
import { createMissCheck } from './distill/missCheck.js';
import { createLint } from './distill/lint.js';

/**
 * createDistill(deps) —— 依赖全注入（writeGuarded/台账读写/addMemory/nowClock/getMemories/
 * lexicon/checkIntegrity/freezeLayer/saveReport）。四成员逻辑彼此独立，门面只组装导出。
 */
export function createDistill(deps) {
  const onGoodnightSignal = createGoodnightSignal(deps);
  const diary = createDiary(deps);
  const pearl = createPearl(deps);
  const onNewDayCheck = createMissCheck(deps);
  const runLint = createLint(deps);
  const makeDiaryTool = () => {
    // F15-D11：execute/handler 同一函数（宿主约定 execute，旧约定 handler），render 顶层+output 双放
    const run = async (args) => diary(args);
    const renderFn = (_args, value) => {
      if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.reason || '日记没写成') }];
      return [{ type: 'text', text: '✓ 日记写好了' + (value && value.file ? '（' + value.file + '）' : '') + '——珍珠时间到啦：从日记里挑 1~3 条最有分量的话，用 pearl 工具捡进长期记忆' }];
    };
    return {
      name: 'write_diary',
      description: '写今晚的日记（晚安流程，先与小主确认今晚记哪段再动笔）',
      parameters: {
        content: { type: 'string', required: true, description: '日记正文，格式自由' },
        mood: { type: 'string', description: '心情一句话，可选拼进正文' },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ok: { type: 'boolean' }, file: { type: 'string' }, mirror: { type: 'boolean' }, reason: { type: 'string' } },
        },
        render: renderFn,
      },
      render: renderFn,
      execute: run,
      handler: run,
    };
  };
  const makePearlTool = () => {
    // F15-D11：同 diary，双入口+双 render
    const run = async (args) => pearl({ contents: args.contents });
    const renderFn = (_args, value) => {
      if (value && value.ok === false) return [{ type: 'text', text: '✗ ' + String(value.reason || '珍珠没捡成') }];
      return [{ type: 'text', text: '✓ 捡了 ' + String((value && value.count) ?? '?') + ' 颗珍珠进长期记忆' }];
    };
    return {
      name: 'pearl',
      description: '捡珍珠——从今晚日记里挑 1~3 条最有分量的话，沉淀为长期记忆（前置：今晚已写日记；内容由你自己从日记里挑拣）。',
      parameters: {
        contents: { type: 'array', required: true, description: '珍珠内容数组（1~3 条），每条一句话', items: { type: 'string' } },
      },
      output: {
        schema: {
          type: 'object',
          additionalProperties: false,
          properties: { ok: { type: 'boolean' }, reason: { type: 'string' }, count: { type: 'number' }, ids: { type: 'array' }, message: { type: 'string' }, diaryFile: { type: 'string' } }, // R11-F3：补 diaryFile（pearl.js:40 实际携带）
        },
        render: renderFn,
      },
      render: renderFn,
      execute: run,
      handler: run,
    };
  };
  return { onGoodnightSignal, diary, pearl, onNewDayCheck, runLint, makeDiaryTool, makePearlTool };
}

export { createGoodnightSignal, createDiary, createPearl, createMissCheck, createLint };
