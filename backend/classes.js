export class Forrageira {
    #id;
    #nomePopular;
    #diasOcupacaoMax;
    #diasDescansoMin;

    constructor(id, nomePopular, diasOcupacaoMax, diasDescansoMin) {
        if (new.target === Forrageira) {
            throw new Error("Instancie uma espécie específica (Braquiaria, Mombaca ou Massai).");
        }
        this.#id = id;
        this.#nomePopular = nomePopular;
        this.#diasOcupacaoMax = diasOcupacaoMax;
        this.#diasDescansoMin = diasDescansoMin;
    }

    get id() { return this.#id; }
    get nomePopular() { return this.#nomePopular; }
    get diasOcupacaoMax() { return this.#diasOcupacaoMax; }
    get diasDescansoMin() { return this.#diasDescansoMin; }

    static criarPorNome(linhaDoBanco) {
        const nome = linhaDoBanco.nome_popular.toLowerCase();
        if (nome.includes('mombaça')) {
            return new Mombaca(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min);
        }
        if (nome.includes('massai')) {
            return new Massai(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min);
        }
        return new Braquiaria(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min);
    }
}

export class Braquiaria extends Forrageira {
    constructor(id, ocupacao = 6, descanso = 28) {
        super(id, 'Braquiária Brizantha', ocupacao, descanso);
    }
}

export class Mombaca extends Forrageira {
    constructor(id, ocupacao = 5, descanso = 30) {
        super(id, 'Capim Mombaça', ocupacao, descanso);
    }
}

export class Massai extends Forrageira {
    constructor(id, ocupacao = 7, descanso = 28) {
        super(id, 'Capim Massai', ocupacao, descanso);
    }
}

export class LoteBovino {
    #id;
    #identificacao;
    #qtdCabecas;
    #pesoMedioKG;

    constructor(id, identificacao, qtdCabecas, pesoMedioKG) {
        if (qtdCabecas <= 0 || pesoMedioKG <= 0) {
            throw new Error("Quantidade de cabeças e peso médio devem ser maiores que zero.");
        }
        this.#id = id;
        this.#identificacao = identificacao;
        this.#qtdCabecas = Number(qtdCabecas);
        this.#pesoMedioKG = Number(pesoMedioKG);
    }

    get id() { return this.#id; }
    get identificacao() { return this.#identificacao; }
    get qtdCabecas() { return this.#qtdCabecas; }

    calcularUnidadesAnimais() {
        return (this.#qtdCabecas * this.#pesoMedioKG) / 450;
    }

    toJSON() {
        return {
            id: this.#id,
            identificacao: this.#identificacao,
            qtdCabecas: this.#qtdCabecas,
            pesoMedioKg: this.#pesoMedioKG,
            unidadesAnimais: Number(this.calcularUnidadesAnimais().toFixed(2))
        };
    }
}

export class Piquete {
    #id;
    #nome;
    #areaHA;
    #forrageira;
    #status;
    #diasCiclo;
    #loteAtual;

    constructor(id, nome, areaHA, forrageira, status = 'pronto', diasCiclo = 0, loteAtual = null) {
        this.#id = id;
        this.#nome = nome;
        this.#areaHA = Number(areaHA);
        this.#forrageira = forrageira;
        this.#status = status;
        this.#diasCiclo = Number(diasCiclo);
        this.#loteAtual = loteAtual;
    }

    get nome() { return this.#nome; }
    get areaHA() { return this.#areaHA; }
    get status() { return this.#status; }
    get loteAtual() { return this.#loteAtual; }

    verificarAlertaSolo() {
        return this.#status === 'critico' ||
            (this.#status === 'em-uso' && this.#diasCiclo > this.#forrageira.diasOcupacaoMax);
    }

    toJSON() {
        const emPastejo = this.#status === 'em-uso' || this.#status === 'critico';
        return {
            id: this.#id,
            nome: this.#nome,
            areaHA: this.#areaHA,
            forrageira: this.#forrageira.nomePopular,
            status: this.verificarAlertaSolo() ? 'critico' : this.#status,
            diasCiclo: this.#diasCiclo,
            limiteDias: emPastejo ? this.#forrageira.diasOcupacaoMax : this.#forrageira.diasDescansoMin,
            alertaSolo: this.verificarAlertaSolo(),
            loteAtual: this.#loteAtual ? this.#loteAtual.toJSON() : null
        };
    }
}

export class Propriedade {
    #nomeFazenda;
    #piquetes = [];

    constructor(nomeFazenda) {
        this.#nomeFazenda = nomeFazenda;
    }

    adicionarPiquete(piquete) {
        this.#piquetes.push(piquete);
    }

    gerarDashboard() {
        const areaTotal = this.#piquetes.reduce((soma, p) => soma + p.areaHA, 0);

        const areaDescanso = this.#piquetes
            .filter(p => p.status === 'descanso' || p.status === 'pronto')
            .reduce((soma, p) => soma + p.areaHA, 0);

        const totalCabecas = this.#piquetes
            .filter(p => p.loteAtual !== null)
            .reduce((soma, p) => soma + p.loteAtual.qtdCabecas, 0);

        const totalUA = this.#piquetes
            .filter(p => p.loteAtual !== null)
            .reduce((soma, p) => soma + p.loteAtual.calcularUnidadesAnimais(), 0);

        return {
            fazenda: this.#nomeFazenda,
            areaTotalHA: Number(areaTotal.toFixed(1)),
            percentualRecuperacao: areaTotal > 0 ? Math.round((areaDescanso / areaTotal) * 100) : 0,
            totalCabecas,
            lotacaoMediaUA: areaTotal > 0 ? Number((totalUA / areaTotal).toFixed(1)) : 0,
            alertasCriticos: this.#piquetes.filter(p => p.verificarAlertaSolo()).map(p => p.nome),
            piquetes: this.#piquetes.map(p => p.toJSON())
        };
    }
}