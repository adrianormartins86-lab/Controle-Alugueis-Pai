-- ============================================================
-- Gestão de Aluguéis — app HTML/JS (pasta docs/)
-- Projeto Supabase: Diversos
--
-- O app do navegador/celular usa a chave PÚBLICA (publishable).
-- Ela não enxerga nenhuma tabela (RLS ligado, sem policies e sem
-- permissão para anon/authenticated). Tudo passa pelas funções
-- alug_*, que conferem a sessão (login + senha) antes de ler ou
-- gravar. As tabelas alugueis_* são as mesmas do Streamlit:
-- nenhum dado é movido nem apagado por este script.
-- ============================================================

-- ---------- 1) tabelas de apoio (privadas) ----------
create table if not exists public.alug_usuarios (
  id         bigint generated always as identity primary key,
  nome       text not null unique,
  senha_hash text not null,
  perfil     text not null default 'usuario' check (perfil in ('admin', 'usuario')),
  ativo      boolean not null default true,
  criado_em  timestamptz not null default now()
);
create table if not exists public.alug_sessoes (
  token     uuid primary key default gen_random_uuid(),
  usuario   text not null,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null
);
create table if not exists public.alug_tentativas (
  id       bigint generated always as identity primary key,
  usuario  text,
  aparelho text,
  em       timestamptz not null default now(),
  ok       boolean not null
);
alter table public.alug_usuarios   enable row level security;
alter table public.alug_sessoes    enable row level security;
alter table public.alug_tentativas enable row level security;

-- quem lançou / quando (rastreio) — colunas novas, os registros antigos ficam em branco
alter table public.alugueis_pagamentos add column if not exists lancado_por text not null default '';
alter table public.alugueis_pagamentos add column if not exists criado_em  timestamptz default now();
alter table public.alugueis_reajustes  add column if not exists lancado_por text not null default '';

-- trancar as tabelas para a chave pública (o Streamlit usa service_role e não é afetado)
alter table public.alugueis_lojas      enable row level security;
alter table public.alugueis_pagamentos enable row level security;
alter table public.alugueis_reajustes  enable row level security;
revoke all on public.alugueis_lojas, public.alugueis_pagamentos, public.alugueis_reajustes,
              public.alug_usuarios, public.alug_sessoes, public.alug_tentativas
  from anon, authenticated;

-- ---------- 2) helpers internos ----------
create or replace function public._alug_usuario(p_token uuid)
returns public.alug_usuarios
language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios;
begin
  select us.* into u
    from public.alug_sessoes s
    join public.alug_usuarios us on us.nome = s.usuario and us.ativo
   where s.token = p_token and s.expira_em > now();
  if not found then raise exception 'SESSAO_INVALIDA'; end if;
  return u;
end $$;

create or replace function public._alug_admin(p_token uuid)
returns public.alug_usuarios
language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios;
begin
  u := public._alug_usuario(p_token);
  if u.perfil <> 'admin' then raise exception 'Só o administrador pode fazer isso.'; end if;
  return u;
end $$;

-- ---------- 3) login ----------
-- lista de nomes para a tela de login (a pessoa escolhe o nome e digita a senha)
create or replace function public.alug_usuarios_login()
returns json language sql security definer set search_path = public as $$
  select coalesce(json_agg(nome order by nome), '[]'::json) from public.alug_usuarios where ativo
$$;

-- 5 senhas erradas no mesmo login + aparelho → 10 minutos sem entrar
create or replace function public.alug_login(p_nome text, p_senha text, p_aparelho text default '')
returns json language plpgsql security definer set search_path = public, extensions as $$
declare u public.alug_usuarios; v_falhas int; v_token uuid;
        v_nome text := btrim(coalesce(p_nome, '')); v_ap text := left(coalesce(p_aparelho, ''), 64);
