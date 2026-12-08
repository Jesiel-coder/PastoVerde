CREATE TABLE propriedade (
    id_propriedade SERIAL PRIMARY KEY,
    nome_fazenda VARCHAR(120) NOT NULL
);

CREATE TABLE forrageira (
    id_forrageira SERIAL PRIMARY KEY,
    nome_popular VARCHAR(100) NOT NULL,
    dias_ocupacao_max INT NOT NULL CHECK (dias_ocupacao_max > 0),
    dias_descanso_min INT NOT NULL CHECK (dias_descanso_min > 0)
);

CREATE TABLE piquete (
    id_piquete SERIAL PRIMARY KEY,
    id_propriedade INT NOT NULL REFERENCES propriedade(id_propriedade) ON DELETE CASCADE,
    id_forrageira INT NOT NULL REFERENCES forrageira(id_forrageira),
    nome VARCHAR(120) NOT NULL,
    area_ha NUMERIC(10, 2) NOT NULL CHECK (area_ha > 0),
    status VARCHAR(30) NOT NULL DEFAULT 'pronto'
        CHECK (status IN ('pronto', 'em-uso', 'descanso', 'critico')),
    dias_ciclo INT NOT NULL DEFAULT 0 CHECK (dias_ciclo >= 0)
);

CREATE TABLE lote_bovino (
    id_lote SERIAL PRIMARY KEY,
    identificacao VARCHAR(120) NOT NULL,
    qtd_cabecas INT NOT NULL CHECK (qtd_cabecas > 0),
    peso_medio_kg NUMERIC(10, 2) NOT NULL CHECK (peso_medio_kg > 0),
    id_piquete_atual INT UNIQUE REFERENCES piquete(id_piquete) ON DELETE SET NULL
);

CREATE TABLE historico_manejo (
    id_historico SERIAL PRIMARY KEY,
    id_piquete INT NOT NULL REFERENCES piquete(id_piquete) ON DELETE CASCADE,
    id_lote INT REFERENCES lote_bovino(id_lote) ON DELETE SET NULL,
    acao VARCHAR(30) NOT NULL CHECK (acao IN ('entrada', 'rotacao', 'saida')),
    data_entrada TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    data_saida_prevista TIMESTAMP,
    data_saida_efetiva TIMESTAMP,
    observacao TEXT
);