-- =====================================================
-- SISTEMA DE VOTACAO POR CATEGORIA - SCHEMA SUPABASE
-- Rode este script inteiro no SQL Editor do Supabase
-- =====================================================

-- extensao para gerar UUID
create extension if not exists "pgcrypto";

-- =====================================================
-- TABELA: admins
-- =====================================================
create table if not exists admins (
  id uuid primary key default gen_random_uuid(),
  username text unique not null,
  password_hash text not null,
  created_at timestamptz default now()
);

-- =====================================================
-- TABELA: site_settings (config global do site)
-- linha unica controlada por id fixo
-- =====================================================
create table if not exists site_settings (
  id int primary key default 1,
  site_title text default 'Votação Oficial',
  site_subtitle text default 'Escolha suas favoritas em cada categoria',
  background_image_url text,
  background_mode text default 'image' check (background_mode in ('image','color')),
  background_color text,
  theme text default 'premiere',
  custom_colors jsonb,
  font_pair text default 'classic',
  dashboard_bg_from_card boolean not null default false,
  updated_at timestamptz default now(),
  constraint single_row check (id = 1)
);

insert into site_settings (id) values (1)
on conflict (id) do nothing;

-- migração para bancos que rodaram o schema antes destas colunas existirem
alter table site_settings add column if not exists theme text default 'premiere';
alter table site_settings add column if not exists background_mode text default 'image';
alter table site_settings add column if not exists background_color text;
alter table site_settings add column if not exists custom_colors jsonb;
alter table site_settings add column if not exists font_pair text default 'classic';
alter table site_settings add column if not exists dashboard_bg_from_card boolean not null default false;

-- liga/desliga (via painel admin) o popup no dashboard que mostra quem votou
-- em cada opção — desligado por padrão, pra não expor nomes sem querer
alter table site_settings add column if not exists dashboard_show_voters boolean not null default false;

-- liga/desliga (via painel admin) o toast em tempo real "Fulano votou em X"
-- toda vez que um voto chega — desligado por padrão
alter table site_settings add column if not exists dashboard_show_vote_toasts boolean not null default false;

-- cortina de abertura do dashboard e a música/fanfarra que toca junto —
-- default true pra manter o comportamento atual em quem já tinha o site rodando
alter table site_settings add column if not exists dashboard_curtain_enabled boolean not null default true;
alter table site_settings add column if not exists dashboard_curtain_sound_enabled boolean not null default true;

-- imagem de fundo própria do dashboard ao vivo (enviada no painel admin)
alter table site_settings add column if not exists dashboard_custom_bg_url text;

-- segundos de espera antes de abrir a votação ao trocar de categoria no dashboard
alter table site_settings add column if not exists dashboard_open_delay_seconds int not null default 10;

-- =====================================================
-- TABELA: dashboard_config
-- Guarda o token de acesso do dashboard ao vivo (link do
-- OBS/navegador). Fica numa tabela separada, sem NENHUMA
-- policy pública, pra nunca ficar acessível via anon key
-- mesmo que a policy de leitura pública de site_settings
-- exista (RLS é por linha, não por coluna).
-- =====================================================
create table if not exists dashboard_config (
  id int primary key default 1,
  token text default encode(gen_random_bytes(24), 'hex'),
  updated_at timestamptz default now(),
  constraint single_row_dashboard check (id = 1)
);

insert into dashboard_config (id) values (1)
on conflict (id) do nothing;

alter table dashboard_config enable row level security;
-- nenhuma policy criada de propósito: bloqueia leitura/escrita
-- pública total, só a service role (backend) acessa esta tabela.

-- =====================================================
-- TABELA: categories
-- =====================================================
create table if not exists categories (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  description text,
  image_url text,
  status text not null default 'agendada' check (status in ('agendada','aberta','encerrada')),
  starts_at timestamptz,
  ends_at timestamptz,
  display_order int default 0,
  card_size text not null default 'medio' check (card_size in ('pequeno','medio','grande')),
  paused boolean not null default false,
  created_at timestamptz default now()
);

-- pra bancos já existentes (rodou o schema.sql antes dessa coluna existir)
alter table categories add column if not exists card_size text not null default 'medio';
alter table categories drop constraint if exists categories_card_size_check;
alter table categories add constraint categories_card_size_check check (card_size in ('pequeno','medio','grande'));
alter table categories add column if not exists paused boolean not null default false;

