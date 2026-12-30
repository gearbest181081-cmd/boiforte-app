import { HashRouter, NavLink, Route, Routes } from 'react-router-dom';
import { AvisoProvider, Icone, VozProvider } from './components/ui';
import { Inicio } from './pages/Inicio';
import { Lotes } from './pages/Lotes';
import { LoteForm } from './pages/LoteForm';
import { LoteDetalhe } from './pages/LoteDetalhe';
import { MudarFase } from './pages/MudarFase';
import { EntradaAnimais } from './pages/EntradaAnimais';
import { Pesagem } from './pages/Pesagem';
import { Fazenda } from './pages/Fazenda';
import { Mais } from './pages/Mais';
import { Lixeira } from './pages/Lixeira';
import { Nutricao } from './pages/Nutricao';
import { FormulaForm } from './pages/FormulaForm';
import { IngredienteForm } from './pages/IngredienteForm';
import { Estoque } from './pages/Estoque';
import { Trato } from './pages/Trato';
import { Financeiro } from './pages/Financeiro';
import { Sanidade } from './pages/Sanidade';
import { Simular } from './pages/Simular';
import { Relatorios } from './pages/Relatorios';
import { RelatorioPesagem } from './pages/RelatorioPesagem';
import { Nuvem } from './pages/Nuvem';
import { FuncionarioForm, Funcionarios } from './pages/Funcionarios';
import { AnotacaoDetalhe, AnotacaoForm, Anotacoes } from './pages/Anotacoes';
import { Cria } from './pages/Cria';
import { AnimalCriaForm, DesmamaCria, EventoCria, GrupoCria, PesagemCria } from './pages/CriaForms';
import { VariosCria } from './pages/CriaVarios';
import { AnimalCria } from './pages/CriaAnimal';
import { CriaSimular } from './pages/CriaSimular';
import { MoverGado, Pasto, PiqueteDetalhe } from './pages/Pasto';
import { PastoMapa } from './pages/PastoMapa';
import { SincAutomatica } from './nuvem/useNuvem';
import { RoloNoTopo } from './navegacao';
import { SessaoProvider } from './nuvem/sessao';
import { Porta } from './pages/Login';
import { OferecerFazenda } from './components/OferecerFazenda';
import { AvisoSaiuDoExemplo, ExemploPronto, PerguntarExemplo } from './components/Exemplo';
import { FazendaDocs } from './pages/FazendaDocs';
import { GtaForm, Rastreabilidade } from './pages/Rastreabilidade';
import { TrazerDados } from './pages/TrazerDados';
import { Consultor } from './pages/Consultor';
import { WhatsApp } from './pages/WhatsApp';
import { Suporte } from './pages/Suporte';
import { PassaporteAnimal, Passaportes } from './pages/Passaporte';
import { ErroNaTela } from './components/ErroNaTela';
import { Legal, LegalDoc } from './pages/Legal';
import { MeusDados } from './pages/MeusDados';
import { Assinatura } from './pages/Assinatura';
import { PainelAdmin } from './pages/Admin';
import { AvisoCookies } from './components/AvisoCookies';
import { ControleAssinatura } from './components/AvisoAssinatura';

