# Gestão de Aluguéis — app HTML/JS (pasta docs)

App para celular e computador (instalável, PWA) que substitui o antigo `app.py` em Streamlit.
Usa **as mesmas tabelas** do Supabase (projeto Diversos): `alugueis_lojas`, `alugueis_pagamentos`
e `alugueis_reajustes` — nenhum lançamento é movido nem apagado.

## Telas

| Tela | O que faz |
|---|---|
| Painel | Recebido no mês, aluguel esperado, total pendente, créditos; situação de cada imóvel; avisos de contrato vencendo e reajuste chegando (60 dias) |
| Lançar | Demonstrativo mensal: Entradas e Recebido (descrição + valor livres, botões rápidos Aluguel/IPTU/Água...), saldo do mês anterior, pendente/crédito, OBS, PDF e lista do que já foi lançado no mês (tocar para corrigir/excluir) |
| Extrato | Por imóvel, com período (Tudo / Últimos 3 meses / Este ano / datas), saldo acumulado, PDF em paisagem |
| Pendências | Quem está devendo, quanto (≈ quantos aluguéis), último recebimento, PDF geral |
| Reajustes | Aplica % pelo índice do contrato e já passa o próximo reajuste para +12 meses; histórico |
| Imóveis | Cadastro/edição; Limpeza geral (só administrador) |
| Usuários | Só administrador |

No celular: menu no rodapé (Reajustes, Imóveis e Usuários ficam em **Mais**). No computador: menu lateral
azul-marinho, que recolhe para só os ícones (botão ☰). No celular, os PDFs podem ser enviados direto
pelo WhatsApp/e-mail.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `index.html` | As telas |
| `style.css` | Visual (mesma base do app da lanchonete, letra maior e mais forte) |
| `app.js` | Login, conexão com o banco, navegação, cálculo de saldo |
| `telas.js` | Painel, Lançar, Extrato, Pendências, Reajustes, Imóveis, Usuários |
| `pdf.js` | PDFs (Demonstrativo, Extrato, Pendências) — jsPDF em `vendor/` |
| `config.js` | Endereço do Supabase e a chave **pública** |
| `manifest.json`, `sw.js`, `icons/` | Instalação como app |
| `../sql/01_app_web.sql` | Funções `alug_*` do banco, login e o primeiro usuário |

## Segurança

A chave em `config.js` é a pública. Ela **não lê nenhuma tabela** (RLS ligado, sem policies, sem permissão).
Tudo passa pelas funções `alug_*`, que exigem login. Senhas em bcrypt; 5 senhas erradas no mesmo
aparelho = 10 minutos bloqueado; "manter conectado" por 30 dias.

## Como atualizar

1. Edite o arquivo aqui no GitHub e faça o commit.
2. Em ~1 minuto o GitHub Pages publica. No celular, feche e abra o app (às vezes 2 vezes).
3. Ao mexer no visual ou na lógica, aumente a `VERSAO` em `config.js` e o `CACHE` em `sw.js`
   (ex.: `alugueis-v2`) para forçar o celular a pegar a versão nova.
