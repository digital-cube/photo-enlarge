.DEFAULT_GOAL := help
.PHONY: help env install db-up db-down run test lint check format mac-check

NODE := scripts/with-node.sh
# Svaki checkout (worktree) ima svoj compose projekat, pa i svoju bazu.
PROJECT := photo-enlarge-$(shell basename "$(CURDIR)" | tr 'A-Z_' 'a-z-' | tr -cd 'a-z0-9-')
COMPOSE ?= $(shell command -v podman-compose >/dev/null 2>&1 && echo podman-compose || echo docker compose) -p $(PROJECT)

help: ## Spisak komandi
	@grep -hE '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | awk -F':.*## ' '{printf "  make %-10s %s\n", $$1, $$2}'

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

run: install db-up ## Servis + web
	@$(NODE) scripts/dev.sh

test: install db-up ## Testovi
	@$(NODE) npm test -w server

lint: install ## Biome i provera tipova
	@$(NODE) npm run lint
	@$(NODE) npm run typecheck --workspaces

check: lint test ## lint + test

format: install ## Sredi formatiranje
	@$(NODE) npm run format

mac-check: ## Da li je Mac dostupan preko tunela
	@scripts/mac-check.sh
