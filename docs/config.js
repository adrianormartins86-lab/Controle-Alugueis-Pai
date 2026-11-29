// Configuração do Supabase (projeto "Diversos" — o mesmo do app da lanchonete).
// A chave abaixo é a PÚBLICA (publishable) — pode ficar no GitHub sem problema:
// ela não enxerga nenhuma tabela, só consegue chamar as funções alug_* do banco,
// e todas (menos o login) exigem estar logado.
window.CONFIG = {
  SUPABASE_URL: "https://suxapeixgfkyfvkfcgan.supabase.co",
  SUPABASE_KEY: "sb_publishable_gJNSknn_Tl75pkq5TURCZA_Pqr0ThS5",
  VERSAO: "1.0.1",
};
