// Importar o mapa do Google Earth (KML/KMZ) inteiro: prévia com o desenho, escolha do que é módulo,
// piquete ou fica de fora, e só cria depois que a pessoa confirma.
import { useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { fmtNum } from '../calc';
import { importarPlano, lerMapa, montarPlano, moduloQueContem, type AreaMapa, type TipoArea } from '../importarMapa';
import { CampoEscolha, CampoTexto, Opcoes, useAviso } from './ui';
import { mensagemDeErro } from '../erros';

const CORES: Record<TipoArea, string> = { modulo: '#1d4ed8', piquete: '#16a34a', fora: '#9ca3af' };
const TIPOS: { valor: TipoArea; rotulo: string }[] = [
  { valor: 'modulo', rotulo: 'Módulo' },
  { valor: 'piquete', rotulo: 'Piquete' },
  { valor: 'fora', rotulo: 'Fica de fora' },
];

export function ImportarMapa({ propriedadeId, fechar }: { propriedadeId: number; fechar: () => void }) {
  const aviso = useAviso();
  const arquivo = useRef<HTMLInputElement>(null);
  const [areas, setAreas] = useState<AreaMapa[] | null>(null);
  const [gravando, setGravando] = useState(false);
  const existentes = useLiveQuery(async () => {
    const modulos = await db.modulos.where('propriedadeId').equals(propriedadeId).toArray();
    const piquetes = await db.piquetes.where('moduloId').anyOf(modulos.map((m) => m.id!)).toArray();
    return { modulos, piquetes };
  }, [propriedadeId]);
  const plano = useMemo(() => (areas && existentes ? montarPlano(areas, existentes) : null), [areas, existentes]);

  const abrir = async (f: File | undefined) => {
    if (arquivo.current) arquivo.current.value = '';
    if (!f) return;
    try {
      setAreas(lerMapa(new Uint8Array(await f.arrayBuffer())));
    } catch (e) { aviso(mensagemDeErro(e), true); }
  };
  const mudar = (chave: number, mud: Partial<AreaMapa>) => setAreas((lista) => {
    if (!lista) return lista;
    let nova = lista.map((a) => (a.chave === chave ? { ...a, ...mud } : a));
    // Virou piquete: já vai para o módulo do arquivo que o contém. Deixou de ser módulo: os piquetes dele ficam sem módulo.
    if (mud.tipo === 'piquete') nova = nova.map((a) => (a.chave === chave && !a.modulo ? { ...a, modulo: moduloQueContem(a, nova) } : a));
    if (mud.tipo && mud.tipo !== 'modulo') nova = nova.map((a) => (a.modulo === `n:${chave}` ? { ...a, modulo: moduloQueContem(a, nova) } : a));
    return nova;
  });
  const criar = async () => {
    if (!plano) return;
    setGravando(true);
    try {
      const r = await importarPlano(propriedadeId, plano);
      aviso(`Pronto: ${r.modulos} módulo(s) e ${r.piquetes} piquete(s) criados, já com o contorno para o satélite.`);
      fechar();
    } catch (e) { aviso(mensagemDeErro(e), true); } finally { setGravando(false); }
  };

  if (!areas) {
    return (
      <div className="cartao" data-testid="importarMapa">
        <b>Importar o mapa do Google Earth</b>
        <p className="mudo">
          Escolha o arquivo .kml ou .kmz com o desenho da fazenda. O app lê todas as áreas de uma vez e mostra o que vai virar módulo e piquete,
          com o nome e a área de cada um. Nada é criado antes de você conferir.
        </p>
        <div className="botoes">
          <button type="button" className="btn" onClick={() => arquivo.current?.click()}>📂 Escolher o arquivo</button>
          <button type="button" className="btn sec" onClick={fechar}>Voltar</button>
        </div>
        <input ref={arquivo} type="file" hidden data-testid="arquivoMapa"
          accept=".kml,.kmz,.geojson,.json,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz,application/geo+json,application/json"
          onChange={(e) => abrir(e.target.files?.[0])} />
      </div>
    );
  }

  const modulosEscolha = [
    ...areas.filter((a) => a.tipo === 'modulo').map((a) => ({ ref: `n:${a.chave}`, nome: `${a.nome} (novo)` })),
    ...(existentes?.modulos ?? []).map((m) => ({ ref: `e:${m.id}`, nome: `${m.nome} (já cadastrado)` })),
  ];
  const nPiq = plano?.modulos.reduce((s, m) => s + m.piquetes.length, 0) ?? 0;
  const nMod = plano?.modulos.filter((m) => m.novo).length ?? 0;

  return (
    <div className="cartao" data-testid="importarMapa">
      <b>Confira o mapa antes de criar</b>
      <DesenhoMapa areas={areas} />
      <p className="mudo">
        <span style={{ color: CORES.modulo }}>■</span> módulo · <span style={{ color: CORES.piquete }}>■</span> piquete · <span style={{ color: CORES.fora }}>■</span> fica de fora
        (reserva, APP, curral, praça). Os números do desenho são os da lista.
      </p>
      {areas.map((a) => (
        <div key={a.chave} data-testid="areaMapa" style={{ borderLeft: `4px solid ${CORES[a.tipo]}`, paddingLeft: 10, margin: '12px 0' }}>
          <div className="linha-lote"><b>{a.chave + 1}. {a.nome || 'Sem nome'}</b><span>{fmtNum(a.areaHa, 2)} ha</span></div>
          <Opcoes valor={a.tipo} aoMudar={(tipo) => mudar(a.chave, { tipo })} opcoes={TIPOS} tres />
          {a.tipo !== 'fora' && (
            <CampoTexto rotulo={a.tipo === 'modulo' ? 'Nome do módulo' : 'Nome do piquete'} valor={a.nome} aoMudar={(nome) => mudar(a.chave, { nome })} maxLength={80} />
          )}
          {a.tipo === 'piquete' && (
            <CampoEscolha rotulo="Fica no módulo" valor={a.modulo ?? ''} aoMudar={(v) => mudar(a.chave, { modulo: v || undefined })}>
              <option value="">Escolha o módulo</option>
              {modulosEscolha.filter((m) => m.ref !== `n:${a.chave}`).map((m) => <option key={m.ref} value={m.ref}>{m.nome}</option>)}
            </CampoEscolha>
          )}
        </div>
      ))}
      {plano && (
        <>
          {plano.modulos.map((m) => (
            <p key={m.ref} className="mudo" data-testid="resumoModuloMapa">
              <b>{m.nome}</b>{m.novo ? ' (novo)' : ''}: {m.areaHa != null ? `${fmtNum(m.areaHa, 2)} ha` : 'sem área'}, {m.piquetes.length} piquete(s) novo(s) somando {fmtNum(m.piquetes.reduce((s, p) => s + p.areaHa, 0), 2)} ha
              {m.areaHa != null && m.piquetes.length > 0 && m.usada <= m.areaHa ? ` (sobram ${fmtNum(m.areaHa - m.usada, 2)} ha para corredor, curral e praça)` : ''}.
            </p>
          ))}
          {plano.problemas.map((t) => <div key={t} className="alerta ruim" role="status" data-testid="problemaMapa">{t}</div>)}
          {plano.avisos.map((t) => <div key={t} className="alerta atencao" role="status">{t}</div>)}
        </>
      )}
      <div className="botoes">
        <button type="button" className="btn" data-testid="criarDoMapa" disabled={!plano || !!plano.problemas.length || gravando || (!nMod && !nPiq)} onClick={criar}>
          {gravando ? 'Criando…' : `✅ Criar ${nMod} módulo(s) e ${nPiq} piquete(s)`}
        </button>
        <button type="button" className="btn sec" onClick={fechar}>Voltar</button>
      </div>
    </div>
  );
}

/** Desenho simples das áreas do arquivo, cada uma com o número dela na lista. */
function DesenhoMapa({ areas }: { areas: AreaMapa[] }) {
  const todos = areas.flatMap((a) => a.contorno);
  if (!todos.length) return null;
  const lat0 = Math.min(...todos.map((p) => p.lat)), lat1 = Math.max(...todos.map((p) => p.lat));
  const lon0 = Math.min(...todos.map((p) => p.lon)), lon1 = Math.max(...todos.map((p) => p.lon));
  const k = Math.cos(((lat0 + lat1) / 2) * Math.PI / 180); // longitude encolhe longe do equador
  const larg = Math.max((lon1 - lon0) * k, 1e-9), alt = Math.max(lat1 - lat0, 1e-9);
  const W = 400, H = Math.min(500, Math.max(160, (W * alt) / larg));
  const esc = Math.min((W - 20) / larg, (H - 20) / alt);
  const xy = (p: { lat: number; lon: number }) => [10 + (p.lon - lon0) * k * esc, H - 10 - (p.lat - lat0) * esc];
  // As maiores primeiro, para as pequenas ficarem por cima.
  const ordem = [...areas].sort((a, b) => b.areaHa - a.areaHa);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label="Desenho das áreas do arquivo" style={{ background: '#f3f4f6', borderRadius: 8, margin: '8px 0' }}>
      {ordem.map((a) => (
        <polygon key={a.chave} points={a.contorno.map((p) => xy(p).join(',')).join(' ')}
          fill={CORES[a.tipo]} fillOpacity={a.tipo === 'fora' ? 0.15 : 0.3} stroke={CORES[a.tipo]} strokeWidth={a.tipo === 'modulo' ? 2.5 : 1.5} />
      ))}
      {ordem.filter((a) => a.tipo !== 'modulo').map((a) => {
        const c = a.contorno.reduce((s, p) => ({ lat: s.lat + p.lat / a.contorno.length, lon: s.lon + p.lon / a.contorno.length }), { lat: 0, lon: 0 });
        const [x, y] = xy(c);
        return <text key={a.chave} x={x} y={y} fontSize="13" fontWeight="700" textAnchor="middle" dominantBaseline="middle" fill="#111827">{a.chave + 1}</text>;
      })}
    </svg>
  );
}
