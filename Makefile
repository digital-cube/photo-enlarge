.DEFAULT_GOAL := help
.PHONY: help env install db-up db-down run test lint check format mac-check mac-sync mac-setup mac-bench mac-fetch models bench \
  build deploy service-install service-restart service-status service-logs nginx-install site-off site-password

NODE := scripts/with-node.sh
PY := cd processor && uv run --frozen
# Svaki checkout (worktree) ima svoj compose projekat, pa i svoju bazu.
PROJECT := photo-enlarge-$(shell basename "$(CURDIR)" | tr 'A-Z_' 'a-z-' | tr -cd 'a-z0-9-')
COMPOSE ?= $(shell command -v podman-compose >/dev/null 2>&1 && echo podman-compose || echo docker compose) -p $(PROJECT)

help: ## Spisak komandi
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-15s %s\n", $$1, $$2}'

env: ## Napravi .env ako ga nema
	@scripts/init-env.sh

node_modules/.package-lock.json: package.json package-lock.json server/package.json web/package.json
	$(NODE) npm ci --no-audit --no-fund
	@touch $@

install: node_modules/.package-lock.json ## Instaliraj zavisnosti

db-up: env ## Podigni PostgreSQL i sačekaj da bude spreman
	@mkdir -p var
	@# podman-compose ispisuje celu komandu, sa lozinkom: izlaz ide u fajl, a na ekran samo kraj greške
	@$(COMPOSE) up -d >var/db-up.log 2>&1 || { tail -n 3 var/db-up.log >&2; exit 1; }
	@for i in $$(seq 60); do \
	  $(COMPOSE) exec -T postgres pg_isready -q -h 127.0.0.1 -U photo_enlarge >/dev/null 2>&1 && echo "Baza je spremna" && exit 0; \
	  sleep 0.5; \
	done; echo "Baza se nije podigla; vidi: $(COMPOSE) logs postgres" >&2; exit 1

db-down: env ## Zaustavi PostgreSQL (podaci ostaju)
	@$(COMPOSE) down >/dev/null 2>&1 && echo "Baza je zaustavljena"

processor/.venv/bin/enlarge: processor/pyproject.toml processor/uv.lock
	@cd processor && uv sync --frozen --quiet
	@touch $@

run: install db-up models processor/.venv/bin/enlarge ## Servis + web
	@$(NODE) scripts/dev.sh

build: install models processor/.venv/bin/enlarge ## Izgradi web i pripremi sve što servisu treba
	@$(NODE) npm run build -w web

test: install db-up models processor/.venv/bin/enlarge ## Testovi
	@$(NODE) npm test -w server
	@$(NODE) npm test -w web
	@$(PY) pytest -q

lint: install ## Biome i provera tipova
	@$(NODE) npm run lint
	@$(NODE) npm run typecheck --workspaces
	@$(PY) ruff check .
	@$(PY) ruff format --check .

check: lint test ## lint + test

format: install ## Sredi formatiranje
	@$(NODE) npm run format
	@$(PY) ruff format .

mac-check: ## Da li je Mac dostupan preko tunela
	@scripts/mac-check.sh

mac-sync: mac-check ## Kopiraj processor/ i samples/ na Mac
	@scripts/mac.sh sync

mac-setup: mac-check ## Napravi Python okruženje i modele na Mac-u
	@scripts/mac.sh setup

mac-bench: mac-check ## Merenje na Mac-u, GPU pa procesor (nastavlja prekinuto)
	@scripts/mac.sh bench

mac-fetch: mac-check processor/.venv/bin/enlarge ## Vrati rezultate, uporedi sa serverom, dopuni docs/benchmarks.md
	@scripts/mac.sh fetch
	@$(PY) python tools/mac_report.py
	@$(NODE) npx biome format --write docs/benchmarks.md

models: ## Preuzmi modele i pretvori ih u ONNX (samo ono što nedostaje)
	@# PyTorch treba samo za konverziju, pa živi u privremenom okruženju
	@cd processor && if [ "$$(ls $${ENLARGE_MODELS_DIR:-models}/*.onnx 2>/dev/null | wc -l)" -lt 4 ]; then \
	  uv run --frozen --isolated --group convert python tools/convert_models.py; fi

bench: install models ## Izmeri brzinu i memoriju, upiši docs/benchmarks.md
	@$(PY) python tools/bench.py
	@$(NODE) npx biome format --write docs/benchmarks.md

deploy: models ## Izgradi poslednji commit i pusti ga kao javni servis (docs/deploy.md)
	@scripts/deploy.sh release

service-install: ## Instaliraj i pokreni systemd jedinice (radi i u sklopu deploy)
	@scripts/deploy.sh install

service-restart: ## Ponovo pokreni javni servis
	@systemctl --user restart photo-enlarge.service

service-status: ## Stanje javnog servisa i njegove baze
	@systemctl --user status --no-pager --lines=5 photo-enlarge.service photo-enlarge-db.service

service-logs: ## Prati log javnog servisa
	@journalctl --user -u photo-enlarge.service -n 100 -f

nginx-install: ## Pusti aplikaciju na javnu adresu, uz lozinku
	@scripts/site.sh on

site-off: ## HITNO: javna adresa odmah pokazuje „coming soon"
	@scripts/site.sh off

site-password: ## Napravi novu lozinku za javnu adresu
	@scripts/site.sh password
