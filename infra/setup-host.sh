#!/usr/bin/env bash
# infra/setup-host.sh — prepara o servidor do zero: Docker, swap, firewall, SSH,
# segredos, banco, Redis e Caddy. Falta só a versão da API: yarn deploy.
#
# Uso (da sua máquina, com infra/deploy.env preenchido):  make host-setup
# O alvo copia o infra/ commitado para /opt/pingo/app e roda este script por SSH.
#
# Idempotente: re-rodar atualiza o que é configuração e NUNCA troca um segredo
# nem um .env que já existe. Nenhum segredo é impresso.
#
# Antes de desligar a senha do SSH, ele exige que ESTA sessão tenha entrado por
# chave. Se algo trancar o acesso: o terminal do painel do provedor.

set -euo pipefail

# As chaves fazem o bash ler o script inteiro antes de rodar: ele chega por stdin,
# e um comando que leia stdin engoliria o resto.
{
INFRA=/opt/pingo/app/infra
CERTS=/etc/caddy/certs
API_URL="${API_URL:?defina API_URL em infra/deploy.env}"
WEB_URL="${WEB_URL:?defina WEB_URL em infra/deploy.env}"

log() { printf '\033[36m→\033[0m %s\n' "$*"; }
die() { printf '\033[31m✖ %s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "rode como root."
[ -n "${SSH_CONNECTION:-}" ] || die "rode por SSH (make host-setup)."
[ -f "$INFRA/data/docker-compose.data.yml" ] || die "$INFRA não existe: use make host-setup."
for url in "$API_URL" "$WEB_URL"; do
  [[ "$url" =~ ^https://[a-z0-9.-]+$ ]] || die "endereço inválido: '$url' (esperado https://host, sem caminho)."
done
API_DOMAIN="${API_URL#https://}"
WEB_DOMAIN="${WEB_URL#https://}"
# Os cookies de login valem para a API e o web: a API fica num subdomínio do web
# (dominio.tld e api.dominio.tld), ou os dois são irmãos (app. e api.dominio.tld).
if [[ "$API_DOMAIN" == *".$WEB_DOMAIN" ]]; then
  COOKIE_DOMAIN=".$WEB_DOMAIN"
else
  COOKIE_DOMAIN=".${WEB_DOMAIN#*.}"
fi
[[ "$API_DOMAIN" == *"$COOKIE_DOMAIN" && "${COOKIE_DOMAIN#.}" == *.* ]] \
  || die "API_URL e WEB_URL precisam do mesmo domínio, como dominio.tld e api.dominio.tld."

# Só na primeira vez: atualizar o Docker reinicia todos os containers, e o
# WhatsApp cairia junto. Depois, as correções de segurança do Ubuntu entram pelo
# unattended-upgrades, que não mexe no repositório do Docker.
install_packages() {
  if command -v docker >/dev/null; then
    log "Docker já instalado: pacotes mantidos"
    return
  fi
  log "Atualizando o sistema e instalando o Docker"
  export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
  apt-get update -qq
  apt-get -y -qq -o Dpkg::Options::=--force-confold upgrade >/dev/null
  apt-get -y -qq install ca-certificates curl openssl ufw age unattended-upgrades >/dev/null
  # shellcheck disable=SC1091
  . /etc/os-release
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $VERSION_CODENAME stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get -y -qq install docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker >/dev/null 2>&1
  docker --version && docker compose version
}

setup_swap() {
  swapon --show --noheadings | grep -q . && return
  log "Swap de 2 GB"
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile >/dev/null
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
  echo 'vm.swappiness=10' > /etc/sysctl.d/90-pingo.conf
  sysctl -q -p /etc/sysctl.d/90-pingo.conf
}

# 80/443 só a partir do Cloudflare: é o que torna o CF-Connecting-IP confiável.
# Banco, Redis, worker e conector não publicam porta, e a API só em 127.0.0.1.
setup_firewall() {
  log "Firewall: SSH aberto, 80/443 só do Cloudflare"
  local v4 v6 ip
  v4="$(curl -fsS -m 15 https://www.cloudflare.com/ips-v4)"
  v6="$(curl -fsS -m 15 https://www.cloudflare.com/ips-v6)"
  [ "$(grep -c . <<<"$v4")" -ge 10 ] || die "lista IPv4 do Cloudflare suspeita."
  [ "$(grep -c . <<<"$v6")" -ge 5 ] || die "lista IPv6 do Cloudflare suspeita."
  ufw default deny incoming >/dev/null
  ufw default allow outgoing >/dev/null
  # A porta em que ESTA sessão entrou: ligar o ufw não pode trancar o acesso.
  ufw allow "${SSH_CONNECTION##* }/tcp" comment ssh >/dev/null
  for ip in $v4 $v6; do
    ufw allow proto tcp from "$ip" to any port 80,443 comment cloudflare >/dev/null
  done
  ufw --force enable >/dev/null
  echo "$(ufw status | grep -c cloudflare) regras do Cloudflare ativas"
}

harden_ssh() {
  log "SSH só por chave"
  # "Existe uma chave" não basta para desligar a senha: prova que ESTA sessão usou uma.
  local port accepted dropin=/etc/ssh/sshd_config.d/00-pingo-hardening.conf
  port="$(awk '{print $2}' <<<"${SSH_CONNECTION:-}")"
  [ -n "$port" ] || die "rode por SSH: preciso conferir a chave desta sessão."
  accepted="$(journalctl --since '-60 min' --no-pager -o cat | grep "Accepted publickey for root .* port ${port} " | tail -1 || true)"
  [ -n "$accepted" ] || die "esta sessão não entrou por chave: desligar a senha poderia trancar o acesso."
  # O OpenSSH usa o PRIMEIRO valor lido: o prefixo 00 vence o 50-cloud-init.conf.
  cat > "$dropin" <<'CONF'
PasswordAuthentication no
KbdInteractiveAuthentication no
PermitRootLogin prohibit-password
X11Forwarding no
CONF
  chmod 644 "$dropin"
  if ! sshd -t; then
    rm -f "$dropin"
    die "sshd -t reprovou a configuração; nada foi aplicado."
  fi
  systemctl reload ssh
  sshd -T | grep -iE '^(passwordauthentication|permitrootlogin) '
}

# set_env <arquivo> <CHAVE> <valor>: troca a linha ativa ou acrescenta no fim.
set_env() {
  local tmp
  tmp="$(mktemp "$1.XXXXXX")"
  KEY="$2" VALUE="$3" awk '
    BEGIN { k = ENVIRON["KEY"]; v = ENVIRON["VALUE"] }
    index($0, k "=") == 1 { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$1" > "$tmp"
  mv "$tmp" "$1"
}

create_secrets() {
  log "Segredos e arquivos de ambiente"
  umask 077
  local secret="$INFRA/data/secrets/db_password.txt" data_env="$INFRA/data/.env"
  local prod="$INFRA/.env.prod" connector="$INFRA/.env.connector"
  local db_password db_url token key

  mkdir -p "$INFRA/data/secrets"
  # Com um banco que já existe, um segredo novo não serve: a senha não o abriria, e
  # outra MESSAGE_ENCRYPTION_KEY deixaria os segredos dos webhooks ilegíveis.
  if docker volume inspect pingo-data_pgdata >/dev/null 2>&1; then
    for key in "$secret" "$data_env" "$prod"; do
      [ -s "$key" ] || die "o banco já existe, mas $key sumiu. Recupere-o do cofre."
    done
  fi
  [ -s "$secret" ] || openssl rand -hex 32 | tr -d '\n' > "$secret"
  [ -s "$data_env" ] || printf 'REDIS_PASSWORD=%s\nQUEUE_REDIS_PASSWORD=%s\n' \
    "$(openssl rand -hex 32)" "$(openssl rand -hex 32)" > "$data_env"
  db_password="$(cat "$secret")"
  db_url="postgresql://pingo:${db_password}@db:5432/pingo?schema=public"

  if [ ! -s "$prod" ]; then
    token="$(openssl rand -hex 32)"
    # Só vira .env.prod no fim: uma falha no meio não deixa um arquivo pela metade.
    # Uma integração opcional sem valor (<PLACEHOLDER>) começa desligada.
    sed -E 's/^([A-Z_][A-Z0-9_]*)=<[A-Z0-9_]+>$/\1=/' "$prod.example" > "$prod.next"
    set_env "$prod.next" DATABASE_URL "$db_url"
    for key in REDIS_PASSWORD QUEUE_REDIS_PASSWORD; do
      set_env "$prod.next" "$key" "$(sed -n "s/^$key=//p" "$data_env")"
    done
    set_env "$prod.next" JWT_SECRET "$(openssl rand -hex 48)"
    set_env "$prod.next" CONNECTOR_TOKEN "$token"
    set_env "$prod.next" MESSAGE_ENCRYPTION_KEY "$(openssl rand -base64 32)"
    set_env "$prod.next" ALLOWED_ORIGIN "$WEB_URL"
    set_env "$prod.next" FRONTEND_URL "$WEB_URL"
    set_env "$prod.next" COOKIE_DOMAIN "$COOKIE_DOMAIN"
    set_env "$prod.next" API_PUBLIC_URL "$API_URL"
    set_env "$prod.next" MAIL_FROM "Pingo <no-reply@${COOKIE_DOMAIN#.}>"
    mv "$prod.next" "$prod"
    echo ".env.prod criado"
    printf '\033[33m!\033[0m Guarde uma cópia do %s no cofre, longe dos backups do banco.\n' "$prod"
  else
    echo ".env.prod já existe: mantido"
  fi

  if [ ! -s "$connector" ]; then
    token="$(sed -n 's/^CONNECTOR_TOKEN=//p' "$prod")"
    [ -n "$token" ] || die "CONNECTOR_TOKEN vazio no .env.prod."
    cp "$connector.example" "$connector.next"
    set_env "$connector.next" DATABASE_URL "$db_url"
    set_env "$connector.next" CONNECTOR_TOKEN "$token"
    mv "$connector.next" "$connector"
    echo ".env.connector criado"
  else
    echo ".env.connector já existe: mantido"
  fi

  touch "$INFRA/app/.env"
  set_env "$INFRA/app/.env" API_DOMAIN "$API_DOMAIN"
  # Sem segredo: só o domínio e as imagens no ar. O runner do Actions precisa ler.
  chmod 644 "$INFRA/app/.env"
  umask 022
}

start_data() {
  log "Banco e Redis"
  docker network inspect pingo >/dev/null 2>&1 || docker network create pingo >/dev/null
  (cd "$INFRA/data" && docker compose -f docker-compose.data.yml up -d --quiet-pull --wait --wait-timeout 180)
}

# A chave privada nasce aqui e nunca sai: o Cloudflare assina só o CSR. Até lá,
# um certificado autoassinado mantém o Caddy de pé.
start_caddy() {
  log "Caddy"
  install -d -m 0755 "$CERTS"
  if [ ! -s "$CERTS/origin.key" ]; then
    (umask 077 && openssl genrsa -out "$CERTS/origin.key" 2048 2>/dev/null)
  fi
  # O domínio mudou: a chave continua, e só o CSR e o certificado são outros.
  if ! openssl req -in "$CERTS/origin.csr" -noout -text 2>/dev/null | grep -qE "DNS:${API_DOMAIN//./\\.}\$"; then
    openssl req -new -key "$CERTS/origin.key" -subj "/CN=$API_DOMAIN" \
      -addext "subjectAltName=DNS:$API_DOMAIN" -out "$CERTS/origin.csr"
  fi
  if ! openssl x509 -in "$CERTS/origin.crt" -noout -checkhost "$API_DOMAIN" 2>/dev/null | grep -q "does match"; then
    if [ -s "$CERTS/origin.crt" ]; then mv "$CERTS/origin.crt" "$CERTS/origin.crt.prev"; fi
    openssl x509 -req -days 365 -in "$CERTS/origin.csr" -signkey "$CERTS/origin.key" \
      -copy_extensions copy -out "$CERTS/origin.crt" 2>/dev/null
  fi
  (cd "$INFRA/app" && docker compose -f docker-compose.caddy.yml up -d --quiet-pull --force-recreate)
  if openssl verify -CAfile "$CERTS/origin.crt" "$CERTS/origin.crt" >/dev/null 2>&1; then
    printf '\033[33m!\033[0m Certificado provisório: troque pelo do Cloudflare (infra/RUNBOOK.md › A).\n'
  fi
}

install_packages
setup_swap
create_secrets
start_data
start_caddy
setup_firewall
harden_ssh

echo
docker ps --format 'table {{.Names}}\t{{.Status}}\t{{.Ports}}'
[ ! -f /var/run/reboot-required ] || printf '\033[33m!\033[0m O sistema pede uma reinicialização (kernel atualizado).\n'
log "Servidor pronto. Próximo passo: yarn make-tag e yarn deploy."
exit 0
}
