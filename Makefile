.PHONY: setup dev test compose-up compose-down

setup:
	python -m venv .venv
	.venv/Scripts/python -m pip install -r requirements.txt

dev:
	npm run dev

test:
	python -m pytest

compose-up:
	docker compose up --build

compose-down:
	docker compose down

