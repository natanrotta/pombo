# Backup do Postgres (servidor) — Nível 1

Dump lógico **2x/dia (03:30 e 15:30)** → criptografado client-side (`age`) →
offsite (Cloudflare R2) → dead-man switch (healthchecks.io). Retenção do tier
`daily/`: **count-based — os 5 dumps mais recentes** (`DAILY_RETENTION_COUNT`,
default 5; ~2,5 dias a 2x/dia). GFS **weekly/monthly** (4 · 12) seguem como rede
de longo prazo, em prefixos separados — não contam no limite dos 5.

> **"Backup nunca restaurado é hipótese, não backup."** Só conta depois de um
> `restore-drill` testado. Ligar isto é a TRAVA antes do 1º cliente real (contas,
> dispositivos, tokens de API e as chaves de sessão do WhatsApp vivem neste banco).

## Peças

| Arquivo | O quê |
|---|---|
| `backup-db.sh` | dump 2x/dia → `age` → R2 → poda daily/ (mantém 5) + ping no dead-man switch |
| `backup-promote.sh` | promove diário → weekly/monthly (GFS) |
| `backup-check.sh` | confere a invariante de retenção (0 < count ≤ 5) — read-only, sai != 0 em erro |
| `restore-drill.sh` | restaura o último dump num container descartável (**não toca prod**) |
| `install-backup.sh` | ativa tudo no servidor (scripts + systemd timers 2x/dia + GFS) |
| `backup.env.example` | template de `/etc/pingo/backup.env` |

## Setup (uma vez) — segredos, manual

### 1. Chave `age` (a PRIVADA fica OFFSITE)
```sh
age-keygen -o backup-age.key      # NA SUA máquina, NÃO no host
# "Public key: age1..."  → AGE_RECIPIENT no backup.env
# backup-age.key (PRIVADA) → cofre/1Password OFFSITE. NUNCA no servidor.
```

### 2. Cloudflare R2 + rclone (no servidor)
Crie o bucket `pingo-backups` no R2 + um API token escopado nele (Object Read & Write). No servidor
(use o pacote de https://rclone.org/downloads: o 1.60 do apt falha com erro 501 no R2):
```sh
rclone config     # n) new · name: r2 · type: s3 · provider: Cloudflare
                  # + access_key/secret + endpoint https://<accountid>.r2.cloudflarestorage.com
                  # + no_check_bucket = true (token escopado no bucket)
rclone lsf r2:pingo-backups/   # valida DENTRO do bucket (lsd na conta dá 403 com token escopado)
```

### 3. Dead-man switch
Crie um check em healthchecks.io com **período ~12h** (roda 2x/dia) + folga
(grace ≥ ~15min, cobre o `RandomizedDelaySec`) → copie a **ping URL**.

### 4. `/etc/pingo/backup.env` (no servidor)
```sh
scp infra/backup/backup.env.example root@<servidor>:/etc/pingo/backup.env
# edite: AGE_RECIPIENT · HC_PING_URL · RCLONE_* ; depois: chmod 600 /etc/pingo/backup.env
```

## Ativar (do seu laptop — `APP_HOST` em `infra/deploy.env`)
```sh
make backup-setup     # copia os scripts + instala/habilita os systemd timers (2x/dia + GFS)
make backup-now       # roda um backup AGORA e mostra o log
make backup-check     # confere a retenção: 0 < count <= 5 (sai != 0 em erro)
make backup-status    # timers agendados + contagem/últimos dumps no R2
```

## Restore-drill (trimestral — OBRIGATÓRIO)
Roda **LOCAL** (nunca toca prod). Precisa `docker` + `rclone` (remote `r2`) + `age` + a chave **privada**:
```sh
make restore-drill AGE_KEY=/caminho/backup-age.key
# baixa o último dump, descriptografa e restaura num Postgres descartável;
# valide:  docker exec pingo-db-test psql -U pingo -d pingo_restore -c '\dt'
```

## Restaurar em desastre (prod real)
1. Postgres limpo (ou reset do `pingo-db`).
2. `rclone copyto r2:pingo-backups/daily/<X>.dump.age /tmp/x.age`
3. `age -d -i backup-age.key /tmp/x.age > /tmp/x.dump`  (chave privada, trazida do cofre)
4. `cat /tmp/x.dump | docker exec -i pingo-db pg_restore -U pingo -d pingo --clean --if-exists --no-owner`
5. Suba a API e confira `curl -s https://<api-host>/api/health` + `yarn monitor-status` (bloco Banco: migrations).

## Fora do escopo (não esquecer)
- **Mídia (avatares/uploads) vive no S3**, não no `pg_dump` → ligar **versioning + lifecycle** no bucket.
- **Redis** (cache e limites de requisições) não entra no backup: não guarda trabalho nem estado, e se recompõe sozinho.
- **PITR (Nível 2, WAL)**: adiado até o volume de clientes justificar (pgBackRest).
