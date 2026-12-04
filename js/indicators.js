/**
 * Indicadores técnicos sobre uma série de preços (fechos). Todas as funções devolvem listas alinhadas com
 * a entrada, com null enquanto ainda não há dados suficientes.
 */

/** Média móvel simples de `n` períodos. */
export function sma(vals, n) {
  const out = new Array(vals.length).fill(null);
  let sum = 0;
  for (let i = 0; i < vals.length; i++) {
    sum += vals[i];
    if (i >= n) sum -= vals[i - n];
    if (i >= n - 1) out[i] = sum / n;
  }
  return out;
}

/** Média móvel exponencial de `n` períodos (começa na média simples dos primeiros `n`). */
export function ema(vals, n, from = 0) {
  const out = new Array(vals.length).fill(null), k = 2 / (n + 1);
  if (vals.length - from < n) return out;
  let e = 0;
  for (let i = from; i < from + n; i++) e += vals[i];
  e /= n;
  out[from + n - 1] = e;
  for (let i = from + n; i < vals.length; i++) out[i] = e = vals[i] * k + e * (1 - k);
  return out;
}

/** Bandas de Bollinger: média de `n` e ± `k` desvios-padrão. */
export function bollinger(vals, n = 20, k = 2) {
  const mid = sma(vals, n), up = mid.slice(), lo = mid.slice();
  for (let i = n - 1; i < vals.length; i++) {
    let v = 0;
    for (let j = i - n + 1; j <= i; j++) v += (vals[j] - mid[i]) ** 2;
    const sd = Math.sqrt(v / n);
    up[i] = mid[i] + k * sd;
    lo[i] = mid[i] - k * sd;
  }
  return { mid, up, lo };
}

/** Índice de força relativa (RSI) de Wilder, de 0 a 100. */
export function rsi(vals, n = 14) {
  const out = new Array(vals.length).fill(null);
  if (vals.length <= n) return out;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = vals[i] - vals[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  const val = () => (loss === 0 ? (gain === 0 ? 50 : 100) : 100 - 100 / (1 + gain / loss));
  out[n] = val();
  for (let i = n + 1; i < vals.length; i++) {
    const d = vals[i] - vals[i - 1];
    gain = (gain * (n - 1) + Math.max(d, 0)) / n;
    loss = (loss * (n - 1) + Math.max(-d, 0)) / n;
    out[i] = val();
  }
  return out;
}

/** MACD: diferença entre as médias exponenciais rápida e lenta, a linha de sinal e o histograma. */
export function macd(vals, fast = 12, slow = 26, signal = 9) {
  const f = ema(vals, fast), s = ema(vals, slow);
  const line = vals.map((_, i) => (f[i] != null && s[i] != null ? f[i] - s[i] : null));
  const first = line.findIndex(v => v != null);
  const sig = first < 0 ? line.map(() => null) : ema(line.map(v => v ?? 0), signal, first);
  const hist = line.map((v, i) => (v != null && sig[i] != null ? v - sig[i] : null));
  return { line, signal: sig, hist };
}
