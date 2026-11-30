# Pingo — operações de infra de produção a partir da SUA máquina.
#
# A interface do dia a dia são QUATRO comandos guiados (perguntam, acompanham o
# run e verificam /api/health) — NÃO precisa deste Makefile pro fluxo normal:
#
#   yarn make-tag         gera a versão vX.Y (testes + boot-smoke → GHCR + git tag)
#   yarn deploy           sobe uma versão em produção e verifica /api/health
#   yarn rollback         reverte para uma versão anterior (guiado)
#   yarn monitor-status   saúde dos serviços (Backend · Banco · App · Site)
#
# Este Makefile é a camada AVANÇADA/rara por baixo deles: plano B do deploy (sem
# runner), preparo do servidor, SSH/logs/status dos hosts e backup.
#
# Requisitos:  gh (GitHub CLI autenticado: `gh auth login`) · ssh nos hosts
# Guia enxuto: DEPLOY.md · arquitetura + runbook: .claude/skills/devops/reference.md

# ── Alvos (infra/deploy.env) ───────────────────────────────────────────────────
# Os hosts vêm do MESMO arquivo que os comandos yarn leem: infra/deploy.env
# (gitignored — copie de infra/deploy.env.example). Precedência: `make VAR=…` >
# variável exportada no shell > infra/deploy.env. O repo não traz host real: um
# alvo que precisa de host falha na hora se ele não estiver definido.
DEPLOY_ENV  ?= infra/deploy.env
DEPLOY_VARS := API_URL WEB_URL SITE_URL APP_HOST DATA_HOST SSH_USER GH_REPO IMAGE

# KEY=value do arquivo (última ocorrência), sem aspas nem comentário no fim. Só
# aceita [A-Za-z0-9._:/@-]: os valores entram em comandos de shell/ssh, então um
# valor com aspas, espaço, `;` ou `$` é descartado (o alvo falha como "não definido").
deploy_env_value = $(shell sed -n -e 's/^[[:space:]]*$(1)=//p' $(DEPLOY_ENV) | tail -n 1 | sed -e 's/[[:space:]]\#.*$$//' -e 's/^"\(.*\)"$$/\1/' | grep -E '^[A-Za-z0-9._:/@-]*$$')

ifneq ($(wildcard $(DEPLOY_ENV)),)
$(foreach v,$(DEPLOY_VARS),$(if $(filter environment% command%,$(origin $(v))),,$(eval $(v) := $(call deploy_env_value,$(v)))))
endif

TAG       ?=
APP_DIR   ?= /opt/pingo/app/infra/app
SSH_USER  := $(or $(strip $(SSH_USER)),root)
API_URL   := $(patsubst %/,%,$(strip $(API_URL)))
APP_HOST  := $(strip $(APP_HOST))
# O banco fica no mesmo servidor, a menos que DATA_HOST diga outro.
DATA_HOST := $(or $(strip $(DATA_HOST)),$(APP_HOST))
WEB_URL   := $(patsubst %/,%,$(strip $(WEB_URL)))
GH_REPO   := $(strip $(GH_REPO))
GH_OWNER  := $(shell printf '%s' '$(firstword $(subst /, ,$(GH_REPO)))' | tr '[:upper:]' '[:lower:]')
# Mesma imagem que o build-api.yml publica: ghcr.io/<owner>/pingo-api.
IMAGE     := $(or $(strip $(IMAGE)),$(if $(GH_OWNER),ghcr.io/$(GH_OWNER)/pingo-api))
CONNECTOR_IMAGE ?= $(patsubst %/pingo-api,%/pingo-connector,$(IMAGE))
# Usuário do `docker login` = o owner do caminho da imagem.
IMAGE_OWNER := $(word 2,$(subst /, ,$(IMAGE)))

# Aborta o alvo (antes de qualquer ssh) quando uma variável obrigatória está vazia.
require = $(if $(strip $($(1))),,$(error $(1) não definido (ou inválido) — preencha $(DEPLOY_ENV) (modelo: infra/deploy.env.example) ou passe $(1)=…))
# A imagem do conector nunca é a da API: com um IMAGE fora do padrão, ela não dá
# para deduzir.
require_connector = $(if $(filter-out $(IMAGE),$(strip $(CONNECTOR_IMAGE))),,$(error CONNECTOR_IMAGE não definido (ou igual ao IMAGE) — passe CONNECTOR_IMAGE=ghcr.io/…/pingo-connector))