begin
  select count(*) into v_falhas from public.alug_tentativas
   where lower(usuario) = lower(v_nome) and aparelho = v_ap and not ok and em > now() - interval '10 minutes';
  if v_falhas >= 5 then
    return json_build_object('erro', 'Muitas senhas erradas. Aguarde 10 minutos e tente de novo.');
  end if;

  select * into u from public.alug_usuarios where lower(nome) = lower(v_nome) and ativo;
  if not found or coalesce(p_senha, '') = '' or u.senha_hash <> extensions.crypt(p_senha, u.senha_hash) then
    insert into public.alug_tentativas (usuario, aparelho, ok) values (v_nome, v_ap, false);
    return json_build_object('erro', 'Usuário ou senha incorretos.');
  end if;

  -- acertou: zera as falhas deste aparelho
  delete from public.alug_tentativas where lower(usuario) = lower(v_nome) and aparelho = v_ap and not ok;
  delete from public.alug_tentativas where em < now() - interval '30 days';
  delete from public.alug_sessoes where expira_em < now();
  insert into public.alug_tentativas (usuario, aparelho, ok) values (u.nome, v_ap, true);
  insert into public.alug_sessoes (usuario, expira_em) values (u.nome, now() + interval '30 days')
    returning token into v_token;
  return json_build_object('token', v_token, 'usuario', u.nome, 'perfil', u.perfil);
end $$;

create or replace function public.alug_logout(p_token uuid)
returns void language sql security definer set search_path = public as $$
  delete from public.alug_sessoes where token = p_token
$$;

