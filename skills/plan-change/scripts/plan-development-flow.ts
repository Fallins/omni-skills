import { computeStages, renderGraphSvg, type GraphNode } from './plan-graph.ts';
import { dialog, escapeUi, diagramHelp } from './plan-ui.ts';

export function batchFlow(works: (GraphNode & { summary: string })[]) {
  const guide = diagramHelp(
    'brief-flow-help',
    '<p>同一批可並行開工。依批次由左至右讀，換排後接續下一批。同批內由上往下讀。</p><p>實線表示開工前要等，點線表示只等部分交付。移到任務或用鍵盤聚焦可看串接時才需要的虛線。</p><p>點方塊開工作卡。空間較小時，點方塊可先讀完整摘要，再開工作卡。</p>',
  );
  const help = guide.trigger + guide.content;
  const stages = new Set(computeStages(works).values());
  const notes = works.map((w) => {
    const deps = works.flatMap((to) =>
      to.dependsOn
        .filter((d) => d.id === w.id || to.id === w.id)
        .map(
          (d) =>
            '<li>' +
            escapeUi(
              d.id +
                ' → ' +
                to.id +
                ' · ' +
                (d.later ? '串接時使用' : d.part ? '開工前先取得部分交付' : '開工前須完成') +
                (d.note ? ' · ' + d.note : ''),
            ) +
            '</li>',
        ),
    );
    return dialog(
      'brief-note-' + w.id,
      escapeUi(w.id + ' ' + w.name),
      '<p>' +
        escapeUi(w.summary) +
        '</p>' +
        (deps.length ? '<b>相依交付（' + deps.length + ' 筆）</b><ul>' + deps.join('') + '</ul>' : '<p>無工作卡相依</p>') +
        '<a href="#' +
        escapeUi(w.id) +
        '">開啟工作卡 →</a>',
    );
  });
  return {
    count: stages.size,
    help,
    html: renderGraphSvg(works, { summaries: new Map(works.map((w) => [w.id, w.summary])) }) + notes.join(''),
  };
}

