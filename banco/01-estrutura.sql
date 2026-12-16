-- =====================================================================
-- Caronas Itamaraty: estrutura do banco (etapa 2)
-- Cole este arquivo inteiro no SQL Editor do Supabase e toque em "Run".
-- Toda tabela já nasce com RLS ligada: ninguém lê nem escreve nada
-- além do que as regras ("policies") abaixo deixam.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Tabelas
-- ---------------------------------------------------------------------

-- Perfil de cada pessoa (o id é o mesmo do login)
create table public.perfil (
  id                uuid primary key references auth.users(id) on delete cascade,
  nome              text not null check (char_length(nome) between 2 and 60),
  foto              text,
  eh_moderador      boolean not null default false,
  suspenso          boolean not null default false,
  aceitou_termos_em timestamptz,
  confirmou_18_em   timestamptz,
  criado_em         timestamptz not null default now()
);

-- Telefone com WhatsApp: separado do perfil para nunca aparecer em público
create table public.contato (
  perfil            uuid primary key references public.perfil(id) on delete cascade,
  telefone_whatsapp text not null check (telefone_whatsapp ~ '^[0-9]{10,13}$')
);

create table public.veiculo (
  id      bigint generated always as identity primary key,
  dono    uuid not null references public.perfil(id) on delete cascade,
  tipo    text not null check (tipo in ('carro', 'moto', 'caminhonete')),
  modelo  text check (char_length(modelo) <= 40),
  cor     text check (char_length(cor) <= 20)
);

-- Cidades e povoados
create table public.lugar (
  id                     bigint generated always as identity primary key,
  nome                   text not null unique,
  tipo                   text not null check (tipo in ('cidade', 'povoado')),
  cidade_de_referencia   bigint references public.lugar(id)
);

-- Distância entre duas cidades (vale para os dois sentidos)
create table public.rota (
  id           bigint generated always as identity primary key,
  lugar_a      bigint not null references public.lugar(id) on delete cascade,
  lugar_b      bigint not null references public.lugar(id) on delete cascade,
  distancia_km numeric(6,1) not null check (distancia_km > 0),
  check (lugar_a < lugar_b),   -- guarda cada par uma vez só
  unique (lugar_a, lugar_b)
);

-- Configuração geral do app (só uma linha)
create table public.configuracao (
  id                  int primary key default 1 check (id = 1),
  valor_por_km        numeric(6,2) not null default 0.30 check (valor_por_km > 0),
  teto_multiplicador  numeric(4,2) not null default 1.5  check (teto_multiplicador >= 1)
);

create table public.viagem (
  id              bigint generated always as identity primary key,
  motorista       uuid not null references public.perfil(id) on delete cascade,
  veiculo         bigint references public.veiculo(id) on delete set null,
  origem          bigint not null references public.lugar(id),
  destino         bigint not null references public.lugar(id),
  paradas         bigint[] not null default '{}',
  data_hora       timestamptz not null,
  vagas_total     int not null check (vagas_total between 1 and 8),
  vagas_livres    int not null check (vagas_livres >= 0),
  ponto_encontro  text check (char_length(ponto_encontro) <= 120),
  preco_vaga      numeric(7,2) check (preco_vaga >= 0),
  leva_carga      boolean not null default false,
  observacoes     text check (char_length(observacoes) <= 300),
  cancelada_em    timestamptz,
  criada_em       timestamptz not null default now(),
  check (origem <> destino),
  check (vagas_livres <= vagas_total)
);

create table public.pedido_mural (
  id               bigint generated always as identity primary key,
  passageiro       uuid not null references public.perfil(id) on delete cascade,
  origem           bigint not null references public.lugar(id),
  destino          bigint not null references public.lugar(id),
  data             date not null,
  vagas            int not null default 1 check (vagas between 1 and 8),
  valor_oferecido  numeric(7,2) check (valor_oferecido >= 0),
  leva_carga       boolean not null default false,
  observacoes      text check (char_length(observacoes) <= 300),
  situacao         text not null default 'aberto' check (situacao in ('aberto', 'atendido', 'cancelado')),
  criado_em        timestamptz not null default now(),
  check (origem <> destino)
);