-- ---------- 4) leitura: tudo de uma vez (são poucas linhas) ----------
create or replace function public.alug_dados(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios;
begin
  u := public._alug_usuario(p_token);
  return json_build_object(
    'usuario', u.nome,
    'perfil',  u.perfil,
    'hoje',    (now() at time zone 'America/Sao_Paulo')::date,
    'lojas',   (select coalesce(json_agg(l order by l.loja), '[]'::json) from public.alugueis_lojas l),
    'pagamentos', (select coalesce(json_agg(json_build_object(
                     'id', p.id, 'loja', p.loja, 'dt_lcto', p.dt_lcto, 'referente', p.referente,
                     'dt_vcto', p.dt_vcto, 'valor_lcto', p.valor_lcto, 'valor_pago', p.valor_pago,
                     'observacao', p.observacao, 'lancado_por', p.lancado_por)
                   order by p.dt_lcto, p.id), '[]'::json) from public.alugueis_pagamentos p),
    'reajustes',  (select coalesce(json_agg(r order by r.data desc, r.id desc), '[]'::json) from public.alugueis_reajustes r)
  );
end $$;

-- ---------- 5) lançamentos ----------
-- p_registros: [{referente, dt_vcto, valor_lcto, valor_pago, observacao}]
create or replace function public.alug_salvar_demonstrativo(p_token uuid, p_loja int, p_dt_lcto date, p_registros jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios; n int;
begin
  u := public._alug_usuario(p_token);
  if not exists (select 1 from public.alugueis_lojas where loja = p_loja) then raise exception 'Imóvel não encontrado.'; end if;
  if p_dt_lcto is null then raise exception 'Data do lançamento obrigatória.'; end if;
  insert into public.alugueis_pagamentos (loja, dt_lcto, referente, dt_vcto, valor_lcto, valor_pago, observacao, lancado_por)
  select p_loja, p_dt_lcto, btrim(coalesce(r->>'referente', '')), nullif(r->>'dt_vcto', '')::date,
         coalesce(nullif(r->>'valor_lcto', '')::numeric, 0), coalesce(nullif(r->>'valor_pago', '')::numeric, 0),
         coalesce(r->>'observacao', ''), u.nome
    from jsonb_array_elements(coalesce(p_registros, '[]'::jsonb)) r;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Nada para salvar.'; end if;
  return n;
end $$;

create or replace function public.alug_editar_pagamento(p_token uuid, p_id bigint, p_dados jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios;
begin
  u := public._alug_usuario(p_token);
  update public.alugueis_pagamentos set
    dt_lcto    = coalesce(nullif(p_dados->>'dt_lcto', '')::date, dt_lcto),
    referente  = btrim(coalesce(p_dados->>'referente', referente)),
    dt_vcto    = nullif(p_dados->>'dt_vcto', '')::date,
    valor_lcto = coalesce(nullif(p_dados->>'valor_lcto', '')::numeric, 0),
    valor_pago = coalesce(nullif(p_dados->>'valor_pago', '')::numeric, 0),
    observacao = coalesce(p_dados->>'observacao', ''),
    lancado_por = u.nome
  where id = p_id;
  if not found then raise exception 'Lançamento não encontrado.'; end if;
end $$;

create or replace function public.alug_excluir_pagamento(p_token uuid, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._alug_usuario(p_token);
  delete from public.alugueis_pagamentos where id = p_id;
end $$;

-- limpeza geral (só admin, precisa digitar LIMPAR)
create or replace function public.alug_limpar_pagamentos(p_token uuid, p_confirma text)
returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform public._alug_admin(p_token);
  if p_confirma <> 'LIMPAR' then raise exception 'Digite LIMPAR para confirmar.'; end if;
  delete from public.alugueis_pagamentos where id >= 0;
  get diagnostics n = row_count;
  return n;
end $$;

-- ---------- 6) imóveis ----------
-- p_dados.loja vazio = cadastrar novo (próximo número)
create or replace function public.alug_salvar_loja(p_token uuid, p_dados jsonb)
returns int language plpgsql security definer set search_path = public as $$
declare v_loja int := nullif(p_dados->>'loja', '')::int;
begin
  perform public._alug_usuario(p_token);
  if v_loja is null then
    select coalesce(max(loja), 0) + 1 into v_loja from public.alugueis_lojas;
    insert into public.alugueis_lojas (loja) values (v_loja);
  end if;
  update public.alugueis_lojas set
    responsavel         = btrim(coalesce(p_dados->>'responsavel', '')),
    aluguel_atual       = coalesce(nullif(p_dados->>'aluguel_atual', '')::numeric, 0),
    dia_vcto            = greatest(1, least(31, coalesce(nullif(p_dados->>'dia_vcto', '')::int, 1))),
    dia_pgto            = nullif(nullif(p_dados->>'dia_pgto', ''), '0')::int,
    assinatura_contrato = nullif(p_dados->>'assinatura_contrato', '')::date,
    vencimento_contrato = nullif(p_dados->>'vencimento_contrato', '')::date,
    proximo_reajuste    = nullif(p_dados->>'proximo_reajuste', '')::date,
    indice_reajuste     = coalesce(p_dados->>'indice_reajuste', ''),
    debito_geral        = coalesce(nullif(p_dados->>'debito_geral', '')::numeric, 0),
    caucao              = coalesce(nullif(p_dados->>'caucao', '')::numeric, 0),
    observacao          = coalesce(p_dados->>'observacao', '')
  where loja = v_loja;
  if not found then raise exception 'Imóvel não encontrado.'; end if;
  return v_loja;
end $$;

create or replace function public.alug_excluir_loja(p_token uuid, p_loja int)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._alug_admin(p_token);
  delete from public.alugueis_lojas where loja = p_loja;
end $$;

-- ---------- 7) reajustes ----------
create or replace function public.alug_reajuste(p_token uuid, p_loja int, p_data date, p_indice text,
                                                 p_percentual numeric, p_proximo_reajuste date default null)
returns json language plpgsql security definer set search_path = public as $$
declare u public.alug_usuarios; v_ant numeric; v_novo numeric;
begin
  u := public._alug_usuario(p_token);
  if coalesce(p_percentual, 0) = 0 then raise exception 'Informe o percentual.'; end if;
  select aluguel_atual into v_ant from public.alugueis_lojas where loja = p_loja for update;
  if not found then raise exception 'Imóvel não encontrado.'; end if;
  v_novo := round(v_ant * (1 + p_percentual / 100), 2);
  insert into public.alugueis_reajustes (loja, data, indice, percentual, valor_anterior, valor_novo, lancado_por)
  values (p_loja, coalesce(p_data, current_date), coalesce(p_indice, ''), p_percentual, v_ant, v_novo, u.nome);
  update public.alugueis_lojas
     set aluguel_atual = v_novo, proximo_reajuste = coalesce(p_proximo_reajuste, proximo_reajuste)
   where loja = p_loja;
  return json_build_object('anterior', v_ant, 'novo', v_novo);
end $$;

create or replace function public.alug_excluir_reajuste(p_token uuid, p_id bigint)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform public._alug_usuario(p_token);
  delete from public.alugueis_reajustes where id = p_id;
end $$;

-- ---------- 8) usuários ----------
create or replace function public.alug_usuarios_lista(p_token uuid)
returns json language plpgsql security definer set search_path = public as $$
begin
  perform public._alug_admin(p_token);
  return (select coalesce(json_agg(json_build_object('id', id, 'nome', nome, 'perfil', perfil, 'ativo', ativo) order by nome), '[]'::json)
            from public.alug_usuarios);
end $$;

