# SMOR 3D — Medição AR sem Contacto & Análise de Feridas (TIME / SClínico)

Aplicação clínica completa (Web App / PWA Mobile-First + Microserviço Python FastAPI) para:
1. **Medição 3D sem tocar no utente**: Projeção pinhole $(X, Y, Z)$, reconstrução por mínimos quadrados do **plano virtual da pele saudável** (teto da cratera) e **Triangulação de Delaunay 3D** para cálculo real de Comprimento, Largura, Profundidade Máxima ($\text{cm}$), Área de Superfície 3D ($\text{cm}^2$) e Volume Cavitário ($\text{cm}^3$).
2. **Cálculo Automático da % de "Lixo" vs. Tecido Saudável (RYB / TIME)**: Fusão colorimétrica nos espaços **CIELAB + HSV** com supressão de reflexos especulares de humidade, ponderada pela área 3D real de cada píxel:
   - ⚫ **Necrose / Escara** (Preto / Castanho escuro)
   - 🟡 **Fibrina / Esfacelo** (Amarelo / Esbranquiçado húmido aderente)
   - 🔴 **Granulação** (Vermelho vivo vascularizado)
   - 🌸 **Epitelização** (Rosa claro nacarado nos bordos)
3. **RAG Vetorial (`vector(1536)`) + Geração Automática SClínico**: Cruzamento com o catálogo dinâmico de diretrizes **DGS / EPUAP / IWGDF** e geração imediata do texto técnico para o diário de enfermagem.

## Como Executar

### Opção A — Arranque Local Imediato (Sem precisar de Docker)
```powershell
.\start_smor.ps1
```
- **Web App / PWA**: http://localhost:5173
- **API Docs (Swagger FastAPI)**: http://localhost:8000/docs

### Opção B — Com PostgreSQL 16 + `pgvector` em Docker
```powershell
docker compose up -d
$env:DATABASE_URL="postgresql://smor_admin:smor_secure_password@localhost:5432/smor_wounds_3d"
.\start_smor.ps1
```
O esquema completo PostgreSQL + `pgvector` encontra-se em `sql/schema_pgvector.sql`.
