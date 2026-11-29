import { computeStats, NAMES, type Group } from './stats';
import { getSavedJobs, hex } from './sheet';

// Bump when the layout or charts below change, so both tabs are rebuilt once
const DASHBOARD_VERSION = 2;
const TAB = 'Dashboard';
const DATA_TAB = 'Dashboard data'; // hidden: the tables the charts read

const GREEN = '#2e5e4e';
const ORANGE = '#c8813a';
const MUTED = '#78909c';
const CARD_BG = '#f4f7f6';
const NOTE_BG = '#fdf8f0';

const COLS = 12; // dashboard content spans columns B..M
const CARD_COLS = 3; // each number card is 3 columns wide
const INSIGHT_ROWS = 7;
const TOP_SOURCES = 6;

type Range = { sheetId: number; startRowIndex: number; endRowIndex: number; startColumnIndex: number; endColumnIndex: number };
const area = (gid: number, r1: number, r2: number, c1: number, c2 = c1 + 1): Range => ({
  sheetId: gid, startRowIndex: r1, endRowIndex: r2, startColumnIndex: c1, endColumnIndex: c2,
});
const color = (h: string) => ({ rgbColor: hex(h) });

// A chart on the Dashboard that reads a small table on the hidden data tab
function chart(opts: {
  dataGid: number;
  dashGid: number;
  title: string;
  type: 'COLUMN' | 'BAR';
  rows: number; // data rows (the table also has a header row)
  domainCol: number;
  series: { col: number; color: string }[];
  stacked?: boolean;
  at: { row: number; col: number };
}) {
  const { dataGid, rows } = opts;
  return {
    addChart: {
      chart: {
        spec: {
          title: opts.title,
          titleTextFormat: { bold: true, fontSize: 12, foregroundColorStyle: color(GREEN) },
          basicChart: {
            chartType: opts.type,
            headerCount: 1,
            legendPosition: opts.series.length > 1 ? 'TOP_LEGEND' : 'NO_LEGEND',
            domains: [{ domain: { sourceRange: { sources: [area(dataGid, 0, rows + 1, opts.domainCol)] } } }],
            series: opts.series.map((s) => ({
              series: { sourceRange: { sources: [area(dataGid, 0, rows + 1, s.col)] } },
              targetAxis: opts.type === 'BAR' ? 'BOTTOM_AXIS' : 'LEFT_AXIS',
              colorStyle: color(s.color),
              dataLabel: { type: 'DATA' },
            })),
          },
        },
        position: {
          overlayPosition: {
            anchorCell: { sheetId: opts.dashGid, rowIndex: opts.at.row, columnIndex: opts.at.col },
            offsetXPixels: 4,
            widthPixels: 560,
            heightPixels: 300,
          },
        },
      },
    },
  };
}