create table public.reserva (
  id                      bigint generated always as identity primary key,
  viagem                  bigint not null references public.viagem(id) on delete cascade,
  passageiro              uuid not null references public.perfil(id) on delete cascade,
  pedido_mural            bigint references public.pedido_mural(id) on delete set null,
  vagas                   int not null default 1 check (vagas between 1 and 8),
  valor_proposto          numeric(7,2) check (valor_proposto >= 0),
  proposto_por            text not null check (proposto_por in ('motorista', 'passageiro')),
  contrapropostas_feitas  int not null default 0 check (contrapropostas_feitas between 0 and 2),
  situacao                text not null default 'pendente'
                          check (situacao in ('pendente', 'contraproposta', 'aceita', 'recusada', 'cancelada', 'nao_apareceu')),
  cancelada_por           uuid references public.perfil(id) on delete set null,
  cancelada_em            timestamptz,
  faltou                  uuid references public.perfil(id) on delete set null,
  criada_em               timestamptz not null default now()
);

create table public.avaliacao (
  id                 bigint generated always as identity primary key,
  reserva            bigint references public.reserva(id) on delete set null,
  quem_avaliou       uuid references public.perfil(id) on delete set null,
  quem_foi_avaliado  uuid references public.perfil(id) on delete cascade,
  estrelas           int not null check (estrelas between 1 and 5),
  criada_em          timestamptz not null default now(),
  unique (reserva, quem_avaliou)
);

create table public.denuncia (
  id                   bigint generated always as identity primary key,
  quem_denunciou       uuid references public.perfil(id) on delete set null,
  quem_foi_denunciado  uuid references public.perfil(id) on delete cascade,
  viagem               bigint references public.viagem(id) on delete set null,
  motivo               text not null check (motivo in ('comportamento', 'golpe', 'perfil_falso', 'outro')),
  situacao             text not null default 'aberta' check (situacao in ('aberta', 'arquivada', 'avisado', 'suspenso')),
  criada_em            timestamptz not null default now(),
  analisada_em         timestamptz
);

create table public.bloqueio (
  quem_bloqueou       uuid not null references public.perfil(id) on delete cascade,
  quem_foi_bloqueado  uuid not null references public.perfil(id) on delete cascade,
  criado_em           timestamptz not null default now(),
  primary key (quem_bloqueou, quem_foi_bloqueado),
  check (quem_bloqueou <> quem_foi_bloqueado)
);

create table public.aviso (
  id         bigint generated always as identity primary key,
  para_quem  uuid not null references public.perfil(id) on delete cascade,
  tipo       text not null,
  texto      text not null,
  link       text,
  lido       boolean not null default false,
  criado_em  timestamptz not null default now()
);

-- Índices para os murais e buscas ficarem rápidos
create index on public.viagem (origem, destino, data_hora);
create index on public.viagem using gin (paradas);
create index on public.pedido_mural (origem, destino, data);
create index on public.reserva (viagem);
create index on public.reserva (passageiro);
create index on public.aviso (para_quem, lido);
create index on public.denuncia (quem_foi_denunciado, situacao);

-- ---------------------------------------------------------------------
-- 2. Funções de apoio usadas nas regras
--    "security definer" = a função consegue olhar tabelas protegidas,
--    mas só devolve sim/não, nunca os dados.
-- ---------------------------------------------------------------------

-- A pessoa logada é moderador?
create function public.eh_moderador() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select eh_moderador from perfil where id = auth.uid()), false);
$$;

-- A pessoa logada tem perfil e não está suspensa?
create function public.conta_ativa() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from perfil where id = auth.uid() and not suspenso);
$$;