# Grava no .env ao lado do compose as imagens que estão no ar (o API_DOMAIN do
# Caddy fica): um comando avulso do compose usa a versão vigente.
RECORD_IMAGES = { grep -vE "^(API_IMAGE|CONNECTOR_IMAGE)=" .env || true; echo "API_IMAGE=$$(docker inspect -f "{{.Config.Image}}" pingo-api)"; echo "CONNECTOR_IMAGE=$$(docker inspect -f "{{.Config.Image}}" pingo-connector)"; } > .env.next; mv .env.next .env; chmod 644 .env

# A versão vai para o .env do servidor: uma :latest ali viraria outra versão depois.
require_version = $(if $(shell printf '%s' '$(TAG)' | grep -E '^v[0-9]+\.[0-9]+$$'),,$(error TAG inválido — passe TAG=vX.Y))

.DEFAULT_GOAL := help

# ── Redirecionamentos (memória muscular → comando guiado) ─────────────────────
# Sem `## ` de propósito: não aparecem no `make help`. Só apontam pro yarn certo.
.PHONY: deploy rollback build status version smoke
deploy rollback build:
	@echo "→ Use o comando guiado:  yarn $@   (o make $@ saiu — o fluxo agora é o yarn)"; exit 1
status version:
	@echo "→ Use:  yarn monitor-status   (substitui make status / make version)"; exit 1
smoke:
	@echo "→ O boot-smoke roda dentro do yarn make-tag."; exit 1

# ── Servidor do zero ──────────────────────────────────────────────────────────
# Copia só o infra/ COMMITADO (nunca um segredo local). O compose da API fica de
# fora: quem o envia é o `yarn deploy`, na versão que sobe.
.PHONY: host-setup
host-setup: ## Prepara o servidor (pode repetir): Docker, firewall, SSH, segredos, banco, Redis e Caddy.
	$(call require,APP_HOST)
	$(call require,API_URL)
	$(call require,WEB_URL)
	@[ -z "$$(git status --porcelain -- infra)" ] || { echo "❌ há mudanças em infra/ sem commit: elas não iriam para o servidor"; exit 1; }
	@git archive HEAD infra ':(exclude)infra/app/docker-compose.prod.yml' | ssh $(SSH_USER)@$(APP_HOST) 'mkdir -p /opt/pingo/app && tar -x -C /opt/pingo/app'
	@{ printf 'API_URL=%s\nWEB_URL=%s\n' "$(API_URL)" "$(WEB_URL)"; git show HEAD:infra/setup-host.sh; } | ssh $(SSH_USER)@$(APP_HOST) 'bash -s'

.PHONY: apply-env
apply-env: ## Mudou o .env.prod? Recria a API e o worker com a MESMA imagem (restart não relê o arquivo).
	$(call require,APP_HOST)
	ssh $(SSH_USER)@$(APP_HOST) 'set -e; cd $(APP_DIR); API_IMAGE=$$(docker inspect -f "{{.Config.Image}}" pingo-api); export API_IMAGE; echo "imagem no ar: $$API_IMAGE"; docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate --wait --wait-timeout 300 api; docker compose -f docker-compose.prod.yml up -d --no-deps --force-recreate --wait --wait-timeout 120 worker; curl -fsS http://127.0.0.1:3333/api/health; echo'

.PHONY: sync-compose
sync-compose: ## Copia o compose da API para o servidor (só para o deploy por Actions: o yarn deploy já envia).
	$(call require,APP_HOST)
	scp infra/app/docker-compose.prod.yml $(SSH_USER)@$(APP_HOST):$(APP_DIR)/docker-compose.prod.yml

