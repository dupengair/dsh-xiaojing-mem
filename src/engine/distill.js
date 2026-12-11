// src/engine/distill.js —— 第四关门面：只做组装与导出（docs/12 §10.1）
// 混合制铁律：触发与保险=代码，内容与挑选=大脑
// 四子模块：engine/distill/{goodnight,diary,pearl,lint,missCheck}.js（lint/missCheck F9-B 批接入）
import { createGoodnightSignal } from './distill/goodnight.js';
import { createDiary } from './distill/diary.js';
import { createPearl } from './distill/pearl.js';

/**
 * createDistill(deps) —— 依赖全注入（writeGuarded/台账读写/addMemory/nowClock）
 * 返回四成员 + makeDiaryTool（工具化 diary，壳层注册用）
 */
export function createDistill(deps) {
  const onGoodnightSignal = createGoodnightSignal(deps);
  const diary = createDiary(deps);
  const pearl = createPearl(deps);
  const makeDiaryTool = () => ({
    name: 'write_diary',
    description: '写今晚的日记（晚安流程，先与小主确认今晚记哪段再动笔）',
    parameters: { content: 'string（日记正文，格式自由）', mood: 'string?（心情一句话，可选拼进正文）' },
    handler: async (args) => diary(args),
  });
  return { onGoodnightSignal, diary, pearl, makeDiaryTool };
}

export { createGoodnightSignal, createDiary, createPearl };