-- p_id nulo = novo usuário (senha obrigatória); p_senha vazia = mantém a atual
create or replace function public.alug_salvar_usuario(p_token uuid, p_id bigint, p_nome text, p_perfil text,
                                                       p_ativo boolean, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare u public.alug_usuarios; v_nome text := btrim(coalesce(p_nome, '')); v_hash text; v_antigo text;
begin
  u := public._alug_admin(p_token);
  if v_nome = '' then raise exception 'Informe o nome.'; end if;
  if p_perfil not in ('admin', 'usuario') then raise exception 'Perfil inválido.'; end if;
  if coalesce(p_senha, '') <> '' then
    if length(p_senha) < 6 then raise exception 'A senha precisa ter pelo menos 6 caracteres.'; end if;
    v_hash := extensions.crypt(p_senha, extensions.gen_salt('bf', 10));
  end if;
  if p_id is null then
    if v_hash is null then raise exception 'Defina a senha do novo usuário.'; end if;
    insert into public.alug_usuarios (nome, senha_hash, perfil, ativo) values (v_nome, v_hash, p_perfil, coalesce(p_ativo, true));
  else
    if p_id = u.id and (p_perfil <> 'admin' or not p_ativo) then
      raise exception 'Você não pode tirar o seu próprio acesso de administrador.';
    end if;
    select nome into v_antigo from public.alug_usuarios where id = p_id;
    update public.alug_usuarios set nome = v_nome, perfil = p_perfil, ativo = p_ativo,
           senha_hash = coalesce(v_hash, senha_hash) where id = p_id;
    update public.alug_sessoes set usuario = v_nome where usuario = v_antigo;
    -- senha trocada ou usuário inativado: derruba as sessões dele (menos a minha)
    if v_hash is not null or not p_ativo then
      delete from public.alug_sessoes where usuario = v_nome and token <> p_token;
    end if;
  end if;
end $$;

-- qualquer usuário troca a própria senha
create or replace function public.alug_trocar_senha(p_token uuid, p_atual text, p_nova text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare u public.alug_usuarios;
begin
  u := public._alug_usuario(p_token);
  if u.senha_hash <> extensions.crypt(coalesce(p_atual, ''), u.senha_hash) then raise exception 'Senha atual incorreta.'; end if;
  if length(coalesce(p_nova, '')) < 6 then raise exception 'A senha nova precisa ter pelo menos 6 caracteres.'; end if;
  update public.alug_usuarios set senha_hash = extensions.crypt(p_nova, extensions.gen_salt('bf', 10)) where id = u.id;
  delete from public.alug_sessoes where usuario = u.nome and token <> p_token;
end $$;

-- ---------- 9) permissões: a chave pública só chama estas funções ----------
revoke all on function public._alug_usuario(uuid), public._alug_admin(uuid) from public, anon, authenticated;
grant execute on function
  public.alug_usuarios_login(),
  public.alug_login(text, text, text),
  public.alug_logout(uuid),
  public.alug_dados(uuid),
  public.alug_salvar_demonstrativo(uuid, int, date, jsonb),
  public.alug_editar_pagamento(uuid, bigint, jsonb),
  public.alug_excluir_pagamento(uuid, bigint),
  public.alug_limpar_pagamentos(uuid, text),
  public.alug_salvar_loja(uuid, jsonb),
  public.alug_excluir_loja(uuid, int),
  public.alug_reajuste(uuid, int, date, text, numeric, date),
  public.alug_excluir_reajuste(uuid, bigint),
  public.alug_usuarios_lista(uuid),
  public.alug_salvar_usuario(uuid, bigint, text, text, boolean, text),
  public.alug_trocar_senha(uuid, text, text)
to anon, authenticated;

-- ---------- 10) primeiro usuário ----------
-- ANTES DE RODAR: troque SUA_SENHA_AQUI (linha abaixo) pela sua senha, mínimo 6 caracteres.
-- Não faça commit deste arquivo com a senha preenchida (o repositório é público).
-- Depois entre com "Administrador" e cadastre o usuário do seu pai em Mais › Usuários.
do $$
declare v_senha text := 'SUA_SENHA_AQUI';
begin
  if v_senha = 'SUA_' || 'SENHA_AQUI' or length(v_senha) < 6 then
    raise exception 'Troque SUA_SENHA_AQUI pela sua senha (mínimo 6 caracteres) antes de rodar.';
  end if;
  insert into public.alug_usuarios (nome, senha_hash, perfil)
  values ('Administrador', extensions.crypt(v_senha, extensions.gen_salt('bf', 10)), 'admin')
  on conflict (nome) do nothing;
end $$;
