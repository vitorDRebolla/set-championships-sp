// Atualiza eventos.json com os dados do Ravensburger Play Hub.
// Estoque e link de ingresso NÃO vêm daqui: são conferidos nas lojas por outra tarefa.
import { readFileSync, writeFileSync } from 'node:fs';
const API = 'https://api.cloudflare.ravensburgerplay.com/hydraproxy/api/v2/events/';
const agora = new Date();
const local = d => new Date(d.getTime() - 3 * 3600e3).toISOString().slice(0, 19) + '-03:00';

export function juntar(dados, eventos) {
  const log = [];
  for (const v of eventos) {
    const ph = {
      inicio: local(new Date(v.start_datetime)),
      vagas: v.capacity || null,
      preco: v.cost_in_cents ? v.cost_in_cents / 100 : null,
    };
    if (Number.isNaN(new Date(v.start_datetime).getTime())) continue;
    let e = dados.eventos.find(x => x.id === v.id);
    if (/cancel/i.test(v.event_status || '')) {
      if (e) { dados.eventos = dados.eventos.filter(x => x !== e); log.push(`cancelado: ${e.loja}`); }
      continue;
    }
    if (!e) {
      // Grande São Paulo = CEP iniciado em 0 (Santos é 11, Jundiaí é 13)
      if (!/\b0\d{4}-?\d{3}\b/.test(v.store?.full_address || '') || !/hyperia/i.test(v.name || '')) continue;
      e = { id: v.id, loja: v.store.name, local: v.store.city || 'São Paulo', horario_provisorio: false,
        status: 'sem_ingresso', restam: null, ingresso: null,
        evento: `https://tcg.ravensburgerplay.com/events/${v.id}`, visto_em: null, ...ph, playhub: ph };
      dados.eventos.push(e); log.push(`novo: ${e.loja} ${e.inicio}`);
      continue;
    }
    // Só mexe no que MUDOU no Play Hub desde a última vez; assim as correções
    // feitas pelo site da loja (horário, preço) não são desfeitas.
    if (e.playhub) for (const k of ['inicio', 'vagas', 'preco']) {
      if (ph[k] !== e.playhub[k] && ph[k] !== null) {
        log.push(`${e.loja}: ${k} ${e[k]} -> ${ph[k]}`); e[k] = ph[k];
        if (k === 'inicio') e.horario_provisorio = false;
      }
    }
    e.playhub = ph;
  }
  return log;
}

if (process.argv[1]?.endsWith('atualizar.mjs')) {
  if (local(agora).slice(0, 10) > '2027-02-01') { console.log('Prazo encerrado em 01/02/2027.'); process.exit(0); }
  const eventos = [];
  for (let page = 1; page;) {
    const q = new URLSearchParams({ start_date_after: agora.toISOString().slice(0, 10) + 'T00:00:00Z', game_slug: 'disney-lorcana',
      latitude: '-23.5505', longitude: '-46.6333', num_miles: '40', name: 'hyperia', page, page_size: '100' });
    const r = await fetch(`${API}?${q}`, { signal: AbortSignal.timeout(30000) });
    if (!r.ok) throw new Error(`Play Hub respondeu ${r.status}`);
    const j = await r.json();
    if (!Array.isArray(j.results)) throw new Error('Resposta inesperada do Play Hub');
    eventos.push(...j.results); page = j.next_page_number;
  }
  const dados = JSON.parse(readFileSync('eventos.json', 'utf8'));
  const log = juntar(dados, eventos);
  dados.atualizado_em = local(agora);
  writeFileSync('eventos.json', JSON.stringify(dados, null, 1) + '\n');
  console.log(`${eventos.length} eventos lidos. ${log.length ? log.join(' | ') : 'Nada mudou.'}`);
}