# ── Deploy — plano B (sem runner self-hosted) ─────────────────────────────────
# Mesmo cutover do deploy-api.yml, via SSH: login no GHCR (token por stdin, nunca
# em argv), pull + up --wait e logout no fim (trap), para a credencial não ficar
# no host. Token: exporte GHCR_TOKEN com um PAT só de `read:packages` (preferido
# — menor raio de estrago); sem ele, usa o `gh auth token` da sua sessão (que
# precisa de read:packages: `gh auth refresh -s read:packages`).
.PHONY: deploy-direct
deploy-direct: ## Plano B: cutover DIRETO via SSH (TAG=vX.Y) + verify de fora. Prefira o yarn deploy.
	$(call require,APP_HOST)
	$(call require,IMAGE)
	$(call require,API_URL)
	$(call require_connector)
	$(call require_version)
	@echo "🚚 Cutover direto de $(IMAGE):$(TAG) no servidor ($(APP_HOST)) — sem GitHub Actions…"
	@printf '%s' "$${GHCR_TOKEN:-$$(gh auth token)}" | ssh $(SSH_USER)@$(APP_HOST) 'set -e; cd $(APP_DIR); grep -q "^  worker:" docker-compose.prod.yml || { echo "❌ o docker-compose.prod.yml do host não tem o worker: atualize-o antes (PRODUÇÃO INTACTA)"; exit 1; }; docker login ghcr.io -u $(IMAGE_OWNER) --password-stdin >/dev/null; trap "docker logout ghcr.io >/dev/null 2>&1" EXIT; export API_IMAGE=$(IMAGE):$(TAG); docker manifest inspect $(CONNECTOR_IMAGE):$(TAG) >/dev/null || { echo "❌ $(CONNECTOR_IMAGE):$(TAG) não existe: uma versão anterior ao conector não roda neste banco (PRODUÇÃO INTACTA)"; exit 1; }; docker compose -f docker-compose.prod.yml pull api; docker compose -f docker-compose.prod.yml up -d --no-deps --wait --wait-timeout 300 api; docker compose -f docker-compose.prod.yml up -d --no-deps --wait --wait-timeout 120 worker; $(RECORD_IMAGES); docker image prune -f >/dev/null'
	@echo "→ Verificando de fora ($(API_URL)/api/health)…"; sleep 3; \
	BODY=$$(curl -fsS --max-time 8 $(API_URL)/api/health || true); echo "  $$BODY"; \
	echo "$$BODY" | grep -q '"version":"$(TAG)"' \
	  && echo "✅ Deploy direto confirmado." \
	  || { echo "❌ /api/health não confirmou ($(TAG)) — veja: make logs"; exit 1; }

# Separado de propósito: o deploy da API nunca troca o conector. Rode DEPOIS do
# deploy-direct da mesma versão, que aplica as migrations. O API_IMAGE só existe
# para o compose aceitar o arquivo: a API não muda.
.PHONY: deploy-direct-connector
deploy-direct-connector: ## Plano B: troca SÓ o conector do WhatsApp via SSH (TAG=…); as conexões caem por segundos.
	$(call require,APP_HOST)
	$(call require,IMAGE)
	$(call require_connector)
	$(call require_version)
	@echo "🚚 Trocando o conector por $(CONNECTOR_IMAGE):$(TAG) no servidor ($(APP_HOST))…"
	@printf '%s' "$${GHCR_TOKEN:-$$(gh auth token)}" | ssh $(SSH_USER)@$(APP_HOST) 'set -e; docker login ghcr.io -u $(IMAGE_OWNER) --password-stdin >/dev/null; trap "docker logout ghcr.io >/dev/null 2>&1" EXIT; cd $(APP_DIR); export API_IMAGE=unused CONNECTOR_IMAGE=$(CONNECTOR_IMAGE):$(TAG); docker compose -f docker-compose.prod.yml pull connector; docker compose -f docker-compose.prod.yml up -d --no-deps --wait --wait-timeout 180 connector; $(RECORD_IMAGES); docker image prune -f >/dev/null'
	@echo "✅ Conector no ar. Confira os números em: make app-status"