export function App() {
  return (
    <HashRouter>
      <AvisoProvider>
        <VozProvider>
        <SessaoProvider>
          <Porta>
            <SincAutomatica />
            <ControleAssinatura />
            <OferecerFazenda />
            <PerguntarExemplo />
            <AvisoSaiuDoExemplo />
            <RoloNoTopo />
            <ErroNaTela>
            <ExemploPronto>
            <Routes>
              <Route path="/" element={<Inicio />} />
              <Route path="/lotes" element={<Lotes />} />
              <Route path="/lotes/novo" element={<LoteForm />} />
              <Route path="/lotes/:id" element={<LoteDetalhe />} />
              <Route path="/lotes/:id/editar" element={<LoteForm />} />
              <Route path="/lotes/:id/relatorio" element={<RelatorioPesagem />} />
              <Route path="/lotes/:id/fase" element={<MudarFase />} />
              <Route path="/lotes/:id/entrada" element={<EntradaAnimais />} />
              <Route path="/pesar" element={<Pesagem />} />
              <Route path="/pesar/:loteId" element={<Pesagem />} />
              <Route path="/fazenda" element={<Fazenda />} />
              <Route path="/fazenda/:id/documentos" element={<FazendaDocs />} />
              <Route path="/rastreabilidade" element={<Rastreabilidade />} />
              <Route path="/rastreabilidade/gta/nova" element={<GtaForm />} />
              <Route path="/rastreabilidade/gta/:id" element={<GtaForm />} />
              <Route path="/passaporte" element={<Passaportes />} />
              <Route path="/passaporte/:id" element={<PassaporteAnimal />} />
              <Route path="/mais" element={<Mais />} />
              <Route path="/lixeira" element={<Lixeira />} />
              <Route path="/trazer" element={<TrazerDados />} />
              <Route path="/consultor" element={<Consultor />} />
              <Route path="/nutricao" element={<Nutricao />} />
              <Route path="/nutricao/formula/:id" element={<FormulaForm />} />
              <Route path="/nutricao/ingrediente/:id" element={<IngredienteForm />} />
              <Route path="/estoque" element={<Estoque />} />
              <Route path="/trato" element={<Trato />} />
              <Route path="/financeiro" element={<Financeiro />} />
              <Route path="/sanidade" element={<Sanidade />} />
              <Route path="/simular" element={<Simular />} />
              <Route path="/relatorios" element={<Relatorios />} />
              <Route path="/nuvem" element={<Nuvem />} />
              <Route path="/funcionarios" element={<Funcionarios />} />
              <Route path="/funcionarios/:id" element={<FuncionarioForm />} />
              <Route path="/anotacoes" element={<Anotacoes />} />
              <Route path="/anotacoes/nova" element={<AnotacaoForm />} />
              <Route path="/anotacoes/:id" element={<AnotacaoDetalhe />} />
              <Route path="/anotacoes/:id/editar" element={<AnotacaoForm />} />
              <Route path="/cria" element={<Cria />} />
              <Route path="/cria/grupo/:id" element={<GrupoCria />} />
              <Route path="/cria/animal/novo" element={<AnimalCriaForm />} />
              <Route path="/cria/animal/varios" element={<VariosCria />} />
              <Route path="/cria/animal/:id" element={<AnimalCria />} />
              <Route path="/cria/animal/:id/editar" element={<AnimalCriaForm />} />
              <Route path="/cria/evento/:tipo" element={<EventoCria />} />
              <Route path="/cria/pesar" element={<PesagemCria />} />
              <Route path="/cria/desmama" element={<DesmamaCria />} />
              <Route path="/cria/simular" element={<CriaSimular />} />
              <Route path="/pasto" element={<Pasto />} />
              <Route path="/pasto/piquete/:id" element={<PiqueteDetalhe />} />
              <Route path="/pasto/mover" element={<MoverGado />} />
              <Route path="/pasto/mapa" element={<PastoMapa />} />
              <Route path="/whatsapp" element={<WhatsApp />} />
              <Route path="/legal" element={<Legal />} />
              <Route path="/legal/:id" element={<LegalDoc />} />
              <Route path="/privacidade" element={<MeusDados />} />
              <Route path="/assinatura" element={<Assinatura />} />
              <Route path="/admin" element={<PainelAdmin />} />
              <Route path="/suporte" element={<Suporte />} />
              <Route path="*" element={<Inicio />} />
            </Routes>
            </ExemploPronto>
            </ErroNaTela>
            <nav className="baixo" aria-label="Menu principal">
              <NavLink to="/" end><Icone nome="casa" />Início</NavLink>
              <NavLink to="/lotes"><Icone nome="lotes" />Lotes</NavLink>
              <NavLink to="/pesar" className="pesar"><span className="bola"><Icone nome="balanca" /></span><small>Pesar</small></NavLink>
              <NavLink to="/trato"><Icone nome="cocho" />Trato</NavLink>
              <NavLink to="/mais"><Icone nome="menu" />Menu</NavLink>
            </nav>
          </Porta>
          <AvisoCookies />
        </SessaoProvider>
        </VozProvider>
      </AvisoProvider>
    </HashRouter>
  );
}
