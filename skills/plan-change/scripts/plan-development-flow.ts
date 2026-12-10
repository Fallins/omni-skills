import { computeStages } from './plan-graph.ts';
import { FLOW_TIPS, renderBatchFlow, type FlowGroup, type FlowWork } from './plan-batch-flow.ts';
import { diagramHelp, escapeUi } from './plan-ui.ts';

/** 開發計畫的分批流程圖：和工作總覽共用 plan-batch-flow 的版面，卡片不顯示星級。 */
export function batchFlow(works: FlowWork[], print = false, groups: FlowGroup[] = []) {
  const tips = groups.length ? [...FLOW_TIPS, '上方「檢視」可切到某個里程碑或某場 Demo，只留下它涵蓋的工作卡；固定一張卡時，它在其他組的前置與後續卡也會顯示。'] : FLOW_TIPS;
  const guide = diagramHelp('brief-flow-help', '<ul>' + tips.map((t) => '<li>' + escapeUi(t) + '</li>').join('') + '</ul>');
  return {
    count: new Set(computeStages(works).values()).size,
    help: guide.trigger + guide.content,
    html: renderBatchFlow(works, { id: 'brief-task-flow', stars: false, print, groups }),
  };
}
