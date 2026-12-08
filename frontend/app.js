const API_URL = "http://localhost:3000/api";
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
  piquetes: []
};

function lerFila() {
  return JSON.parse(localStorage.getItem(FILA_KEY)) || [];
}

function salvarFila(fila) {
  localStorage.setItem(FILA_KEY, JSON.stringify(fila));
}

function enfileirar(acao) {
  const fila = lerFila();
  fila.push({ ...acao, criadoEm: Date.now() });
  salvarFila(fila);
}

function salvarCache() {
  localStorage.setItem(CACHE_KEY, JSON.stringify(estadoDashboard));
}

function atualizarStatus(online) {
  const span = document.querySelector("header span");
  if (!span) return;
  const pendentes = lerFila().length;

  if (online) {
    span.textContent = pendentes > 0
      ? `Online • Sincronizando (${pendentes})`
      : "Online • PostgreSQL";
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

  estadoDashboard.areaTotalHA = Number(areaTotal.toFixed(1));
  estadoDashboard.percentualRecuperacao =
    areaTotal > 0 ? Math.round((areaRecup / areaTotal) * 100) : 0;
  estadoDashboard.alertasCriticos = piquetes
    .filter(p => p.status === "critico")
    .map(p => p.nome);
}

function aplicarLocal(acao) {
  if (acao.tipo === "CRIAR_PIQUETE") {
    const { nome, areaHA, idForrageira } = acao.payload;
    const capim = FORRAGEIRAS_INFO[idForrageira] || { nome: "Braquiária Brizantha", descanso: 28 };
    estadoDashboard.piquetes.push({
      id: "temp-" + Date.now(),
      nome,
      areaHA: Number(areaHA),
      forrageira: capim.nome,
      status: "pronto",
      diasCiclo: capim.descanso,
      limiteDias: capim.descanso,
      loteAtual: null
    });
  } else if (acao.tipo === "ROTACIONAR_PIQUETE") {
    const p = estadoDashboard.piquetes.find(item => String(item.id) === String(acao.id));
    if (p) {
      p.status = "descanso";
      p.diasCiclo = 1;
      p.limiteDias = 28;
      p.loteAtual = null;
    }
  }

  recalcularLocal();
  salvarCache();
  render();
}

async function sincronizarFila() {
  const fila = lerFila();
  if (fila.length === 0) return;

  const restantes = [];
  for (const item of fila) {
    try {
      if (item.tipo === "CRIAR_PIQUETE") {
        const res = await fetch(`${API_URL}/piquetes`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(item.payload)
        });
        if (!res.ok) throw new Error();
      } else if (item.tipo === "ROTACIONAR_PIQUETE") {
        const res = await fetch(`${API_URL}/piquetes/${item.id}/rotacionar`, {
          method: "POST"
        });
        if (!res.ok) throw new Error();
      }
    } catch {
      restantes.push(item);
    }
  }
  salvarFila(restantes);
}

async function carregarDados() {
  try {
    await sincronizarFila();
    const res = await fetch(`${API_URL}/dashboard`, { cache: "no-store" });
    if (!res.ok) throw new Error();

    estadoDashboard = await res.json();
    salvarCache();
    atualizarStatus(true);
  } catch {
    const cache = JSON.parse(localStorage.getItem(CACHE_KEY));
    if (cache) {
      estadoDashboard = cache;
    }
    atualizarStatus(false);
  }
  render();
}

function render() {
  const lista = document.getElementById("lista-piquetes");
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

    lista.innerHTML += `
      <div class="card">
        <span class="badge ${p.status}">${labels[p.status] || p.status}</span>
        <h3>${p.nome}</h3>
        <p><strong>Forrageira:</strong> ${p.forrageira} (${p.areaHA} ha)</p>
        <p><strong>Ocupação:</strong> ${textoLote}</p>
        <p><strong>Ciclo:</strong> ${infoDias}</p>
        <button onclick="alternarManejo('${p.id}')">Registrar Rotação / Troca</button>
      </div>
    `;
  });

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

async function adicionarPiquete() {
  const nomeInput = document.getElementById("nome");
  const areaInput = document.getElementById("area");
  const capimSelect = document.getElementById("capim");

  const nome = nomeInput.value.trim();
  const areaHA = parseFloat(areaInput.value);
  const idForrageira = parseInt(capimSelect.value, 10);

  if (!nome || isNaN(areaHA) || areaHA <= 0) {
    alert("Preencha nome e área válida!");
    return;
  }

  const payload = { nome, areaHA, idForrageira };

  try {
    const res = await fetch(`${API_URL}/piquetes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    if (!res.ok) throw new Error();

    nomeInput.value = "";
    areaInput.value = "";
    await carregarDados();
  } catch {
    const acao = { tipo: "CRIAR_PIQUETE", payload };
    enfileirar(acao);
    aplicarLocal(acao);
    atualizarStatus(false);
    nomeInput.value = "";
    areaInput.value = "";
    alert("Sem conexão: salvo no localStorage e será sincronizado quando houver internet/API.");
  }
}

async function alternarManejo(id) {
  if (String(id).startsWith("temp-")) {
    alert("Este piquete foi criado offline e ainda aguarda sincronização com o PostgreSQL.");
    return;
  }

  try {
    const res = await fetch(`${API_URL}/piquetes/${id}/rotacionar`, {
      method: "POST"
    });
    if (!res.ok) throw new Error();
    await carregarDados();
  } catch {
    const acao = { tipo: "ROTACIONAR_PIQUETE", id };
    enfileirar(acao);
    aplicarLocal(acao);
    atualizarStatus(false);
    alert("Sem conexão: rotação salva no localStorage e será sincronizada quando houver internet/API.");
  }
}

window.addEventListener("online", carregarDados);
carregarDados();