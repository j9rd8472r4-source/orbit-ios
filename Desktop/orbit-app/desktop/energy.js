// Is Windows saving energy? Battery alone doesn't tell: energy saver can be on while plugged in (Windows 11 24H2). Windows is asked through
// PowerShell, which takes a moment of its own, so only when somebody wants to know, and at most every five minutes.
const { execFile } = require('child_process');
const ASK = '[void][Windows.System.Power.PowerManager,Windows.System.Power,ContentType=WindowsRuntime];[Windows.System.Power.PowerManager]::EnergySaverStatus.ToString()';
const METER = '[void][Windows.Networking.Connectivity.NetworkInformation,Windows.Networking.Connectivity,ContentType=WindowsRuntime];[Windows.Networking.Connectivity.NetworkInformation]::GetInternetConnectionProfile().GetConnectionCost().NetworkCostType.ToString()';
const askWindows = (what = ASK) => new Promise(r => { if (process.platform !== 'win32') return r(''); execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', what], { windowsHide: true, timeout: 15000 }, (e, out) => r(e ? '' : String(out).trim())); });
function createEnergy({ onBattery = () => false, ask = askWindows, askMeter = () => askWindows(METER), log = () => {}, every = 300000 } = {}) {
  let at = -Infinity, going = null, said = null;
  const saver = () => { if (going && Date.now() - at < every) return going; at = Date.now(); going = ask().then(s => { if (s !== said) log(`energy saver: ${s || 'unknown'}`); said = s; return s === 'On'; }, () => false); return going; };
  let metAt = -Infinity, met = null; const metered = () => { if (met && Date.now() - metAt < every) return met; metAt = Date.now(); met = askMeter().then(s => /^(Fixed|Variable)$/.test(s), () => false); return met; };   // does Windows count what this connection uses?
  return { metered, saver, /** On battery, or Windows saves energy: work that can wait, waits. */ saving: async () => onBattery() || saver() };
}
module.exports = { createEnergy };
