# 1.1b · Conferir o login local

Use depois de o Claude entregar a 1.1b. A janela do aplicativo ainda ficará vazia. O teste cria uma conta fictícia no banco local e mantém o token apenas na memória durante a execução. Não use dados reais.

Abra dois terminais na pasta que contém ROADMAP.md. Se usar fish, digite `bash` em cada terminal antes dos blocos abaixo. Se algo falhar, pare e traga a mensagem de erro sem credenciais.

## Terminal 1

```bash
npm ci && npm run typecheck && npm run build && npm run test:server && npm run dev:server
```

Espere zero falhas e a mensagem de servidor pronto na porta 3000. Mantenha o terminal aberto.

## Terminal 2

Copie o bloco inteiro, incluindo a última linha NODE. A verificação usa o Node já instalado e imprime apenas os resultados.

```bash
node --input-type=module <<'NODE'
import { randomUUID } from 'node:crypto';
import { strict as assert } from 'node:assert';
const conta = { username: 'teste_' + randomUUID().slice(0, 8), password: 'Exemplo ficticio 123' };
async function testar(rotulo, rota, esperado, dados, token) {
  const headers = {};
  if (dados) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const r = await fetch('http://127.0.0.1:3000' + rota, {
    method: dados ? 'POST' : 'GET', headers, body: JSON.stringify(dados),
    redirect: 'error', signal: AbortSignal.timeout(10000)
  });
  console.log(rotulo, r.status);
  assert.equal(r.status, esperado, rotulo + ' deveria retornar ' + esperado);
  return r.json();
}
const cadastro = await testar('Cadastro', '/auth/register', 201, conta);
await testar('Sem sessão', '/auth/me', 401);
await testar('Senha incorreta', '/auth/login', 401, {...conta, password:'Outra senha ficticia'});
const login = await testar('Login', '/auth/login', 200, conta);
assert.ok(login.tokenType === 'Bearer' && login.expiresIn === 900 && typeof login.accessToken === 'string' && login.accessToken.length > 0, 'Resposta de login incompleta');
const perfil = await testar('Minha conta', '/auth/me', 200, undefined, login.accessToken);
assert.ok(perfil.user?.id === cadastro.user.id && perfil.user.username === conta.username && login.user?.id === cadastro.user.id, 'A conta retornada não confere');
const saude = await testar('Servidor', '/health', 200);
assert.ok(saude.status === 'ok');
console.log('Login e consulta da conta confirmados.');
NODE
```

Espere **201, 401, 401, 200, 200 e 200**, nessa ordem. Os dois 401 confirmam que o servidor recusou o acesso sem sessão e a senha incorreta. Se aparecer 429, aguarde o limite de 15 minutos antes de repetir.

No terminal 1, encerre com Ctrl+C. O cadastro permanece. Nesta fase, cada token dura 15 minutos e também perde a validade ao reiniciar o servidor. A suíte automática deve conferir os dois casos.

No terminal 2, rode `git status -sb`. Envie à Chefe o resumo do Claude, os resultados e a lista de arquivos alterados. Não envie senhas, tokens ou arquivos do banco. Aguarde a revisão antes do commit.
