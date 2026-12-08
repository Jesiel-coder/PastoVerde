import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import { banco } from './banco.js';
import { Forrageira, LoteBovino, Piquete, Propriedade } from './classes.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../frontend')));

// ROTA 1: Teste de disponibilidade da API
app.get('/api/teste', async (req, res) => {
  try {
    await banco.query('SELECT 1')
    res.json({online:true});
  } catch (erro) {
  res.status(503).json({ online: false, erro: 'PostgreSQL offline'});
  }
});

// ROTA 2: Busca dados no PostgreSQL, monta os objetos e devolve o dashboard + lotes livres
app.get('/api/dashboard', async (req, res) => {
  try {
    const propRes = await banco.query('SELECT * FROM propriedade LIMIT 1');
    const nomeFazenda = propRes.rows[0]?.nome_fazenda || 'Fazenda Santa Luzia';
    const fazenda = new Propriedade(nomeFazenda);

    const piqRes = await banco.query(`
      SELECT p.*, f.nome_popular, f.dias_ocupacao_max, f.dias_descanso_min,
             l.id_lote, l.identificacao AS lote_nome, l.qtd_cabecas, l.peso_medio_kg
      FROM piquete p
      JOIN forrageira f ON p.id_forrageira = f.id_forrageira
      LEFT JOIN lote_bovino l ON l.id_piquete_atual = p.id_piquete
      ORDER BY p.id_piquete
    `);

    for (const row of piqRes.rows) {
      const capim = Forrageira.criarPorNome(row);
      const lote = row.id_lote
        ? new LoteBovino(row.id_lote, row.lote_nome, row.qtd_cabecas, row.peso_medio_kg)
        : null;
      const piquete = new Piquete(row.id_piquete, row.nome, row.area_ha, capim, row.status, row.dias_ciclo, lote);
      fazenda.adicionarPiquete(piquete);
    }

    const livresRes = await banco.query(`
      SELECT id_lote AS id, identificacao, qtd_cabecas AS "qtdCabecas", peso_medio_kg AS "pesoMedioKg"
      FROM lote_bovino
      WHERE id_piquete_atual IS NULL
      ORDER BY id_lote
    `);

    res.json({
      ...fazenda.gerarDashboard(),
      lotesLivres: livresRes.rows
    });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 3: Cadastra um novo piquete no PostgreSQL
app.post('/api/piquetes', async (req, res) => {
  try {
    const { nome, areaHA, idForrageira } = req.body;
    const forrRes = await banco.query(
      'SELECT dias_descanso_min FROM forrageira WHERE id_forrageira = $1',
      [idForrageira]
    );
    const descanso = forrRes.rows[0]?.dias_descanso_min || 28;

    const novo = await banco.query(
      `INSERT INTO piquete (id_propriedade, id_forrageira, nome, area_ha, status, dias_ciclo)
       VALUES (1, $1, $2, $3, 'pronto', $4) RETURNING *`,
      [idForrageira, nome, areaHA, descanso]
    );
    res.status(201).json(novo.rows[0]);
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 4: Editar piquete (nome, área, capim, estado e dias no ciclo)
app.put('/api/piquetes/:id', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    const { nome, areaHA, idForrageira, status, diasCiclo } = req.body;

    await client.query('BEGIN');

    await client.query(
      `UPDATE piquete
       SET nome = COALESCE($1, nome),
           area_ha = COALESCE($2, area_ha),
           id_forrageira = COALESCE($3, id_forrageira),
           status = COALESCE($4, status),
           dias_ciclo = COALESCE($5, dias_ciclo)
       WHERE id_piquete = $6`,
      [nome, areaHA, idForrageira, status, diasCiclo, id]
    );

    if (status === 'descanso' || status === 'pronto') {
      await client.query(
        'UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1',
        [id]
      );
    }

    await client.query('COMMIT');
    res.json({ ok: true, mensagem: 'Piquete atualizado com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

// ROTA 5: Apagar piquete (libera eventual lote vinculado)
app.delete('/api/piquetes/:id', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');
    await client.query('UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1', [id]);
    await client.query('DELETE FROM historico_manejo WHERE id_piquete = $1', [id]);
    await client.query('DELETE FROM piquete WHERE id_piquete = $1', [id]);
    await client.query('COMMIT');
    res.json({ ok: true, mensagem: 'Piquete excluído com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

// ROTA 6: Alocar um lote existente ou criar um lote novo dentro de um piquete
app.post('/api/piquetes/:id/alocar', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    const { idLote, identificacao, qtdCabecas, pesoMedioKg } = req.body;

    await client.query('BEGIN');

    await client.query('UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1', [id]);

    let loteFinalId = Number(idLote);

    if (Number.isInteger(loteFinalId) && loteFinalId > 0) {
      await client.query(
        'UPDATE lote_bovino SET id_piquete_atual = $1 WHERE id_lote = $2',
        [id, loteFinalId]
      );
    } else {
      const colsRes = await client.query(`
        SELECT column_name FROM information_schema.columns
        WHERE table_name = 'lote_bovino'
      `);
      const cols = colsRes.rows.map(r => r.column_name);

      const campos = ['identificacao', 'qtd_cabecas', 'peso_medio_kg', 'id_piquete_atual'];
      const valores = [identificacao || 'Novo Lote', Number(qtdCabecas) || 20, Number(pesoMedioKg) || 450, id];

      if (cols.includes('id_propriedade')) {
        campos.push('id_propriedade');
        valores.push(1);
      }

      const placeholders = valores.map((_, idx) => `$${idx + 1}`).join(', ');
      const novoLote = await client.query(
        `INSERT INTO lote_bovino (${campos.join(', ')}) VALUES (${placeholders}) RETURNING id_lote`,
        valores
      );
      loteFinalId = novoLote.rows[0].id_lote;
    }

    await client.query(
      "UPDATE piquete SET status = 'em-uso', dias_ciclo = 1 WHERE id_piquete = $1",
      [id]
    );

    await client.query('SAVEPOINT sp_historico');
    try {
      const chkRes = await client.query(`
        SELECT pg_get_constraintdef(oid) AS def
        FROM pg_constraint
        WHERE conname = 'historico_manejo_acao_check'
      `);
      const def = chkRes.rows[0]?.def || '';
      const permitidos = [...def.matchAll(/'([^']+)'/g)].map(m => m[1]);
      const acaoValida = permitidos.find(v => v.includes('entrada')) || permitidos[0] || 'entrada';

      await client.query(
        `INSERT INTO historico_manejo (id_piquete, id_lote, acao, data_saida_prevista, data_saida_efetiva, observacao)
         VALUES ($1, $2, $3, CURRENT_TIMESTAMP + INTERVAL '6 days', CURRENT_TIMESTAMP, 'Entrada de lote no piquete')`,
        [id, loteFinalId, acaoValida]
      );
    } catch (eHist) {
      await client.query('ROLLBACK TO SAVEPOINT sp_historico');
    }

    await client.query('COMMIT');
    res.json({ ok: true, id_lote: loteFinalId, mensagem: 'Lote alocado com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

// ROTA 7: Registra a rotação de um piquete (opcionalmente movendo o lote para um piquete de destino)
app.post('/api/piquetes/:id/rotacionar', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    const { idPiqueteDestino } = req.body || {};

    await client.query('BEGIN');

    const infoRes = await client.query(`
      SELECT p.id_piquete, f.dias_descanso_min, l.id_lote
      FROM piquete p
      JOIN forrageira f ON p.id_forrageira = f.id_forrageira
      LEFT JOIN lote_bovino l ON l.id_piquete_atual = p.id_piquete
      WHERE p.id_piquete = $1
    `, [id]);

    if (infoRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ erro: 'Piquete não encontrado.' });
    }

    const { id_lote, dias_descanso_min } = infoRes.rows[0];

    await client.query(
      "UPDATE piquete SET status = 'descanso', dias_ciclo = 1 WHERE id_piquete = $1",
      [id]
    );

    if (id_lote && idPiqueteDestino) {
      await client.query(
        'UPDATE lote_bovino SET id_piquete_atual = $1 WHERE id_lote = $2',
        [idPiqueteDestino, id_lote]
      );
      await client.query(
        "UPDATE piquete SET status = 'em-uso', dias_ciclo = 1 WHERE id_piquete = $1",
        [idPiqueteDestino]
      );
    } else {
      await client.query(
        'UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1',
        [id]
      );
    }

    await client.query(
      `INSERT INTO historico_manejo (id_piquete, id_lote, acao, data_saida_prevista, data_saida_efetiva, observacao)
       VALUES ($1, $2, 'rotacao', CURRENT_TIMESTAMP + ($3 || ' days')::INTERVAL, CURRENT_TIMESTAMP, 'Rotação registrada via sistema')`,
      [id, id_lote || null, dias_descanso_min]
    );

    await client.query('COMMIT');
    res.json({ ok: true, mensagem: 'Rotação registrada com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

// ROTA 8: Consulta o histórico de manejo
app.get('/api/historico', async (req, res) => {
  try {
    const histRes = await banco.query(`
      SELECT h.*, p.nome AS piquete_nome, l.identificacao AS lote_nome
      FROM historico_manejo h
      JOIN piquete p ON h.id_piquete = p.id_piquete
      LEFT JOIN lote_bovino l ON h.id_lote = l.id_lote
      ORDER BY h.id_historico DESC
    `);
    res.json(histRes.rows);
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 9: Editar dados de um lote bovino
app.put('/api/lotes/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { identificacao, qtdCabecas, pesoMedioKg } = req.body;

    await banco.query(
      `UPDATE lote_bovino
       SET identificacao = COALESCE($1, identificacao),
           qtd_cabecas = COALESCE($2, qtd_cabecas),
           peso_medio_kg = COALESCE($3, peso_medio_kg)
       WHERE id_lote = $4`,
      [identificacao, qtdCabecas, pesoMedioKg, id]
    );

    res.json({ ok: true, mensagem: 'Lote atualizado com sucesso!' });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 10: Excluir um lote bovino
app.delete('/api/lotes/:id', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');
    await client.query('UPDATE historico_manejo SET id_lote = NULL WHERE id_lote = $1', [id]);
    await client.query('DELETE FROM lote_bovino WHERE id_lote = $1', [id]);
    await client.query('COMMIT');
    res.json({ ok: true, mensagem: 'Lote excluído com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

app.listen(3000, '0.0.0.0', () => {
  console.log('Servidor PastoVerde rodando na rede em http://0.0.0.0:3000');
});