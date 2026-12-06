INSERT INTO propriedade (nome_fazenda)
VALUES ('Fazenda Santa Luzia');

INSERT INTO forrageira (nome_popular, dias_ocupacao_max, dias_descanso_min)
VALUES
    ('Braquiária Brizantha', 6, 28),
    ('Capim Mombaça', 5, 30),
    ('Capim Massai', 7, 28);

INSERT INTO piquete (id_propriedade, id_forrageira, nome, area_ha, status, dias_ciclo)
VALUES
    (1, 1, 'Piquete 01 - Açude', 4.5, 'critico', 7),
    (1, 2, 'Piquete 02 - Serrinha', 5.0, 'pronto', 32),
    (1, 3, 'Piquete 03 - Curral', 3.8, 'descanso', 14),
    (1, 1, 'Piquete 04 - Mata', 6.0, 'em-uso', 3);

INSERT INTO lote_bovino (identificacao, qtd_cabecas, peso_medio_kg, id_piquete_atual)
VALUES
    ('Lote Nelore', 38, 420.00, 1),
    ('Lote Bezerros', 25, 210.00, 4);

INSERT INTO historico_manejo (id_piquete, id_lote, acao, data_saida_prevista, observacao)
VALUES
    (1, 1, 'entrada', CURRENT_TIMESTAMP + INTERVAL '6 days', 'Entrada inicial no Piquete 01 - Açude'),
    (4, 2, 'entrada', CURRENT_TIMESTAMP + INTERVAL '7 days', 'Entrada inicial no Piquete 04 - Mata');