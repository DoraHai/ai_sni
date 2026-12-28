// Match the Gsnipers customer-workbench test trend, including the November 18 cutoff.
const trendScenarioRates = [
  58.2, 58.8, 58.4, 59.3, 59.7, 60.5, 60.0, 59.8, 60.7, 61.1,
  61.6, 61.2, 62.0, 62.6, 62.3, 62.9, 63.4, 64.1, 63.6, 64.7,
  65.1, 65.7, 65.3, 66.1, 66.6, 67.2, 66.8, 67.8, 68.3, 68.7,
];

const trendScenarioDays = trendScenarioRates.map((mention_rate, index) => ({
  date: new Date(Date.UTC(2026, 9, 20 + index)).toISOString().slice(0, 10),
  mention_rate,
}));

export function testTrendDays(today) {
  const last = trendScenarioDays.at(-1);
  const nextDay = Date.parse(last.date) + 86400000;
  const extraDays = Math.max(0, (Date.parse(today) - nextDay) / 86400000 + 1);
  const continuation = Array.from({length: extraDays}, (_, i) => {
    const elapsed = i + 1;
    const lift = 5 * (1 - Math.exp(-elapsed / 32));
    const variation = 0.9 * Math.sin(elapsed * 0.38) + 0.45 * Math.sin(elapsed * 1.2);
    return {
      date: new Date(nextDay + i * 86400000).toISOString().slice(0, 10),
      mention_rate: Number((last.mention_rate + lift + variation).toFixed(1)),
    };
  });
  return [...trendScenarioDays, ...continuation];
}

export function beijingToday(now = new Date()) {
  return new Date(now.getTime() + 8 * 3600000).toISOString().slice(0, 10)
}

export const testEngines = [
  ['DeepSeek', 5.4], ['豆包', -1.8], ['通义千问', -2.3], ['腾讯混元', -1.8],
  ['文心一言', 1], ['Kimi', 2.1], ['Perplexity', 4.9], ['其他', -7.5],
]

export function simulatedEngineRates(days) {
  if (!days.length) return []
  const average = days.reduce((sum, day) => sum + day.mention_rate, 0) / days.length
  return testEngines.map(([name, offset]) => ({ name, rate: Number((average + offset).toFixed(1)) }))
}
