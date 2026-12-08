//importa o postgreSQL
import pg from "pg";

//extrai o pagote do pg
const {Pool} = pg;

//cria e exporta (senha e usuario pra alterar dps)

export const banco = new Pool ({
    user: 'postgres',  //nome de usuario pra acessar o banco (pode e deve ser alterado)
    host: 'localhost',  //onde está rodando
    database: 'pastoverde', //nome do banco de dados
    password: 'postgres',    //senha do Postgres (pode e deve ser alterado)
    port: 5432,  //porta padrão do Postgres(pode ser alterado)
})  