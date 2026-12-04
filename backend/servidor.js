import express from 'express';
import cors from 'cors';
import {banco} from './banco.js';
import {Forrageira, LoteBovino, Piquete, Propriedade} from './classes.js';

const app = express();

//midllewares obrigatorios

app.use(cors());  // Libera o Front-End para acessar esta API sem bloqueio do navegador
app.use(express.json()); // Faz o Express entender dados enviados em formato JSON no req.body

//ROTA 1 (não depende do banco estar ligado)
app.get('/api/teste', (req, res) => {
  res.json({ mensagem: 'Servidor PastoVerde funcionando perfeitamente!' });
});

//ROTA 2 (busca dados nos postgreSQL monta os objetos e devolve o dashboard
app.get('/api/dashboard', async (req, res) => {
  try {
    // 1. Busca o nome da fazenda no banco
    const propRes = await banco.query('SELECT * FROM propriedade LIMIT 1');
    const fazenda = new Propriedade(propRes.rows[0].nome_fazenda);

    // 2. Busca todos os piquetes juntando (JOIN) com forrageira e lote_bovino
    const piqRes = await banco.query(`
      SELECT p.*, f.nome_popular, f.dias_ocupacao_max, f.dias_descanso_min,
             l.id_lote, l.identificacao AS lote_nome, l.qtd_cabecas, l.peso_medio_kg
      FROM piquete p
      JOIN forrageira f ON p.id_forrageira = f.id_forrageira
      LEFT JOIN lote_bovino l ON l.id_piquete_atual = p.id_piquete
      ORDER BY p.id_piquete
    `);

    // 3. Transforma cada linha do banco em instâncias reais das classes
    for (const row of piqRes.rows) {
      const capim = Forrageira.criarPorNome(row);
      const lote = row.id_lote
        ? new LoteBovino(row.id_lote, row.lote_nome, row.qtd_cabecas, row.peso_medio_kg)
        : null;
      const piquete = new Piquete(row.id_piquete, row.nome, row.area_ha, capim, row.status, row.dias_ciclo, lote);

      fazenda.adicionarPiquete(piquete);
    }

    // 4. Devolve o resultado calculado pela classe Propriedade
    res.json(fazenda.gerarDashboard());
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// ROTA 3: Cadastra um novo piquete no PostgreSQL ($1, $2, $3 protegem contra SQL Injection)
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

// ROTA 4: Registra a troca/rotação de um piquete (:id é um parâmetro dinâmico na URL)
app.post('/api/piquetes/:id/rotacionar', async (req, res) => {
  try {
    const { id } = req.params;
    await banco.query("UPDATE piquete SET status = 'descanso', dias_ciclo = 1 WHERE id_piquete = $1", [id]);
    await banco.query("UPDATE lote_bovino SET id_piquete_atual = NULL WHERE id_piquete_atual = $1", [id]);
    res.json({ ok: true, mensagem: 'Rotação registrada com sucesso!' });
  } catch (erro) {
    res.status(500).json({ erro: erro.message });
  }
});

// Liga o servidor na porta 3000
app.listen(3000, () => {
  console.log('Servidor PastoVerde rodando em http://localhost:3000');
});