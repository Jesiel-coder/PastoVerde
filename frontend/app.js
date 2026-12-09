const API_URL = `${window.location.origin}/api`;
const FILA_KEY = "pastoverde_fila_offline";
const CACHE_KEY = "pastoverde_dashboard_cache";

const FORRAGEIRAS_INFO = {
  1: { nome: "Braquiária Brizantha", descanso: 28 },
  2: { nome: "Capim Mombaça", descanso: 30 },
  3: { nome: "Capim Massai", descanso: 28 }
};

let estadoDashboard = {
  fazenda: "Fazenda Santa Luzia",
  areaTotalHA: 0,
  percentualRecuperacao: 0,
  totalCabecas: 0,
  lotacaoMediaUA: 0,
  alertasCriticos: [],
  piquetes: [],
  lotesLivres: []
};

function lerFila() {
  return JSON.parse(localStorage.getItem(FILA_KEY)) || [];
}

function salvarFila(fila) {
  localStorage.setItem(FILA_KEY, JSON.stringify(fila));
}

function salvarCache() {
  localStorage.setItem(CACHE_KEY, JSON.stringify(estadoDashboard));
}

function atualizarStatus(online, erroSync = "") {
  const span = document.querySelector("header span");
  if (!span) return;
  const pendentes = lerFila().length;

  if (online && pendentes === 0) {
    span.textContent = "Online • PostgreSQL";
  } else if (online && pendentes > 0) {
    span.textContent = erroSync
      ? `Pendente (${pendentes}) • Verificar API`
      : `Online • Sincronizando (${pendentes})`;
  } else {
    span.textContent = pendentes > 0
      ? `Offline • ${pendentes} no LocalStorage`
      : "Offline • LocalStorage";
  }
}

function recalcularLocal() {
  const piquetes = estadoDashboard.piquetes || [];
  const areaTotal = piquetes.reduce((acc, p) => acc + Number(p.areaHA || 0), 0);
  const areaRecup = piquetes
    .filter(p => p.status === "descanso" || p.status === "pronto")
    .reduce((acc, p) => acc + Number(p.areaHA || 0), 0);

  const lotesAtivos = piquetes.filter(p => p.loteAtual !== null).map(p => p.loteAtual);
  const totalCabecas = lotesAtivos.reduce((acc, l) => acc + Number(l.qtdCabecas || 0), 0);
  const totalUA = lotesAtivos.reduce(
    (acc, l) => acc + (Number(l.qtdCabecas || 0) * Number(l.pesoMedioKg || 450)) / 450,
    0
  );

  estadoDashboard.areaTotalHA = Number(areaTotal.toFixed(1));
  estadoDashboard.percentualRecuperacao =
    areaTotal > 0 ? Math.round((areaRecup / areaTotal) * 100) : 0;
  estadoDashboard.totalCabecas = totalCabecas;
  estadoDashboard.lotacaoMediaUA = areaTotal > 0 ? Number((totalUA / areaTotal).toFixed(1)) : 0;
  estadoDashboard.alertasCriticos = piquetes
    .filter(p => p.status === "critico")
    .map(p => p.nome);
}

