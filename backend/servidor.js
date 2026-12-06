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

// Entrega os arquivos da pasta frontend automaticamente em http://localhost:3000
app.use(express.static(path.join(__dirname, '../frontend')));

// ROTA 1: Teste de disponibilidade da API
app.get('/api/teste', (req, res) => {
  res.json({ mensagem: 'Servidor PastoVerde funcionando perfeitamente!' });
});

// ROTA 2: Busca dados no PostgreSQL, monta os objetos e devolve o dashboard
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

    res.json(fazenda.gerarDashboard());
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 3: Cadastra um novo piquete no PostgreSQL
app.post('/api/piquetes', async (req, res) => {
  try {
    const { nome, areaHA, idForrageira } = req.body;
    const novo = await banco.query(
      `INSERT INTO piquete (id_propriedade, id_forrageira, nome, area_ha, status, dias_ciclo)
       VALUES (1, $1, $2, $3, 'pronto', 30) RETURNING *`,
      [idForrageira, nome, areaHA]
    );
    res.status(201).json(novo.rows[0]);
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 4: Registra a rotação de um piquete e grava no histórico de manejo
app.post('/api/piquetes/:id/rotacionar', async (req, res) => {
  const client = await banco.connect();
  try {
    const { id } = req.params;
    await client.query('BEGIN');

    // Busca o lote atual e o tempo mínimo de descanso da forrageira do piquete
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

    await client.query(
      "UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1",
      [id]
    );

    await client.query(
      `INSERT INTO historico_manejo (id_piquete, id_lote, acao, data_saida_prevista, data_saida_efetiva, observacao)
       VALUES ($1, $2, 'rotacao', CURRENT_TIMESTAMP + ($3 || ' days')::INTERVAL, CURRENT_TIMESTAMP, 'Rotação registrada via sistema')`,
      [id, id_lote || null, dias_descanso_min]
    );

    await client.query('COMMIT');
    res.json({ ok: true, mensagem: 'Rotação e histórico registrados com sucesso!' });
  } catch (erro) {
    await client.query('ROLLBACK');
    res.status(500).json({ erro: erro.message });
  } finally {
    client.release();
  }
});

// ROTA 5: Consulta o histórico de manejo (RF06)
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

app.listen(3000, () => {
  console.log('Servidor PastoVerde rodando em http://localhost:3000');
});