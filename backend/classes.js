export class Forrageira {
    #id;
    #nomePopular;
    #diasOcupacaoMax;
    #diasDescansoMin;

    constructor (id, nomePopular, diasOcupacaoMax, diasDescansoMin) {
        if (new.target === Forrageira) {
            throw new Error("Instancie uma espécie específica (Braquiaria, Mombaca ou Massai).");
        }
        this.#id = id;
        this.#nomePopular = nomePopular;
        this.#diasOcupacaoMax = diasOcupacaoMax;
        this.#diasDescansoMin = diasDescansoMin;
    }

    //getters

    get id() {return this.#id;}
    get nomePopular() {return this.#nomePopular;}
    get diasOcupacaoMax() {return this.#diasOcupacaoMax;}
    get diasDescansoMin() {return this.#diasDescansoMin;}


    // metodo estatico (le a linha do banco)

    static criarPorNome(linhaDoBanco) {
        const nome = linhaDoBanco.nome_popular.toLowerCase();
        if (nome.includes('mombaça')) {
            return new Mombaca(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min);
        }
        if (nome.includes('massai')) {
            return new Massai(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min);
        }
        return new Braquiaria(linhaDoBanco.id_forrageira, linhaDoBanco.dias_ocupacao_max, linhaDoBanco.dias_descanso_min)
    }
}

//classes filhas de forrageira

export class Braquiaria extends Forrageira {
    constructor(id, ocupacao = 6, descanso = 28) {
        super(id, 'Braquiaria Brizhanta', ocupacao, descanso);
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

//encapsulamento e calculo zootecnico

export class LoteBovino {
    #id;
    #identificacao;
    #qtdCabecas;
    #pesoMedioKG;

    constructor(id, identificacao, qtdCabecas, pesoMedioKG) {
    //impedir igual a 0
    if (qtdCabecas <= 0 || pesoMedioKG <= 0) {
        throw new Error("Quantidade de cabeças e peso médio devem ser maiores que zero.");
        }
    this.#id = id;
    this.#identificacao = identificacao;
    this.#qtdCabecas = Number(qtdCabecas);
    this.#pesoMedioKG = Number(pesoMedioKG);
    }

    get id() {return this.#id;}
    get identificacao() {return this.#identificacao;}
    get qtdCabecas() {return this.#qtdCabecas;}

    //regra Zootecnica 1 UA = 450 kg de peso vivo
    calcularUnidadesAnimais() {
        return (this.#qtdCabecas * this.#pesoMedioKG) / 450;
    }

    //preparar pra virar json pra api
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

//composição e regras de manejo

export class Piquete {
    #id;
    #nome;
    #areaHA;
    #forrageira; 
    #status;
    #diasCiclo;
    #loteAtual; //recebe um objeto da classe lotebovino

    constructor(id, nome, areaHA, forrageira, status = 'pronto', diasCiclo = 0, loteAtual = null) {
        this.#id = id;
        this.#nome = nome;
        this.#areaHA = Number(areaHA);
        this.#forrageira = forrageira;
        this.#status = status;
        this.#diasCiclo = Number(diasCiclo);
        this.#loteAtual = loteAtual;
    }
    get nome()  {return this.#nome;}
    get areaHA() {return this.#areaHA;} 
    get status()  {return this.#status;}
    get loteAtual() {return this.#loteAtual;}

    //verificar se o gado já pasosu o limite de dias daquele capim

    verificarAlertaSolo() {
        return this.#status === 'critico' ||
        (this.#status === 'em-uso'&& this.#diasCiclo > this.#forrageira.diasOcupacaoMax);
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

//agregação e indicadores gerais 
    export class Propriedade {
        #nomeFazenda;
        #piquetes = [];
        
        constructor(nomeFazenda) {
            this.#nomeFazenda = nomeFazenda;
        }

        adicionarPiquete(piquete) {
            this.#piquetes.push(piquete);
        }

//gerar dashboard
        gerarDashboard() {
            const areaTotal = this.#piquetes.reduce((soma, p) => soma + p.areaHA, 0); //.reduce percorre a array acumulando as somas das areas

            const areaDescanso = this.#piquetes
                .filter(p => p.status === 'descanso' || p.status === 'pronto')
                .reduce((soma, p) => soma + p.areaHA, 0);   //.filter pega só quem estão descansando ou prontos depos soam a area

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