async function api(token: string, url: string, body?: object) {
  const res = await fetch(url, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  return res.json();
}

// (Re)build both tabs once per DASHBOARD_VERSION: layout, card styles, charts
async function ensureDashboard(token: string, spreadsheetId: string): Promise<{ dash: number; data: number }> {
  const stored = await browser.storage.local.get(['dashboardVersion', 'dashboardGid', 'dashboardDataGid']);
  if (
    stored.dashboardVersion === DASHBOARD_VERSION &&
    typeof stored.dashboardGid === 'number' &&
    typeof stored.dashboardDataGid === 'number'
  ) {
    return { dash: stored.dashboardGid, data: stored.dashboardDataGid };
  }

  const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;
  const info: { sheets?: { properties: { sheetId: number; title: string } }[] } = await api(token, `${base}?fields=sheets(properties(sheetId,title))`);
  const old = (info.sheets ?? []).filter((s) => s.properties.title === TAB || s.properties.title === DATA_TAB);

  // Start fresh: drop the old tabs, add new ones
  const created: { replies: { addSheet?: { properties: { sheetId: number; title: string } } }[] } = await api(token, `${base}:batchUpdate`, {
    requests: [
      ...old.map((s) => ({ deleteSheet: { sheetId: s.properties.sheetId } })),
      { addSheet: { properties: { title: TAB, index: 0, gridProperties: { hideGridlines: true } } } },
      { addSheet: { properties: { title: DATA_TAB, hidden: true } } },
    ],
  });
  const added = created.replies.map((r) => r.addSheet?.properties).filter((p) => p !== undefined);
  const dash = added.find((p) => p.title === TAB)?.sheetId;
  const data = added.find((p) => p.title === DATA_TAB)?.sheetId;
  if (dash === undefined || data === undefined) throw new Error('Dashboard tabs were not created');

  const format = (range: Range, userEnteredFormat: object) => ({
    repeatCell: { range, cell: { userEnteredFormat }, fields: `userEnteredFormat(${Object.keys(userEnteredFormat).join(',')})` },
  });
  const merge = (range: Range) => ({ mergeCells: { range, mergeType: 'MERGE_ALL' } });
  const size = (dimension: 'ROWS' | 'COLUMNS', start: number, end: number, pixelSize: number) => ({
    updateDimensionProperties: { range: { sheetId: dash, dimension, startIndex: start, endIndex: end }, properties: { pixelSize }, fields: 'pixelSize' },
  });
  const text = (fontSize: number, fg: string, bold = false) => ({ textFormat: { fontSize, bold, foregroundColorStyle: color(fg) } });

  const cards = Array.from({ length: COLS / CARD_COLS }, (_, i) => 1 + i * CARD_COLS);
  const insightTop = 8;

  await api(token, `${base}:batchUpdate`, {
    requests: [
      // Grid: thin margin column, even content columns
      size('COLUMNS', 0, 1, 24),
      size('COLUMNS', 1, 1 + COLS, 95),
      size('ROWS', 1, 2, 44),
      size('ROWS', 5, 6, 46),

      // Title
      merge(area(dash, 1, 2, 1, 1 + COLS)),
      format(area(dash, 1, 2, 1), { ...text(20, GREEN, true), verticalAlignment: 'MIDDLE' }),
      merge(area(dash, 2, 3, 1, 1 + COLS)),
      format(area(dash, 2, 3, 1), text(9, MUTED)),

      // Number cards: label, big value, small note
      ...cards.flatMap((c) => [
        merge(area(dash, 4, 5, c, c + CARD_COLS - 1)),
        merge(area(dash, 5, 6, c, c + CARD_COLS - 1)),
        merge(area(dash, 6, 7, c, c + CARD_COLS - 1)),
        format(area(dash, 4, 7, c, c + CARD_COLS - 1), { backgroundColorStyle: color(CARD_BG), padding: { left: 12, top: 4, bottom: 4 } }),
        format(area(dash, 4, 5, c), text(9, MUTED, true)),
        format(area(dash, 5, 6, c), { ...text(26, GREEN, true), verticalAlignment: 'MIDDLE' }),
        format(area(dash, 6, 7, c), text(9, MUTED)),
      ]),

      // "What's working" note
      ...Array.from({ length: INSIGHT_ROWS + 1 }, (_, i) => merge(area(dash, insightTop + i, insightTop + i + 1, 1, 1 + COLS))),
      format(area(dash, insightTop, insightTop + INSIGHT_ROWS + 1, 1, 1 + COLS), { backgroundColorStyle: color(NOTE_BG), padding: { left: 14, top: 3, bottom: 3 } }),
      format(area(dash, insightTop, insightTop + 1, 1), text(12, ORANGE, true)),
      format(area(dash, insightTop + 1, insightTop + INSIGHT_ROWS + 1, 1), text(10, '#3e2723')),

      // Charts: two per row, under the note
      chart({ dataGid: data, dashGid: dash, title: 'Applications per week', type: 'COLUMN', rows: 8, domainCol: 0, series: [{ col: 1, color: GREEN }], at: { row: 18, col: 1 } }),
      chart({ dataGid: data, dashGid: dash, title: 'From application to offer', type: 'BAR', rows: 4, domainCol: 3, series: [{ col: 4, color: ORANGE }], at: { row: 18, col: 7 } }),
      chart({ dataGid: data, dashGid: dash, title: 'Where replies come from', type: 'BAR', rows: TOP_SOURCES + 1, domainCol: 6, series: [{ col: 7, color: '#b0bec5' }, { col: 8, color: GREEN }], at: { row: 34, col: 1 } }),
      chart({ dataGid: data, dashGid: dash, title: 'Cold email vs portal', type: 'COLUMN', rows: 3, domainCol: 10, series: [{ col: 11, color: '#b0bec5' }, { col: 12, color: ORANGE }], at: { row: 34, col: 7 } }),
    ],
  });

  await browser.storage.local.set({ dashboardVersion: DASHBOARD_VERSION, dashboardGid: dash, dashboardDataGid: data });
  return { dash, data };
}

// Biggest sources by name, the rest folded into "Other"
function topSources(groups: Group[]): Group[] {
  const known = groups.filter((g) => g.name !== 'unknown');
  const top = known.slice(0, TOP_SOURCES);
  const rest = [...known.slice(TOP_SOURCES), ...groups.filter((g) => g.name === 'unknown')];
  if (!rest.length) return top;
  const other = rest.reduce(
    (o, g) => ({ ...o, applied: o.applied + g.applied, replied: o.replied + g.replied, interviews: o.interviews + g.interviews }),
    { name: 'Other', applied: 0, replied: 0, interviews: 0, rate: 0 },
  );
  return [...top, other];
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

// Recompute the numbers from the Jobs tab and write them into the Dashboard
export async function updateDashboard(token: string, spreadsheetId: string): Promise<void> {
  try {
    await ensureDashboard(token, spreadsheetId);
    const s = computeStats(await getSavedJobs(token, spreadsheetId));
    const base = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;

    const channel = (name: string) => s.byChannel.find((g) => g.name === name);
    const insights = [...s.insights.slice(0, INSIGHT_ROWS), ...Array(INSIGHT_ROWS).fill('')].slice(0, INSIGHT_ROWS);

    await api(token, `${base}/values:batchClear`, { ranges: [`'${TAB}'!A1:M16`, `'${DATA_TAB}'!A1:M20`] });
    await api(token, `${base}/values:batchUpdate`, {
      valueInputOption: 'RAW',
      data: [
        { range: `'${TAB}'!B2`, values: [['Your job search'], [`Updated ${new Date().toLocaleString()} · from your Jobs tab`]] },
        {
          range: `'${TAB}'!B5`,
          values: [
            ['APPLIED', '', '', 'REPLIES', '', '', 'INTERVIEWS', '', '', 'WAITING 3+ WEEKS'],
            [s.applied, '', '', s.replied, '', '', s.interviews, '', '', s.stale],
            [
              `${s.thisWeek} this week`, '', '',
              `${pct(s.responseRate)} reply rate`, '', '',
              `${pct(s.interviewRate)} of applications`, '', '',
              'no reply yet, worth a follow-up',
            ],
          ],
        },
        { range: `'${TAB}'!B9`, values: [["What's working"], ...insights.map((line) => [line])] },

        // Tables for the charts (hidden tab)
        { range: `'${DATA_TAB}'!A1`, values: [['Week', 'Applications'], ...s.weekly.map((w) => [w.week, w.count])] },
        { range: `'${DATA_TAB}'!D1`, values: [['Stage', 'Count'], ...s.funnel.map((f) => [f.stage, f.count])] },
        { range: `'${DATA_TAB}'!G1`, values: [['Source', 'Applied', 'Replied'], ...topSources(s.bySource).map((g) => [g.name, g.applied, g.replied])] },
        {
          range: `'${DATA_TAB}'!K1`,
          values: [
            ['Channel', 'Applied', 'Replied'],
            ...['portal', 'cold_email', 'referral'].map((c) => [NAMES[c] ?? c, channel(c)?.applied ?? 0, channel(c)?.replied ?? 0]),
          ],
        },
      ],
    });
  } catch (e) {
    console.log('[Jabeda] dashboard update failed', e);
  }
}