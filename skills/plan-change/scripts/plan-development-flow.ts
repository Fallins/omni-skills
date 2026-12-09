import { computeStages, GRAPH_TIPS, renderGraphSvg, type GraphNode } from './plan-graph.ts';
import { diagramHelp, escapeUi } from './plan-ui.ts';

export function batchFlow(works: GraphNode[]) {
  const guide=diagramHelp('brief-flow-help','<ul>'+GRAPH_TIPS.map(t=>'<li>'+escapeUi(t)+'</li>').join('')+'</ul>');
  return {
    count: new Set(computeStages(works).values()).size,
    help: guide.trigger+guide.content,
    html: renderGraphSvg(works, 'development'),
  };
}
