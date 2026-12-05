/** PO 篇幅測試用的虛構計畫：每日簽到。不對應任何真實產品。 */
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { addImage } from '../../../skills/plan-change/scripts/plan-images.ts';
import type { Plan } from '../../../skills/plan-change/scripts/plan-schema.ts';

export function poFixtureDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plan-po-'));
  mkdirSync(join(dir, 'img'));
  writeFileSync(join(dir, 'img', 'checkin.png'), 'png');
  writeFileSync(join(dir, 'guide.md'), '# guide\n\n## 連續天數\n只計算數字，沒有文案。\n');
  addImage(dir, { file: 'img/checkin.png', screen: '簽到頁', device: 'mobile', origin: 'figma', version: '7' });
  return dir;
}

export function poPlan(): Plan {
  return {
    schemaVersion: 1,
    ticket: 'DEMO-7',
    title: '每日簽到',
    status: '待審 · 審閱版 1',
    revision: { label: '審閱版 1', changes: '首版。' },
    guide: { label: '導讀', href: 'guide.md' },
    questions: [
      { id: 'Q1', title: '補簽規則', ask: '漏簽可以補嗎？', who: 'PM', blocks: ['T1'], impact: 'part', resolve: [{ text: 'PM 回覆補簽規則。' }], canDoNow: '一般簽到。' },
    ],
    scope: { doing: [{ text: '簽到頁與獎勵彈窗。' }], notDoing: [{ text: '活動後台。' }], rationale: [], sources: [] },
    settled: { items: [{ text: '一天只能簽一次。', mark: 'done' }], sources: [] },
    criticalPath: [{ text: '先定簽到資料，再串畫面。', mark: 'suggest' }],
    works: [
      {
        id: 'T1',
        name: '簽到頁',
        resourceReview: {translations:['K1'], apis:[
          {id:'#1',use:'讀取本週清單',fields:['data.list[].dayIndex']},
          {id:'#2',use:'送出簽到',fields:['day']},
          {id:'#3',use:'接收簽到結果',fields:['status']},
        ]},
        stars: 3,
        summary: '讓玩家每天簽到領獎勵。',
        owner: '前端活動。',
        start: '簽到資料確定',
        parallelWith: [],
        parallelNote: '先做簽到',
        blockedBy: ['Q1'],
        dependsOn: [],
        ports: ['web', 'app'],
        screens: ['S1', 'S2'],
        figure: { images: [{ src: 'img/checkin.png', alt: '簽到頁設計稿', device: 'mobile' }], missing: [{ device: 'pc', reason: 'PC 沿用手機版型' }], caption: '設計稿第 7 版。' },
        keyPoints: [{ text: '簽到後按鈕變成不可點。' }],
        acceptance: ['簽到後重新整理，按鈕維持不可點。'],
        risk: '重複送出會多領獎勵。',
        sources: [],
      },
      {
        id: 'T2',
        name: '連續天數',
        resourceReview:{translations:{reason:'此卡只計算連續天數。',source:'guide.md',quote:'只計算數字，沒有文案。'},apis:[{id:'#1',use:'比對簽到日期',fields:['data.list[].dayIndex']}]},
        stars: 2,
        summary: '顯示連續簽到天數。',
        owner: '前端活動。',
        start: '簽到資料確定',
        parallelWith: [],
        parallelNote: '等簽到再做',
        blockedBy: [],
        dependsOn: [],
        ports: ['web'],
        screens: ['S1'],
        keyPoints: [{ text: '中斷就從零算。' }],
        acceptance: ['中斷一天後顯示 1。'],
        risk: '跨日時間要用伺服器時間。',
        sources: [],
      },
    ],
    shared: [],
    baseline: { items: [{ text: '本機 `main abc123`。' }], sources: [] },
    requirements: [{ id: 'R1', name: '簽到', expected: '每天能簽到一次', works: ['T1', 'T2'] }],
    apis: [
      { id: '#1', name: '簽到清單', method: 'GET', path: '/checkin/list', spec: 'https://example.com/spec/list' },
      { id: '#2', name: '送出簽到', method: 'POST', path: '/checkin/submit' },
      { id: '#3', name: '簽到推播', method: 'WS', path: '/topic/checkin/{userId}' },
    ],
    po: {
      ports: ['web', 'app'],
      premises: [{ title: '資料來源', text: '欄位先依畫面需要自己定。後端文件到了再做對照。', mark: 'done' }],
      screens: [
        { id: 'S1', name: '簽到頁', imageScreen: '簽到頁', states: ['loading', 'normal', 'empty', 'error'], ports: { web: { work: 'build' }, app: { work: 'build' } } },
        { id: 'S2', name: '獎勵彈窗', states: ['success'], ports: { web: { work: 'build' }, app: { work: 'none', note: 'App 用原生提示' } } },
      ],
      entities: [
        {
          id: 'M1',
          name: '簽到紀錄',
          code: 'CheckIn',
          kind: 'entity',
          description: '某一天的簽到狀態。',
          fields: [
            { code: 'day', name: '第幾天', type: 'int', required: true, screens: ['S1'] },
            { code: 'status', name: '狀態', type: 'enum:M3', required: true, screens: ['S1'] },
            { code: 'reward', name: '獎勵', type: 'ref:M2', required: false, missing: '不顯示獎勵', screens: ['S1', 'S2'] },
          ],
          relations: [{ to: 'M2', cardinality: 'n:1', label: '領到' }],
        },
        {
          id: 'M2',
          name: '獎勵',
          code: 'Reward',
          kind: 'entity',
          description: '簽到領到的東西。',
          fields: [{ code: 'amount', name: '金額', type: 'money', required: true, screens: ['S1', 'S2'] }],
        },
        {
          id: 'M3',
          name: '簽到狀態',
          code: 'CheckInStatus',
          kind: 'enum',
          description: '每天的簽到狀態。',
          values: [
            { code: 'signed', name: '已簽' },
            { code: 'unsigned', name: '未簽' },
          ],
        },
      ],
      dataNeeds: [
        { id: 'D1', name: '簽到清單', meaning: '本週每天的簽到狀態。', entities: ['M1'], screens: ['S1'], timing: ['enter', 'action'], refresh: '簽到成功後重取。', onError: '顯示重試按鈕。', limits: '最多 7 筆。' },
        { id: 'D2', name: '獎勵內容', meaning: '剛領到的獎勵。', entities: ['M2'], screens: ['S2'], timing: ['action'], refresh: '不重取。', onError: '只提示簽到成功。', limits: '一筆。' },
      ],
      rules: [
        {
          id: 'B1',
          work: 'T1',
          title: '按鈕狀態',
          statement: '今天簽過就不能再按。',
          owner: 'fe',
          basis: ['M1.status'],
          examples: [{ given: '今天已簽', expect: '按鈕不可點' }],
          decision: { columns: ['今天狀態', '按鈕'], rows: [['已簽', '不可點'], ['未簽', '可點']] },
        },
      ],
      flows: [
        {
          id: 'F1',
          work: 'T1',
          name: '送出簽到',
          steps: [
            { from: 'user', to: 'fe', text: '按下簽到' },
            { from: 'fe', to: 'api', text: '送出簽到', apis: ['#2'] },
            { from: 'api', to: 'fe', text: '回傳獎勵' },
            { from: 'fe', to: 'user', text: '跳出獎勵彈窗' },
            { from: 'push', to: 'fe', text: '其他裝置簽到後同步狀態', apis: ['#3'] },
          ],
          failures: [{ step: 2, what: '網路中斷', handling: '提示重試，按鈕恢復可點。' }],
        },
      ],
      logic: [
        {
          id: 'L1',
          work: 'T2',
          name: '連續天數',
          purpose: '算出到今天為止連續簽了幾天。',
          inputs: ['M1.day', 'M1.status'],
          output: '連續天數',
          steps: ['從今天往回數。', '遇到未簽就停。'],
          code: 'count = 0\nfor day in days {\n  if day.status != signed { return count } // 中斷\n  count = count + 1\n}\nreturn count',
          examples: [{ input: '已簽、已簽、未簽', output: '2' }],
        },
      ],
      portNotes: [
        { port: 'web', kind: 'reuse', text: '沿用現有彈窗元件。', screens: ['S2'] },
        { port: 'app', kind: 'special', text: '獎勵用原生提示，不做彈窗。', screens: ['S2'] },
      ],
      copy: [
        { id: 'K1', work: 'T1', screen: 'S1', name: '簽到按鈕', when:'開啟本日簽到頁時', after: '簽到領 {amount}', change: { web: 'new', app: 'new' }, keys: { web: 'checkin.button', app: 'checkin_button' }, keyStatus: 'ready' },
      ],
      scenarios: [
        { id: 'X1', name: '第一天簽到', kind: 'normal', data: '本週都未簽。', screens: ['S1', 'S2'], expect: '簽到後跳出獎勵。' },
        { id: 'X2', name: '沒有活動', kind: 'empty', data: '清單是空的。', screens: ['S1'], expect: '顯示沒有活動。' },
        { id: 'X3', name: '第七天', kind: 'boundary', data: '前六天都已簽。', screens: ['S1'], expect: '顯示連續七天。' },
        { id: 'X4', name: '送出失敗', kind: 'failure', data: '送出時斷網。', screens: ['S1'], expect: '提示重試。' },
        { id: 'X5', name: '英文介面', kind: 'i18n', data: '切到英文。', screens: ['S1'], expect: '按鈕文字不被截斷。' },
      ],
      stages: [
        { id: 'G1', name: '假資料串接', evidence: 'mock', works: ['T1', 'T2'], scenarios: ['X1', 'X2'], notCovered: '真實跨日。' },
        { id: 'G2', name: '真資料聯測', evidence: 'real', works: ['T1', 'T2'], scenarios: ['X3', 'X4', 'X5'], notCovered: '無。' },
      ],
      demo: {
        when: '開發完成隔天。',
        host: 'PO',
        presenters: 'Web 與 App 各一人。',
        order: [{ title: '一般簽到', text: '從未簽走到領獎。', scenarios: ['X1'] }],
        prep: [{ title: '測試帳號', text: '準備一個本週未簽的帳號。' }],
      },
      backend: {
        mappings: [{ field: 'M1.day', api: '#1', path: 'data.list[].dayIndex' }],
        gaps: [{ kind: 'missing', text: '清單沒有回獎勵金額。', question: '能不能在清單帶獎勵金額？' }],
      },
    },
  };
}
