// ESTIMATE, not a measurement: Monte Carlo of tap-to-first-frame under stated assumptions, comparing
// the 4.5 and 4.6 preparation policies on identical simulated sessions. Replace the assumptions with
// iPhone exports when available. Usage: node tests/selection-simulation.mjs
let seed = 4605
const random = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31)
const normal = () => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random())
const logNormal = (median, sigma) => median * Math.exp(sigma * normal())
const exponential = (mean) => -mean * Math.log(random() || 1e-9)

// Assumptions (seconds). Media wait has a slow tail like the reported ~10 s starts.
const assume = {
  documentToPlayer: () => logNormal(1.5, 0.4),
  mediaWait: () => (random() < 0.15 ? logNormal(9, 0.3) : logNormal(1.5, 0.5)),
  inPageRoute: 0.4,
  readyHandover: 0.05,
  // Which visible position the user taps (nearest the middle first); the rest is off the sampled points.
  tapPosition: [0.35, 0.25, 0.15, 0.1],
}
const policies = {
  '4.5': { prepared: 2, readyLife: 60 },
  '4.6': { prepared: 3, readyLife: 180 },
}
const scenarios = {
  'browsing (dwell mean 8 s)': () => exponential(8),
  'rapid consecutive (dwell mean 2 s)': () => exponential(2),
  'cold start (feed shown, dwell mean 3 s)': () => exponential(3),
  'unpredictable (always off-candidate)': () => exponential(8),
}

// Every random draw happens before the policy is applied, so both policies see identical taps.
function draw(scenario) {
  let roll = random()
  const position = scenario.startsWith('unpredictable') ? -1 : assume.tapPosition.findIndex((p) => (roll -= p) < 0)
  return { dwell: scenarios[scenario](), document: assume.documentToPlayer(), media: assume.mediaWait(), ordinary: assume.inPageRoute + assume.mediaWait(), position }
}
function tap(policy, { dwell, document, media, ordinary, position }) {
  if (position < 0 || position >= policies[policy].prepared) return { latency: ordinary, kind: 'unprepared' }
  const readyAt = document + media
  if (dwell >= readyAt + policies[policy].readyLife) return { latency: ordinary, kind: 'expired' }
  if (dwell >= readyAt) return { latency: assume.readyHandover, kind: 'ready' }
  return { latency: readyAt - dwell + assume.readyHandover, kind: 'partial' }
}

const pct = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1)]
const runs = 20_000
for (const scenario of Object.keys(scenarios)) {
  console.log(`\n${scenario}, ${runs} simulated taps per policy`)
  const sessions = Array.from({ length: runs }, () => draw(scenario))
  for (const policy of Object.keys(policies)) {
    const taps = sessions.map((session) => tap(policy, session))
    const values = taps.map((t) => t.latency).sort((a, b) => a - b)
    const share = (test) => ((100 * values.filter(test).length) / runs).toFixed(1) + '%'
    const kinds = ['ready', 'partial', 'unprepared', 'expired'].map((k) => `${k} ${((100 * taps.filter((t) => t.kind === k).length) / runs).toFixed(0)}%`).join(', ')
    console.log(`${policy}: median ${pct(values, 0.5).toFixed(2)} s, P90 ${pct(values, 0.9).toFixed(2)} s, P95 ${pct(values, 0.95).toFixed(2)} s, ` +
      `≤1 s ${share((v) => v <= 1)}, ≤3 s ${share((v) => v <= 3)}, >5 s ${share((v) => v > 5)} | ${kinds}`)
  }
}
