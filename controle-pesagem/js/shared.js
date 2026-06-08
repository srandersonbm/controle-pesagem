// Funções utilitárias compartilhadas entre as abas Pesagem e Dashboard.

const ARROBA_KG = 30; // 1 @ de carcaça ~ 30kg de peso vivo (regra usada nos cálculos do usuário)

function arrobas(pesoKg) {
  return pesoKg / ARROBA_KG;
}

function fmtNum(n, dec = 2) {
  return Number(n).toLocaleString('pt-BR', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

function fmtInt(n) {
  return Number(n).toLocaleString('pt-BR');
}

// "2026-05-15" -> "15/05/2026"
function fmtDateBR(isoDate) {
  if (!isoDate) return '--/--/----';
  const [y, m, d] = String(isoDate).split('-');
  if (!y || !m || !d) return String(isoDate);
  return `${d}/${m}/${y}`;
}

// diferença em dias corridos entre duas datas no formato ISO "YYYY-MM-DD"
function daysBetween(isoA, isoB) {
  const a = new Date(isoA + 'T00:00:00');
  const b = new Date(isoB + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}