// 1. Aplica imediatamente no estado local + LocalStorage e coloca na fila de sincronização
function executarLocalFirst(acao) {
  const fila = lerFila();
  const registroFila = { ...acao, criadoEm: Date.now() };

  if (acao.tipo === "CRIAR_PIQUETE") {
    const { nome, areaHA, idForrageira } = acao.payload;
    const capim = FORRAGEIRAS_INFO[idForrageira] || { nome: "Braquiária Brizantha", descanso: 28 };
    estadoDashboard.piquetes.push({
      id: acao.tempId,
      nome,
      areaHA: Number(areaHA),
      forrageira: capim.nome,
      status: "pronto",
      diasCiclo: capim.descanso,
      limiteDias: capim.descanso,
      loteAtual: null
    });
  } else if (acao.tipo === "EDITAR_PIQUETE") {
    const p = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.id));
    if (p) {
      const capim = acao.payload.idForrageira ? FORRAGEIRAS_INFO[acao.payload.idForrageira] : null;
      if (acao.payload.nome !== undefined) p.nome = acao.payload.nome;
      if (acao.payload.areaHA !== undefined) p.areaHA = Number(acao.payload.areaHA);
      if (capim) p.forrageira = capim.nome;
      if (acao.payload.status !== undefined) p.status = acao.payload.status;
      if (acao.payload.diasCiclo !== undefined) p.diasCiclo = Number(acao.payload.diasCiclo);

      if ((p.status === "descanso" || p.status === "pronto") && p.loteAtual) {
        estadoDashboard.lotesLivres.push(p.loteAtual);
        p.loteAtual = null;
      }
    }
  } else if (acao.tipo === "EXCLUIR_PIQUETE") {
    const p = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.id));
    if (p && p.loteAtual) {
      estadoDashboard.lotesLivres.push(p.loteAtual);
    }
    estadoDashboard.piquetes = estadoDashboard.piquetes.filter(item => String(item.id) !== String(acao.id));
  } else if (acao.tipo === "ROTACIONAR_PIQUETE") {
    const p = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.id));
    if (p) {
      const loteMovido = p.loteAtual;
      p.status = "descanso";
      p.diasCiclo = 1;
      p.loteAtual = null;

      if (loteMovido && acao.idPiqueteDestino) {
        const dest = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.idPiqueteDestino));
        if (dest) {
          dest.status = "em-uso";
          dest.diasCiclo = 1;
          dest.loteAtual = loteMovido;
        }
      } else if (loteMovido) {
        estadoDashboard.lotesLivres.push(loteMovido);
      }
    }
  } else if (acao.tipo === "ALOCAR_LOTE") {
    const p = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.id));
    if (p) {
      if (p.loteAtual) {
        estadoDashboard.lotesLivres.push(p.loteAtual);
      }
      let loteAlocado = null;
      if (acao.payload.idLote) {
        const idx = estadoDashboard.lotesLivres.findIndex(l => String(l.id) === String(acao.payload.idLote));
        if (idx !== -1) {
          loteAlocado = estadoDashboard.lotesLivres.splice(idx, 1)[0];
        }
      } else {
        const tempLoteId = "temp-lote-" + Date.now();
        registroFila.tempLoteId = tempLoteId;
        loteAlocado = {
          id: tempLoteId,
          identificacao: acao.payload.identificacao,
          qtdCabecas: Number(acao.payload.qtdCabecas),
          pesoMedioKg: Number(acao.payload.pesoMedioKg || 450)
        };
      }
      p.status = "em-uso";
      p.diasCiclo = 1;
      p.loteAtual = loteAlocado;
    }
  } else if (acao.tipo === "EDITAR_LOTE") {
    const aplicarEdicao = l => {
      if (l && String(l.id) === String(acao.id)) {
        if (acao.payload.identificacao !== undefined) l.identificacao = acao.payload.identificacao;
        if (acao.payload.qtdCabecas !== undefined) l.qtdCabecas = Number(acao.payload.qtdCabecas);
        if (acao.payload.pesoMedioKg !== undefined) l.pesoMedioKg = Number(acao.payload.pesoMedioKg);
      }
    };
    estadoDashboard.piquetes.forEach(p => aplicarEdicao(p.loteAtual));
    (estadoDashboard.lotesLivres || []).forEach(aplicarEdicao);
  } else if (acao.tipo === "EXCLUIR_LOTE") {
    estadoDashboard.piquetes.forEach(p => {
      if (p.loteAtual && String(p.loteAtual.id) === String(acao.id)) {
        p.loteAtual = null;
      }
    });
    estadoDashboard.lotesLivres = (estadoDashboard.lotesLivres || []).filter(
      l => String(l.id) !== String(acao.id)
    );
  }

  fila.push(registroFila);
  salvarFila(fila);

  recalcularLocal();
  salvarCache();
  render();
  sincronizarEAtualizar();
}