-- colunas do dashboard_config que dependem de categories já existir (FK)
alter table dashboard_config add column if not exists focused_category_id uuid references categories(id) on delete set null;
alter table dashboard_config add column if not exists revealed boolean default false;

-- fila automática: quando ligada, ao encerrar o tempo de votação da categoria
-- em foco, espera "auto_advance_transition_seconds" e passa sozinho pra
-- próxima categoria "agendada" da fila, abrindo ela por
-- "auto_advance_voting_seconds". auto_advance_transition_ends_at só fica
-- preenchido durante essa janela de troca (null enquanto ainda tá votando)
alter table dashboard_config add column if not exists auto_advance_enabled boolean not null default false;
alter table dashboard_config add column if not exists auto_advance_voting_seconds int;
alter table dashboard_config add column if not exists auto_advance_transition_seconds int;
alter table dashboard_config add column if not exists auto_advance_transition_ends_at timestamptz;

-- =====================================================
-- TABELA: options (opcoes dentro de cada categoria)
-- =====================================================
create table if not exists options (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id) on delete cascade,
  name text not null,
  image_url text,
  display_order int default 0,
  created_at timestamptz default now()
);

-- =====================================================
-- TABELA: votes
-- um voto por (categoria + identificador do eleitor)
-- =====================================================
create table if not exists votes (
  id uuid primary key default gen_random_uuid(),
  category_id uuid not null references categories(id) on delete cascade,
  option_id uuid not null references options(id) on delete cascade,
  voter_hash text not null,
  voter_ip text,
  voter_name text,
  created_at timestamptz default now(),
  unique (category_id, voter_hash)
);

-- migração pra bancos que rodaram o schema antes desta coluna existir
-- guarda o nome (display name da Twitch, quando o voto veio do chat) de quem votou
alter table votes add column if not exists voter_name text;

-- =====================================================
-- TABELA: twitch_config
-- Guarda a configuração do bot que lê o chat da Twitch e
-- registra votos. Sem policy pública nenhuma: só a
-- service role key (backend) consegue ler/escrever aqui,
-- então o token OAuth nunca fica acessível via anon key.
-- =====================================================
create table if not exists twitch_config (
  id int primary key default 1,
  bot_username text,
  oauth_token text,
  channel_name text,
  active_category_id uuid references categories(id) on delete set null,
  reply_in_chat boolean default true,
  enabled boolean default false,
  updated_at timestamptz default now(),
  constraint single_row_twitch check (id = 1)
);

insert into twitch_config (id) values (1)
on conflict (id) do nothing;

alter table twitch_config enable row level security;
-- nenhuma policy criada de propósito: bloqueia leitura/escrita
-- pública total, só a service role (backend) acessa esta tabela.

-- =====================================================
-- INDICES
-- =====================================================
create index if not exists idx_options_category on options(category_id);
create index if not exists idx_votes_category on votes(category_id);
create index if not exists idx_votes_option on votes(option_id);
create index if not exists idx_categories_status on categories(status);

-- =====================================================
-- ROW LEVEL SECURITY
-- Backend usa a service_role key (bypassa RLS), entao o
-- RLS aqui e uma camada extra de protecao caso a anon key
-- seja usada em algum lugar por engano.
-- =====================================================
alter table admins enable row level security;
alter table site_settings enable row level security;
alter table categories enable row level security;
alter table options enable row level security;
alter table votes enable row level security;

-- leitura publica de categorias/opcoes/config (somente SELECT)
drop policy if exists "public read categories" on categories;
create policy "public read categories" on categories for select using (true);

drop policy if exists "public read options" on options;
create policy "public read options" on options for select using (true);

drop policy if exists "public read settings" on site_settings;
create policy "public read settings" on site_settings for select using (true);

-- nenhuma policy de insert/update/delete publica: somente a
-- service_role key (usada pelo backend) pode escrever.

-- =====================================================
-- STORAGE: bucket publico para imagens
-- Rode isso tambem, ou crie o bucket manualmente pelo
-- painel Supabase > Storage > New bucket > "site-media" > Public
-- =====================================================
insert into storage.buckets (id, name, public)
values ('site-media', 'site-media', true)
on conflict (id) do nothing;

drop policy if exists "public read site-media" on storage.objects;
create policy "public read site-media" on storage.objects
  for select using (bucket_id = 'site-media');
