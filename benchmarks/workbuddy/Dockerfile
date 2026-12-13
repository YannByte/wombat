# Pass a clean, licensed checkout as the BuildKit named context "workbuddy".
# Never copy tasks, credentials or a host Codex home into this image.
FROM node:22-bookworm-slim AS cli
ARG CODEX_VERSION=0.177.1
RUN npm install --global @openai/codex@$CODEX_VERSION && codex --version

FROM python:3.12-slim-bookworm
COPY --from=cli /usr/local/bin/node /usr/local/bin/node
COPY --from=cli /usr/local/lib/node_modules/@openai /usr/local/lib/node_modules/@openai
COPY --from=ghcr.io/astral-sh/uv:0.8.22 /uv /usr/local/bin/uv
RUN apt-get update && apt-get install -y --no-install-recommends git bash ca-certificates procps \
    && rm -rf /var/lib/apt/lists/* \
    && ln -s /usr/local/lib/node_modules/@openai/codex/bin/codex.js /usr/local/bin/codex
WORKDIR /opt/workbuddy
COPY --from=workbuddy /pyproject.toml /uv.lock /LICENSE ./
COPY --from=workbuddy /src/workbuddy_bench ./src/workbuddy_bench
RUN uv sync --frozen --no-dev --no-editable \
    && uv pip install --python .venv/bin/python pytest==8.3.4 pandas==2.2.3 openpyxl==3.1.5 \
       Pillow==11.2.1 beautifulsoup4==4.13.4 pdfplumber==0.11.6 pymupdf==1.25.5 \
       python-docx==1.1.2 python-pptx==1.0.2
ENV PATH="/opt/workbuddy/.venv/bin:$PATH" HOME=/tmp/home CODEX_HOME=/tmp/home/.codex
USER 1000:1000
WORKDIR /workspace
RUN python3 -I -c "from workbuddy_bench.judge import JudgeSpec" && codex --version