.PHONY: runner-setup
runner-setup: ## Instala/registra o runner self-hosted do deploy no servidor (1x; token via gh).
	$(call require,APP_HOST)
	$(call require,GH_REPO)
	@echo "🤖 Registrando o runner self-hosted (label pingo-app) em $(GH_REPO)…"
	@TOKEN=$$(gh api -X POST repos/$(GH_REPO)/actions/runners/registration-token -q .token) && \
	  { printf 'set -- %s %s\n' "$$TOKEN" "https://github.com/$(GH_REPO)"; cat infra/app/setup-github-runner.sh; } \
	  | ssh $(SSH_USER)@$(APP_HOST) 'bash -s'

# ── Status nos hosts (SSH — visão profunda; o `yarn monitor-status` é a visão rápida) ──
.PHONY: app-status
app-status: ## Status do servidor: containers + imagem/versão + gateway + disco.
	$(call require,APP_HOST)
	@{ printf 'API_URL=%s\n' "$(API_URL)"; cat infra/status-app.sh; } | ssh $(SSH_USER)@$(APP_HOST) 'bash -s'

.PHONY: db-status
db-status: ## Status do servidor do banco: Postgres + Redis + disco + backup.
	$(call require,DATA_HOST)
	@ssh $(SSH_USER)@$(DATA_HOST) 'bash -s' < infra/status.sh

# ── Logs (Ctrl-C p/ sair) ──────────────────────────────────────────────────────
.PHONY: logs
logs: ## Tail dos logs da API (servidor).
	$(call require,APP_HOST)
	ssh -t $(SSH_USER)@$(APP_HOST) 'cd $(APP_DIR) && docker compose -f docker-compose.prod.yml logs -f --tail=100 api'

.PHONY: logs-worker
logs-worker: ## Tail dos logs do worker, que processa as filas (servidor).
	$(call require,APP_HOST)
	ssh -t $(SSH_USER)@$(APP_HOST) 'docker logs -f --tail=100 pingo-worker'

# DLQ: o que esgotou as tentativas. Os comandos só mudam o banco; quem processa
# de novo é o worker. Veja "Dead letters" em infra/RUNBOOK.md.
DLQ = ssh -t $(SSH_USER)@$(APP_HOST) docker exec pingo-worker node dist/dlq.js
DLQ_FILTER = $(if $(ID),--id=$(ID)) $(if $(QUEUE),--queue=$(QUEUE)) $(if $(KIND),--kind=$(KIND))
# Os valores passam por dois shells (este e o do host). A lista do que pode, e o
# $$NOTE entre aspas, não deixam nenhum deles virar comando.
define dlq_check
@case "$$ID$$QUEUE$$KIND" in *[!A-Za-z0-9_-]*) echo "❌ ID, QUEUE e KIND só aceitam letras, números, - e _"; exit 1;; esac
endef

.PHONY: dlq-list
dlq-list: ## DLQ: o que não foi processado. Filtros opcionais: QUEUE=… KIND=…
	$(call require,APP_HOST)
	$(dlq_check)
	$(DLQ) list $(DLQ_FILTER)

.PHONY: dlq-redrive
dlq-redrive: ## DLQ: processa de novo. Use ID=…, QUEUE=… (e KIND=…) ou ALL=1.
	$(call require,APP_HOST)
	$(dlq_check)
	$(DLQ) redrive $(DLQ_FILTER) $(if $(filter 1,$(ALL)),--all)

.PHONY: dlq-discard
dlq-discard: ## DLQ: desiste de um item. Uso: make dlq-discard ID=… NOTE=o-motivo
	$(call require,APP_HOST)
	$(call require,ID)
	$(call require,NOTE)
	$(dlq_check)
	@case "$$NOTE" in *"'"*) echo "❌ NOTE não aceita aspas simples"; exit 1;; esac
	@$(DLQ) discard --id=$(ID) "--note='$$NOTE'"

# `docker logs`, e não o compose, que exigiria o API_IMAGE.
.PHONY: logs-connector
logs-connector: ## Tail dos logs do conector do WhatsApp (servidor).
	$(call require,APP_HOST)
	ssh -t $(SSH_USER)@$(APP_HOST) 'docker logs -f --tail=100 pingo-connector'