// The source diagram owns the order, nodes, visual style, dependency semantics and pointer interactions.
// Adapt only geometry and the second line to the space available in the proposal.
export function bindBriefFlow() {
  const wrap = document.querySelector<HTMLElement>('#brief-task-flow');
  if (!wrap) return;
  const svg = wrap.querySelector<SVGSVGElement>('svg.dag')!;
  const ns = 'http://www.w3.org/2000/svg';
  const items = Array.from(svg.querySelectorAll<SVGAElement>('.nodes .n'));
  const stages = Array.from(svg.querySelectorAll<SVGTextElement>(':scope > .stage')).map((label) => ({
    label,
    nodes: items
      .filter((n) => n.dataset.stage === label.dataset.stage)
      .sort((a, b) => Number(a.dataset.row) - Number(b.dataset.row)),
  }));
  const byId = new Map(items.map((n) => [n.dataset.id!, n]));
  const edges = Array.from(svg.querySelectorAll<SVGGElement>('.eg')).map((edge) => {
    const get = (prefix: string) =>
      Array.from(edge.classList)
        .find((k) => k.startsWith(prefix))!
        .slice(prefix.length);
    const key = Array.from(edge.classList).find((k) => k.startsWith('k-'))!;
    return {
      edge,
      from: byId.get(get('from-'))!,
      to: byId.get(get('to-'))!,
      labels: Array.from(svg.querySelectorAll<SVGTextElement>('.lbl.' + CSS.escape(key))),
    };
  });
  const ctx = document.createElement('canvas').getContext('2d')!;
  const font = (selector: string) => {
    const s = getComputedStyle(svg.querySelector(selector)!);
    return s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily;
  };
  const attr = (element: Element, values: Record<string, number | string>) => {
    for (const [key, value] of Object.entries(values)) element.setAttribute(key, String(value));
  };
  function lines(text: string, width: number, font: string) {
    ctx.font = font;
    const result: string[] = [];
    let line = '';
    for (const token of text.match(/[A-Za-z0-9_./-]+|\s+|[^\s]/gu) ?? []) {
      if (line && ctx.measureText(line + token).width > width) {
        result.push(line.trimEnd());
        line = '';
      }
      if (!line && !token.trim()) continue;
      for (const c of token) {
        if (line && ctx.measureText(line + c).width > width) {
          result.push(line);
          line = '';
        }
        line += c;
      }
    }
    if (line) result.push(line.trimEnd());
    // Keep closing punctuation with its preceding character when wrapping CJK prose.
    for (let i = 1; i < result.length; i++) {
      if (!/^[。，、；：！？）》」』]/u.test(result[i])) continue;
      const previous = Array.from(result[i - 1]),
        last = previous.pop();
      if (last && previous.length && ctx.measureText(last + result[i]).width <= width) {
        result[i - 1] = previous.join('');
        result[i] = last + result[i];
      }
    }
    return result;
  }
  function placeText(text: SVGTextElement, rows: string[], x: number, y: number, leading = 15) {
    text.removeAttribute('x');
    text.removeAttribute('y');
    text.replaceChildren(
      ...rows.map((line, i) => {
        const t = document.createElementNS(ns, 'tspan');
        attr(t, { x, y: y + i * leading });
        t.textContent = line;
        return t;
      }),
    );
  }
  let compact = false,
    lastWidth = 0,
    lastHeight = 0;
  function layout() {
    const width = Math.floor(svg.getBoundingClientRect().width),
      budget = window.innerHeight - 32;
    if (width < 32 || (width === lastWidth && budget === lastHeight)) return;
    lastWidth = width;
    lastHeight = budget;
    const titleFont = font('.name'),
      metaFont = font('.meta'),
      summaryFont = font('.brief-desc');
    const maxRows = Math.max(...stages.map((s) => s.nodes.length));
    function candidate(limit: number, short: boolean, tight = false, inlineStage = false) {
      const gap = short ? 10 : 28,
        inset = short ? 3 : 11,
        right = short ? 8 : 22;
      const capacity = Math.max(1, Math.floor((width - inset - right + gap) / ((short ? 92 : 150) + gap)));
      const columns = stages.flatMap((s) => {
        const parts = Math.ceil(s.nodes.length / limit),
          perColumn = Math.ceil(s.nodes.length / parts);
        return Array.from({ length: parts }, (_, i) => ({
          stage: s,
          nodes: s.nodes.slice(i * perColumn, (i + 1) * perColumn),
        }));
      });
      const count = Math.min(capacity, columns.length);
      const w = Math.min(short ? 196 : stages.length === 1 ? 268 : 326, (width - inset - right - gap * (count - 1)) / count);
      const boxes = new Map<
        SVGAElement,
        { x: number; y: number; w: number; h: number; name: string[]; summary: string[]; meta: string[] }
      >();
      const headers: { label: SVGTextElement; x: number; y: number; short: boolean }[] = [];
      let top = 0,
        bottom = 0;
      columns.forEach(({ stage, nodes }, i) => {
        const col = i % count;
        if (i && col === 0) top = bottom + 8;
        const x = Math.round(inset + col * (w + gap));
        const repeat = i > 0 && columns[i - 1].stage === stage && col !== 0;
        const abbreviated = w < 170;
        if (!repeat && !inlineStage) headers.push({ label: stage.label, x, y: top + 17, short: abbreviated });
        let y = top + (inlineStage ? 3 : 29);
        for (const node of nodes) {
          const data = node.dataset,
            name = lines(data.name!, w - 19, titleFont);
          const summary = short ? [] : lines(data.summary ?? '', w - 19, summaryFont);
          const subtitle = data.id + (inlineStage ? ' · 第 ' + data.stage + ' 批' : short ? '' : ' ' + (data.handoff ?? ''));
          const meta = lines(subtitle.trim(), w - 19, metaFont);
          const h = (short ? 7 : tight ? 8 : 13) + (name.length + meta.length) * 15 + summary.length * 14;
          boxes.set(node, { x, y, w, h, name, summary, meta });
          y += h + (short || tight ? 3 : 9);
        }
        bottom = Math.max(bottom, y);
      });
      return { boxes, headers, height: Math.ceil(bottom + 3), compact: short, inlineStage };
    }
    let chart = candidate(maxRows, false);
    for (const short of [false, true]) {
      if (chart.height <= budget) break;
      for (let rows = maxRows; rows >= 1; rows--) {
        for (const tight of short ? [true] : [false, true]) {
          const trial = candidate(rows, short, tight);
          if (trial.height < chart.height) chart = trial;
          if (chart.height <= budget) break;
        }
        if (chart.height <= budget) break;
      }
    }
    if (chart.height > budget) {
      // A sequence of one-card stages can spend more room on headings than on tasks.
      for (let rows = maxRows; rows >= 1; rows--) {
        const trial = candidate(rows, true, true, true);
        if (trial.height < chart.height) chart = trial;
        if (chart.height <= budget) break;
      }
    }
    compact = chart.compact;
    wrap!.dataset.compact = String(compact);
    attr(svg, { viewBox: '0 0 ' + width + ' ' + chart.height, height: chart.height });
    svg.style.height = chart.height + 'px';
    for (const old of svg.querySelectorAll('.continued-stage')) old.remove();
    for (const { label } of stages) label.style.display = 'none';
    const used = new Set<SVGTextElement>();
    for (const { label, x, y, short } of chart.headers) {
      let heading = label;
      if (used.has(label)) {
        heading = label.cloneNode(false) as SVGTextElement;
        heading.classList.add('continued-stage');
        svg.insertBefore(heading, svg.querySelector('.edges'));
      }
      used.add(label);
      heading.style.display = '';
      heading.textContent = short ? '第 ' + label.dataset.stage + ' 批' : (label.dataset.caption ?? label.textContent);
      attr(heading, { x, y });
    }
    for (const [node, b] of chart.boxes) {
      attr(node.querySelector('rect')!, { x: b.x, y: b.y, width: b.w, height: b.h });
      attr(node.querySelector('.bar')!, { x: b.x, y: b.y + 6, height: b.h - 12 });
      placeText(node.querySelector('.name')!, b.name, b.x + 10, b.y + 16);
      const descY = b.y + 16 + b.name.length * 15;
      placeText(node.querySelector('.brief-desc')!, b.summary, b.x + 10, descY, 14);
      placeText(node.querySelector('.meta')!, b.meta, b.x + 10, descY + b.summary.length * 14 + 2);
      if (compact) {
        node.setAttribute('aria-haspopup', 'dialog');
        node.setAttribute('aria-controls', 'brief-note-' + node.dataset.id);
      } else {
        node.removeAttribute('aria-haspopup');
        node.removeAttribute('aria-controls');
      }
    }
    for (const { edge, from, to, labels } of edges) {
      const a = chart.boxes.get(from)!,
        b = chart.boxes.get(to)!;
      const x = a.x + a.w,
        y = a.y + a.h / 2,
        by = b.y + b.h / 2,
        forward = x < b.x;
      const side = compact ? 5 : 14;
      const rail = forward ? (x + b.x) / 2 : Math.min(width - 1, Math.max(x, b.x + b.w) + side);
      const end = forward ? b.x - 3 : b.x + b.w + 3;
      let path = 'M' + x + ',' + y + ' C' + rail + ',' + y + ' ' + rail + ',' + by + ' ' + end + ',' + by;
      const obstructed = Array.from(chart.boxes.entries()).some(
        ([node, r]) =>
          node !== from &&
          node !== to &&
          r.x < Math.max(x, end) - 2 &&
          r.x + r.w > Math.min(x, end) + 2 &&
          r.y < Math.max(y, by) &&
          r.y + r.h > Math.min(y, by),
      );
      if (obstructed) {
        const exit = Math.min(width - 2, x + side),
          entry = forward ? b.x - side : Math.min(width - 2, b.x + b.w + side);
        const channel = (y + by) / 2 < chart.height / 2 ? 2 : chart.height - 2;
        path = 'M' + x + ',' + y + ' H' + exit + ' V' + channel + ' H' + entry + ' V' + by + ' H' + end;
      }
      for (const p of edge.querySelectorAll('path')) p.setAttribute('d', path);
      for (const label of labels) {
        const target = label.classList.contains('lt'),
          length = Math.min(label.getComputedTextLength(), width - 4);
        const start = target && forward ? b.x - length - 4 : target ? b.x + b.w + 4 : x + 4;
        attr(label, {
          x: Math.max(2, Math.min(start, width - length - 2)),
          y: (target ? by : y) - 6,
          'text-anchor': 'start',
        });
      }
    }
  }
  for (const { label } of stages) label.dataset.caption = label.textContent ?? '';
  svg.addEventListener('click', (event) => {
    const node = (event.target as Element).closest<SVGAElement>('a.n');
    if (!node || !compact || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    const note = document.getElementById('brief-note-' + node.dataset.id) as HTMLDialogElement;
    note.querySelector('a')!.onclick = () => note.close();
    note.querySelector('button')!.onclick = () => note.close();
    note.showModal();
    note.querySelector<HTMLButtonElement>('button')?.focus();
    note.addEventListener(
      'close',
      () => {
        if (node.isConnected) node.focus({ preventScroll: true });
      },
      { once: true },
    );
  });
  let frame = 0;
  const schedule = () => {
    if (!frame)
      frame = requestAnimationFrame(() => {
        frame = 0;
        layout();
      });
  };
  new ResizeObserver(schedule).observe(wrap);
  window.addEventListener('resize', schedule);
  document.fonts.ready.then(() => {
    lastWidth = 0;
    schedule();
  });
  layout();
}