// 2. Envia a fila acumulada para o PostgreSQL em ordem cronológica
async function sincronizarFila() {
  const fila = lerFila();
  if (fila.length === 0) return { erro: "" };

  const mapaIdsPiquetes = {};
  const mapaIdsLotes = {};
  const restantes = [];
  let ultimoErro = "";

  for (const item of fila) {
    const idPiqueteReal = mapaIdsPiquetes[item.id] || item.id;
    const idLoteReal = mapaIdsLotes[item.id] || item.id;
    const destinoReal = item.idPiqueteDestino
      ? (mapaIdsPiquetes[item.idPiqueteDestino] || item.idPiqueteDestino)
      : null;

    try {
      let res;
      if (item.tipo === "CRIAR_PIQUETE") {
        res = await fetch(`${API_URL}/piquetes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload)
        });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao criar piquete");
        const criado = await res.json();
        if (item.tempId && criado.id_piquete) {
          mapaIdsPiquetes[item.tempId] = criado.id_piquete;
        }
      } else if (item.tipo === "EDITAR_PIQUETE") {
        res = await fetch(`${API_URL}/piquetes/${idPiqueteReal}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload)
        });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao editar piquete");
      } else if (item.tipo === "EXCLUIR_PIQUETE") {
        res = await fetch(`${API_URL}/piquetes/${idPiqueteReal}`, { method: "DELETE" });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao excluir piquete");
      } else if (item.tipo === "ROTACIONAR_PIQUETE") {
        res = await fetch(`${API_URL}/piquetes/${idPiqueteReal}/rotacionar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idPiqueteDestino: destinoReal })
        });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao rotacionar");
      } else if (item.tipo === "ALOCAR_LOTE") {
        const payloadAlocar = { ...item.payload };
        if (payloadAlocar.idLote && mapaIdsLotes[payloadAlocar.idLote]) {
          payloadAlocar.idLote = mapaIdsLotes[payloadAlocar.idLote];
        }
        res = await fetch(`${API_URL}/piquetes/${idPiqueteReal}/alocar`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payloadAlocar)
        });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao alocar lote");
        const alocado = await res.json();
        if (item.tempLoteId && alocado.id_lote) {
          mapaIdsLotes[item.tempLoteId] = alocado.id_lote;
        }
      } else if (item.tipo === "EDITAR_LOTE") {
        res = await fetch(`${API_URL}/lotes/${idLoteReal}`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload)
        });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao editar lote");
      } else if (item.tipo === "EXCLUIR_LOTE") {
        res = await fetch(`${API_URL}/lotes/${idLoteReal}`, { method: "DELETE" });
        if (!res.ok) throw new Error((await res.json()).erro || "Erro ao excluir lote");
      }
    } catch (err) {
      ultimoErro = err.message;
      restantes.push(item);
    }
  }

  salvarFila(restantes);
  return { erro: ultimoErro };
}

async function sincronizarEAtualizar() {
  const cache = JSON.parse(localStorage.getItem(CACHE_KEY));
  if (cache && estadoDashboard.piquetes.length === 0) {
    estadoDashboard = cache;
    render();
  }

  try {
    const { erro } = await sincronizarFila();
    const res = await fetch(`${API_URL}/dashboard`, { cache: "no-store" });
    if (!res.ok) throw new Error("API indisponível");

    const dadosBanco = await res.json();
    if (lerFila().length === 0) {
      estadoDashboard = dadosBanco;
      salvarCache();
      render();
    } else if (!estadoDashboard.lotesLivres?.length && dadosBanco.lotesLivres) {
      estadoDashboard.lotesLivres = dadosBanco.lotesLivres;
    }
    atualizarStatus(true, erro);
  } catch {
    atualizarStatus(false);
  }
}

function render() {
  const lista = document.getElementById("lista-piquetes");
  const listaLotes = document.getElementById("lista-lotes");
  const kpis = document.getElementById("kpis");
  const alerta = document.getElementById("alerta");

  const piquetes = estadoDashboard.piquetes || [];
  const alertasCriticos = estadoDashboard.alertasCriticos || [];

  lista.innerHTML = "";
  piquetes.forEach(p => {
    const emPastejo = p.status === "em-uso" || p.status === "critico";
    const labels = {
      "em-uso": "Em Pastejo",
      "descanso": "Em Recuperação",
      "pronto": "Pronto p/ Entrada",
      "critico": "⚠️ Troca Urgente (Solo)"
    };

    const infoDias = emPastejo
      ? `Pastejo: ${p.diasCiclo}/${p.limiteDias} dias`
      : `Descanso: ${p.diasCiclo}/${p.limiteDias} dias`;

    const textoLote = p.loteAtual
      ? `${p.loteAtual.identificacao} (${p.loteAtual.qtdCabecas} cab.)`
      : "Vazio";

    let botaoPrincipal = "";
    if (emPastejo) {
      botaoPrincipal = `<button onclick="abrirModalRotacao('${p.id}')">🔄 Rotacionar Piquete</button>`;
    } else if (p.status === "pronto") {
      botaoPrincipal = `<button class="btn-entrada" onclick="abrirModalAlocar('${p.id}')">🐄 Colocar Lote (Pastejar)</button>`;
    } else {
      botaoPrincipal = `<button class="btn-liberar" onclick="marcarComoPronto('${p.id}')">✅ Liberar p/ Entrada</button>`;
    }

    lista.innerHTML += `
      <div class="card">
        <div class="card-top">
          <span class="badge ${p.status}">${labels[p.status] || p.status}</span>
          <div class="card-icons">
            <button class="icon-btn" title="Editar Piquete" onclick="abrirModalEditar('${p.id}')">✏️</button>
            <button class="icon-btn danger" title="Excluir Piquete" onclick="excluirPiquete('${p.id}')">🗑️</button>
          </div>
        </div>
        <h3>${p.nome}</h3>
        <p><strong>Forrageira:</strong> ${p.forrageira} (${p.areaHA} ha)</p>
        <p><strong>Ocupação:</strong> ${textoLote}</p>
        <p><strong>Ciclo:</strong> ${infoDias}</p>
        ${botaoPrincipal}
      </div>
    `;
  });

  if (listaLotes) {
    const todosLotes = [
      ...piquetes.filter(p => p.loteAtual).map(p => ({ ...p.loteAtual, local: p.nome, ativo: true })),
      ...(estadoDashboard.lotesLivres || []).map(l => ({ ...l, local: "Livre (Sem piquete)", ativo: false }))
    ];

    listaLotes.innerHTML = todosLotes.length === 0
      ? `<p style="color:#616e7c;">Nenhum lote cadastrado no momento.</p>`
      : todosLotes.map(l => `
          <div class="card">
            <div class="card-top">
              <span class="badge ${l.ativo ? "em-uso" : "descanso"}">${l.local}</span>
              <div class="card-icons">
                <button class="icon-btn" title="Editar Lote" onclick="abrirModalEditarLote('${l.id}')">✏️</button>
                <button class="icon-btn danger" title="Excluir Lote" onclick="abrirModalExcluirLote('${l.id}')">🗑️</button>
              </div>
            </div>
            <h3>${l.identificacao}</h3>
            <p><strong>Rebanho:</strong> ${l.qtdCabecas} cabeças</p>
            <p><strong>Peso Médio:</strong> ${l.pesoMedioKg || 450} kg</p>
          </div>
        `).join("");
  }

  kpis.innerHTML = `
    <div class="kpi"><small>ÁREA TOTAL MANEJADA</small><strong>${Number(estadoDashboard.areaTotalHA || 0).toFixed(1)} ha</strong></div>
    <div class="kpi"><small>SOLO EM RECUPERAÇÃO</small><strong>${estadoDashboard.percentualRecuperacao ?? 0}%</strong></div>
    <div class="kpi"><small>REBANHO ATIVO</small><strong>${estadoDashboard.totalCabecas ?? 0} cabeças</strong></div>
    <div class="kpi"><small>LOTAÇÃO MÉDIA</small><strong>${String(estadoDashboard.lotacaoMediaUA ?? 0).replace(".", ",")} UA/ha</strong></div>
  `;

  alerta.innerHTML = alertasCriticos.length > 0
    ? `<strong>Alerta Ambiental:</strong> O <u>${alertasCriticos.join(", ")}</u> ultrapassou o limite de pastejo. Mova o lote para um piquete pronto para evitar compactação do solo.`
    : `<strong>Tudo certo:</strong> Todos os piquetes estão dentro do limite sustentável de pastejo.`;
}

// --- AÇÕES DE PIQUETES (LOCAL-FIRST) ---
function adicionarPiquete() {
  const nomeInput = document.getElementById("nome");
  const areaInput = document.getElementById("area");
  const capimSelect = document.getElementById("capim");

  const nome = nomeInput.value.trim();
  const areaHA = parseFloat(areaInput.value);
  const idForrageira = parseInt(capimSelect.value, 10);

  if (!nome || isNaN(areaHA) || areaHA <= 0) {
    return alert("Preencha nome e área válida!");
  }

  nomeInput.value = "";
  areaInput.value = "";

  executarLocalFirst({
    tipo: "CRIAR_PIQUETE",
    tempId: "temp-" + Date.now(),
    payload: { nome, areaHA, idForrageira }
  });
}

function abrirModalEditar(id) {
  const p = estadoDashboard.piquetes.find(item => String(item.id) === String(id));
  if (!p) return;

  document.getElementById("edit-id").value = p.id;
  document.getElementById("edit-nome").value = p.nome;
  document.getElementById("edit-area").value = p.areaHA;
  document.getElementById("edit-status").value = p.status;
  document.getElementById("edit-dias").value = p.diasCiclo;

  const mapaCapim = { "Braquiária Brizantha": "1", "Capim Mombaça": "2", "Capim Massai": "3" };
  document.getElementById("edit-capim").value = mapaCapim[p.forrageira] || "1";

  document.getElementById("modal-editar").style.display = "flex";
}

function salvarEdicao() {
  const id = document.getElementById("edit-id").value;
  const nome = document.getElementById("edit-nome").value.trim();
  const areaHA = parseFloat(document.getElementById("edit-area").value);
  const idForrageira = parseInt(document.getElementById("edit-capim").value, 10);
  const status = document.getElementById("edit-status").value;
  const diasCiclo = parseInt(document.getElementById("edit-dias").value, 10);

  if (!nome || isNaN(areaHA) || areaHA <= 0) {
    return alert("Informe um nome e área válidos.");
  }

  fecharModais();
  executarLocalFirst({
    tipo: "EDITAR_PIQUETE",
    id,
    payload: { nome, areaHA, idForrageira, status, diasCiclo }
  });
}

function excluirPiquete(id) {
  const p = estadoDashboard.piquetes.find(item => String(item.id) === String(id));
  if (!p) return;

  document.getElementById("excluir-id").value = p.id;
  document.getElementById("excluir-desc").textContent = `Tem certeza que deseja excluir "${p.nome}"? Esta ação removerá o piquete do manejo.`;
  document.getElementById("modal-excluir").style.display = "flex";
}

function confirmarExclusao() {
  const id = document.getElementById("excluir-id").value;
  fecharModais();
  executarLocalFirst({ tipo: "EXCLUIR_PIQUETE", id });
}

function abrirModalRotacao(id) {
  const p = estadoDashboard.piquetes.find(item => String(item.id) === String(id));
  if (!p) return;

  document.getElementById("rotacao-id").value = p.id;
  document.getElementById("rotacao-desc").textContent = p.loteAtual
    ? `O "${p.nome}" entrará em recuperação. Para onde deseja mover o ${p.loteAtual.identificacao} (${p.loteAtual.qtdCabecas} cab.)?`
    : `Colocar "${p.nome}" em período de recuperação?`;

  const select = document.getElementById("rotacao-destino");
  const prontos = estadoDashboard.piquetes.filter(
    item => item.status === "pronto" && String(item.id) !== String(id)
  );

  select.innerHTML = `<option value="">Apenas colocar em descanso (deixar lote livre)</option>`;
  prontos.forEach(dest => {
    select.innerHTML += `<option value="${dest.id}">Mover para: ${dest.nome} (${dest.forrageira})</option>`;
  });

  document.getElementById("modal-rotacao").style.display = "flex";
}

function confirmarRotacao() {
  const id = document.getElementById("rotacao-id").value;
  const idPiqueteDestino = document.getElementById("rotacao-destino").value || null;
  fecharModais();

  executarLocalFirst({
    tipo: "ROTACIONAR_PIQUETE",
    id,
    idPiqueteDestino
  });
}

function abrirModalAlocar(id) {
  const p = estadoDashboard.piquetes.find(item => String(item.id) === String(id));
  if (!p) return;

  document.getElementById("alocar-id").value = p.id;
  document.getElementById("alocar-desc").textContent = `Selecione ou crie um lote para iniciar o pastejo em "${p.nome}":`;

  const select = document.getElementById("alocar-lote-select");
  const livres = estadoDashboard.lotesLivres || [];

  select.innerHTML = "";
  livres.forEach(l => {
    select.innerHTML += `<option value="${l.id}">${l.identificacao} (${l.qtdCabecas} cab.)</option>`;
  });
  select.innerHTML += `<option value="novo">+ Criar novo lote agora</option>`;

  alternarCamposNovoLote();
  document.getElementById("modal-alocar").style.display = "flex";
}

function alternarCamposNovoLote() {
  const val = document.getElementById("alocar-lote-select").value;
  document.getElementById("novo-lote-campos").style.display = val === "novo" ? "block" : "none";
}

function confirmarAlocacao() {
  const id = document.getElementById("alocar-id").value;
  const escolha = document.getElementById("alocar-lote-select").value;

  let payload = {};
  if (escolha === "novo") {
    const identificacao = document.getElementById("novo-lote-nome").value.trim();
    const qtdCabecas = parseInt(document.getElementById("novo-lote-qtd").value, 10);
    if (!identificacao || isNaN(qtdCabecas) || qtdCabecas <= 0) {
      return alert("Informe o nome e a quantidade de cabeças do novo lote.");
    }
    payload = { identificacao, qtdCabecas, pesoMedioKg: 450 };
  } else {
    payload = { idLote: isNaN(Number(escolha)) ? escolha : Number(escolha) };
  }

  fecharModais();
  executarLocalFirst({
    tipo: "ALOCAR_LOTE",
    id,
    payload
  });
}

function marcarComoPronto(id) {
  const p = estadoDashboard.piquetes.find(item => String(item.id) === String(id));
  if (!p) return;

  executarLocalFirst({
    tipo: "EDITAR_PIQUETE",
    id,
    payload: { status: "pronto", diasCiclo: p.limiteDias }
  });
}

// --- AÇÕES DE LOTES (LOCAL-FIRST) ---
function buscarLotePorId(id) {
  for (const p of estadoDashboard.piquetes) {
    if (p.loteAtual && String(p.loteAtual.id) === String(id)) return p.loteAtual;
  }
  return (estadoDashboard.lotesLivres || []).find(l => String(l.id) === String(id));
}

function abrirModalEditarLote(id) {
  const l = buscarLotePorId(id);
  if (!l) return;

  document.getElementById("edit-lote-id").value = l.id;
  document.getElementById("edit-lote-nome").value = l.identificacao;
  document.getElementById("edit-lote-qtd").value = l.qtdCabecas;
  document.getElementById("edit-lote-peso").value = l.pesoMedioKg || 450;
  document.getElementById("modal-editar-lote").style.display = "flex";
}

function salvarEdicaoLote() {
  const id = document.getElementById("edit-lote-id").value;
  const identificacao = document.getElementById("edit-lote-nome").value.trim();
  const qtdCabecas = parseInt(document.getElementById("edit-lote-qtd").value, 10);
  const pesoMedioKg = parseFloat(document.getElementById("edit-lote-peso").value);

  if (!identificacao || isNaN(qtdCabecas) || qtdCabecas <= 0) {
    return alert("Informe identificação e quantidade de cabeças válidas.");
  }

  fecharModais();
  executarLocalFirst({
    tipo: "EDITAR_LOTE",
    id,
    payload: { identificacao, qtdCabecas, pesoMedioKg: pesoMedioKg || 450 }
  });
}

function abrirModalExcluirLote(id) {
  const l = buscarLotePorId(id);
  if (!l) return;

  document.getElementById("excluir-lote-id").value = l.id;
  document.getElementById("excluir-lote-desc").textContent = `Tem certeza que deseja excluir o lote "${l.identificacao}" (${l.qtdCabecas} cabeças)?`;
  document.getElementById("modal-excluir-lote").style.display = "flex";
}

function confirmarExclusaoLote() {
  const id = document.getElementById("excluir-lote-id").value;
  fecharModais();
  executarLocalFirst({ tipo: "EXCLUIR_LOTE", id });
}

function fecharModais() {
  document.getElementById("modal-editar").style.display = "none";
  document.getElementById("modal-rotacao").style.display = "none";
  document.getElementById("modal-alocar").style.display = "none";
  document.getElementById("modal-excluir").style.display = "none";
  document.getElementById("modal-editar-lote").style.display = "none";
  document.getElementById("modal-excluir-lote").style.display = "none";
}

let estavaOnline = null;

async function verificarConexaoBanco() {
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2000);

    const res = await fetch(`${API_URL}/teste`, {
      cache: "no-store",
      signal: ctrl.signal
    });
    clearTimeout(timer);

    if (!res.ok) throw new Error("PostgreSQL offline");

    if (estavaOnline === false || lerFila().length > 0) {
      await sincronizarEAtualizar();
    } else {
      atualizarStatus(true);
    }
    estavaOnline = true;
  } catch {
    estavaOnline = false;
    atualizarStatus(false);
  }
}

window.addEventListener("online", verificarConexaoBanco);
window.addEventListener("offline", () => {
  estavaOnline = false;
  atualizarStatus(false);
});

sincronizarEAtualizar();
setInterval(verificarConexaoBanco, 3000);

  if (!("serviceWorker" in navigator)) {
  alert("Modo offline indisponível: abra pelo link HTTPS do túnel, não por http://IP.");
} else {
  navigator.serviceWorker
    .register("/sw.js")
    .then(() => navigator.serviceWorker.ready)
    .then(reg => {
      console.log("SW pronto:", reg.scope);
      if (!localStorage.getItem("pv_sw_ok")) {
        localStorage.setItem("pv_sw_ok", "1");
        alert("✓ Modo offline pronto");
      }
    })
    .catch(err => alert("Erro no modo offline (SW): " + err.message));
}