.PHONY: logs-caddy
logs-caddy: ## Tail dos logs do Caddy (servidor).
	$(call require,APP_HOST)
	ssh -t $(SSH_USER)@$(APP_HOST) 'cd $(APP_DIR) && docker compose -f docker-compose.caddy.yml logs -f --tail=100 caddy'

# ── Shells ─────────────────────────────────────────────────────────────────────
.PHONY: ssh-app
ssh-app: ## Abre SSH no servidor.
	$(call require,APP_HOST)
	ssh $(SSH_USER)@$(APP_HOST)

.PHONY: ssh-data
ssh-data: ## Abre SSH no servidor do banco.
	$(call require,DATA_HOST)
	ssh $(SSH_USER)@$(DATA_HOST)

# ── Backup (servidor do banco) ──────────────────────────────────────────────────────
# Setup de segredos (chave age, rclone R2, healthchecks.io) é manual — ver
# infra/backup/README.md. Estes alvos ligam/operam a automação depois disso.
.PHONY: backup-setup
backup-setup: ## Ativa o backup Nível 1 no servidor do banco (scripts + systemd timers). Pré: /etc/pingo/backup.env preenchido.
	$(call require,DATA_HOST)
	ssh $(SSH_USER)@$(DATA_HOST) 'mkdir -p /opt/pingo/backup-src'
	scp infra/backup/*.sh $(SSH_USER)@$(DATA_HOST):/opt/pingo/backup-src/
	ssh $(SSH_USER)@$(DATA_HOST) 'bash /opt/pingo/backup-src/install-backup.sh'

.PHONY: backup-now
backup-now: ## Roda um backup AGORA no servidor do banco (o agendado é 2x/dia) e mostra o log.
	$(call require,DATA_HOST)
	ssh $(SSH_USER)@$(DATA_HOST) 'systemctl start pingo-backup.service && sleep 2 && journalctl -u pingo-backup.service -n 25 --no-pager'

.PHONY: backup-status
backup-status: ## Timers (2x/dia + GFS) + contagem/últimos dumps no R2 (servidor do banco).
	$(call require,DATA_HOST)
	ssh $(SSH_USER)@$(DATA_HOST) 'systemctl list-timers "pingo-backup*" --no-pager; echo; . /etc/pingo/backup.env 2>/dev/null && { echo "dumps em daily/: $$(rclone lsf "$${RCLONE_REMOTE:-r2}:$${RCLONE_BUCKET:-pingo-backups}/daily/" --files-only 2>/dev/null | grep -c .) (teto $${DAILY_RETENTION_COUNT:-5})"; rclone lsl "$${RCLONE_REMOTE:-r2}:$${RCLONE_BUCKET:-pingo-backups}/daily/" 2>/dev/null | tail -5; } || echo "(rclone/remote indisponível)"'

.PHONY: backup-check
backup-check: ## Confere a invariante de retenção no R2 (0<count<=N). Sai != 0 em erro.
	$(call require,DATA_HOST)
	ssh $(SSH_USER)@$(DATA_HOST) '. /etc/pingo/backup.env 2>/dev/null; /opt/pingo/backup-check.sh'

.PHONY: restore-drill
restore-drill: ## Ensaio de restauração LOCAL (não toca prod). Uso: make restore-drill AGE_KEY=/caminho/backup-age.key
	@[ -n "$(AGE_KEY)" ] || { echo "Informe a chave PRIVADA age: make restore-drill AGE_KEY=/caminho/backup-age.key"; exit 1; }
	AGE_KEY_FILE="$(AGE_KEY)" bash infra/backup/restore-drill.sh

# ── Help ───────────────────────────────────────────────────────────────────────
.PHONY: help
help: ## Lista os alvos disponíveis.
	@echo "Pingo — infra de produção (camada avançada). O fluxo normal é o yarn:"; \
	 echo "  yarn make-tag · yarn deploy · yarn rollback · yarn monitor-status"; echo
	@echo "Alvos deste Makefile (SSH/backup/plano B) — hosts em $(DEPLOY_ENV):"
	@grep -hE '^[a-zA-Z_-]+:.*?## .*$$' $(MAKEFILE_LIST) \
	  | awk 'BEGIN{FS=":.*?## "}{printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'