-- Essa pessoa deve sumir dos murais de quem está logado?
-- (suspensa, bloqueio em qualquer sentido, ou 3 denúncias abertas de pessoas diferentes)
create function public.escondido_para_mim(outra uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select outra <> auth.uid() and (
       exists (select 1 from perfil where id = outra and suspenso)
    or exists (select 1 from bloqueio
               where (quem_bloqueou = auth.uid() and quem_foi_bloqueado = outra)
                  or (quem_bloqueou = outra and quem_foi_bloqueado = auth.uid()))
    or (select count(distinct quem_denunciou) from denuncia
        where quem_foi_denunciado = outra and situacao = 'aberta') >= 3
  );
$$;

-- A pessoa logada participa dessa reserva (como motorista ou passageiro)?
create function public.participa_da_reserva(r_viagem bigint, r_passageiro uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select r_passageiro = auth.uid()
      or exists (select 1 from viagem where id = r_viagem and motorista = auth.uid());
$$;

-- Telefone da outra pessoa: só sai se houver reserva ACEITA entre as duas
create function public.telefone_de(outra uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.telefone_whatsapp from contato c
  where c.perfil = outra
    and exists (
      select 1 from reserva r join viagem v on v.id = r.viagem
      where r.situacao = 'aceita'
        and ((v.motorista = auth.uid() and r.passageiro = outra)
          or (v.motorista = outra and r.passageiro = auth.uid()))
    );
$$;

-- Só o moderador muda "eh_moderador" e "suspenso"
create function public.proteger_campos_do_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not public.eh_moderador() and auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.eh_moderador := false;
      new.suspenso := false;
    elsif new.eh_moderador is distinct from old.eh_moderador
       or new.suspenso is distinct from old.suspenso then
      raise exception 'Só o moderador pode mudar esse campo.';
    end if;
  end if;
  return new;
end;
$$;
create trigger perfil_campos_protegidos
  before insert or update on public.perfil
  for each row execute function public.proteger_campos_do_perfil();

-- Quem não está logado não pode chamar as funções acima
revoke execute on function public.eh_moderador, public.conta_ativa, public.escondido_para_mim,
  public.participa_da_reserva, public.telefone_de, public.proteger_campos_do_perfil from public, anon;
grant execute on function public.eh_moderador, public.conta_ativa, public.escondido_para_mim,
  public.participa_da_reserva, public.telefone_de to authenticated;

-- ---------------------------------------------------------------------
-- 3. Liga a RLS em todas as tabelas
-- ---------------------------------------------------------------------
alter table public.perfil        enable row level security;
alter table public.contato       enable row level security;
alter table public.veiculo       enable row level security;
alter table public.lugar         enable row level security;
alter table public.rota          enable row level security;
alter table public.configuracao  enable row level security;
alter table public.viagem        enable row level security;
alter table public.pedido_mural  enable row level security;
alter table public.reserva       enable row level security;
alter table public.avaliacao     enable row level security;
alter table public.denuncia      enable row level security;
alter table public.bloqueio      enable row level security;
alter table public.aviso         enable row level security;

-- ---------------------------------------------------------------------
-- 4. Regras (quem lê e quem escreve)
-- ---------------------------------------------------------------------

-- perfil: todos logados leem; cada um cria, muda e apaga o seu
create policy "perfil: logados leem" on public.perfil for select to authenticated using (true);
create policy "perfil: cria o seu" on public.perfil for insert to authenticated with check (id = auth.uid());
create policy "perfil: muda o seu" on public.perfil for update to authenticated
  using (id = auth.uid() or public.eh_moderador()) with check (id = auth.uid() or public.eh_moderador());
create policy "perfil: apaga o seu" on public.perfil for delete to authenticated using (id = auth.uid());

-- contato: só o próprio (o outro lado usa a função telefone_de)
create policy "contato: só o próprio" on public.contato for all to authenticated
  using (perfil = auth.uid()) with check (perfil = auth.uid());

-- veiculo: todos logados leem; o dono escreve
create policy "veiculo: logados leem" on public.veiculo for select to authenticated using (true);
create policy "veiculo: o dono escreve" on public.veiculo for all to authenticated
  using (dono = auth.uid()) with check (dono = auth.uid() and public.conta_ativa());

-- lugar, rota, configuracao: qualquer um lê; só o moderador escreve
create policy "lugar: todos leem" on public.lugar for select to anon, authenticated using (true);
create policy "lugar: moderador escreve" on public.lugar for all to authenticated
  using (public.eh_moderador()) with check (public.eh_moderador());
create policy "rota: todos leem" on public.rota for select to anon, authenticated using (true);
create policy "rota: moderador escreve" on public.rota for all to authenticated
  using (public.eh_moderador()) with check (public.eh_moderador());
create policy "configuracao: todos leem" on public.configuracao for select to anon, authenticated using (true);
create policy "configuracao: moderador escreve" on public.configuracao for all to authenticated
  using (public.eh_moderador()) with check (public.eh_moderador());

-- viagem: logados leem (menos bloqueados, suspensos e escondidos); o motorista escreve
create policy "viagem: logados leem" on public.viagem for select to authenticated
  using (not public.escondido_para_mim(motorista));
create policy "viagem: motorista cria" on public.viagem for insert to authenticated
  with check (motorista = auth.uid() and public.conta_ativa());
create policy "viagem: motorista muda" on public.viagem for update to authenticated
  using (motorista = auth.uid()) with check (motorista = auth.uid() and public.conta_ativa());
create policy "viagem: motorista apaga" on public.viagem for delete to authenticated
  using (motorista = auth.uid());

-- pedido_mural: igual à viagem, do lado do passageiro
create policy "pedido: logados leem" on public.pedido_mural for select to authenticated
  using (not public.escondido_para_mim(passageiro));
create policy "pedido: passageiro cria" on public.pedido_mural for insert to authenticated
  with check (passageiro = auth.uid() and public.conta_ativa());
create policy "pedido: passageiro muda" on public.pedido_mural for update to authenticated
  using (passageiro = auth.uid()) with check (passageiro = auth.uid() and public.conta_ativa());
create policy "pedido: passageiro apaga" on public.pedido_mural for delete to authenticated
  using (passageiro = auth.uid());

-- reserva: só o motorista e o passageiro dela veem.
-- Criar: o passageiro pede vaga, ou o motorista oferece vaga na própria viagem.
-- Aceitar, recusar, contraproposta e cancelar serão funções do banco (etapa 7),
-- por isso não há regra de "update" aqui: ninguém muda reserva direto.
create policy "reserva: participantes leem" on public.reserva for select to authenticated
  using (public.participa_da_reserva(viagem, passageiro));
create policy "reserva: criar pedido ou oferta" on public.reserva for insert to authenticated
  with check (
    public.conta_ativa()
    and situacao = 'pendente'
    and contrapropostas_feitas = 0
    and cancelada_por is null and cancelada_em is null and faltou is null
    and (
      (proposto_por = 'passageiro' and passageiro = auth.uid()
        and exists (select 1 from public.viagem v where v.id = viagem and v.motorista <> auth.uid()))
      or
      (proposto_por = 'motorista' and passageiro <> auth.uid()
        and exists (select 1 from public.viagem v where v.id = viagem and v.motorista = auth.uid()))
    )
  );

-- avaliacao: logados leem; avalia quem participou de reserva aceita,
-- uma vez, entre a conclusão (24h depois da saída) e 7 dias depois disso
create policy "avaliacao: logados leem" on public.avaliacao for select to authenticated using (true);
create policy "avaliacao: participante avalia" on public.avaliacao for insert to authenticated
  with check (
    quem_avaliou = auth.uid()
    and quem_foi_avaliado <> auth.uid()
    and public.conta_ativa()
    and exists (
      select 1 from public.reserva r join public.viagem v on v.id = r.viagem
      where r.id = reserva
        and r.situacao = 'aceita'
        and v.cancelada_em is null
        and now() between v.data_hora + interval '24 hours' and v.data_hora + interval '8 days'
        and ((v.motorista = auth.uid() and r.passageiro = quem_foi_avaliado)
          or (r.passageiro = auth.uid() and v.motorista = quem_foi_avaliado))
    )
  );

-- denuncia: quem denuncia só cria; só o moderador lê e muda
create policy "denuncia: logado cria" on public.denuncia for insert to authenticated
  with check (quem_denunciou = auth.uid() and quem_foi_denunciado <> auth.uid()
              and situacao = 'aberta' and analisada_em is null and public.conta_ativa());
create policy "denuncia: moderador lê" on public.denuncia for select to authenticated
  using (public.eh_moderador());
create policy "denuncia: moderador muda" on public.denuncia for update to authenticated
  using (public.eh_moderador()) with check (public.eh_moderador());

-- bloqueio: cada um vê, cria e desfaz os seus
create policy "bloqueio: só o próprio" on public.bloqueio for all to authenticated
  using (quem_bloqueou = auth.uid()) with check (quem_bloqueou = auth.uid());

-- aviso: só o destinatário lê e marca como lido. Quem cria é o banco (etapa 11).
create policy "aviso: destinatário lê" on public.aviso for select to authenticated
  using (para_quem = auth.uid());
create policy "aviso: destinatário marca lido" on public.aviso for update to authenticated
  using (para_quem = auth.uid()) with check (para_quem = auth.uid());
create policy "aviso: destinatário apaga" on public.aviso for delete to authenticated
  using (para_quem = auth.uid());
revoke update on public.aviso from authenticated;
grant update (lido) on public.aviso to authenticated;

-- Quem não está logado (anon) não toca em nada além de lugar, rota e configuracao
revoke all on public.perfil, public.contato, public.veiculo, public.viagem, public.pedido_mural,
  public.reserva, public.avaliacao, public.denuncia, public.bloqueio, public.aviso from anon;
