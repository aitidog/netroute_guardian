# NetRoute Guardian — Enterprise Route Table Management & Change Analysis Platform

A full-stack web application designed to automate pre/post-change routing table verification with ServiceNow integration (**Feature 1**) and perform optimal prefix summarization across multi-vendor network devices (**Feature 2**).

> **Documentation**:
> - [System Architecture & Deployment Design](doc/architecture.md)
> - [Pipeline Design, Algorithms, Extensibility & Configurable Conditions](doc/pipeline-design.md)
> - [Device Collection & Pipeline Performance Report](doc/performance-benchmark.md)

---

## Architecture Overview

- **Frontend**: React 18 + Vite 6 + TypeScript + Tailwind CSS (served by Nginx in Docker Compose, proxying `/api`), featuring `IMPORTANT` route highlighting, color-coded route-entry diffs (red removed / green added / muted unchanged), multi-criteria filtering, and one-click row-expanded CSV export
- **Backend**: Python 3.12 + FastAPI (100% `async` routes) + native SQLAlchemy 2.0 **`AsyncEngine` / `AsyncSession`** (`psycopg` async / `aiosqlite`) + APScheduler, managed with **`uv`**, enforcing strict **Async Route → Service → Repository** layering
- **Database**: PostgreSQL 16 (relational workflow & rule tables + portable SQLAlchemy `JSON` columns for route snapshots and reports, also compatible with async SQLite in tests)
- **Email Delivery**: Async SMTP (`aiosmtplib`) + Jinja2 HTML report templates (with collapsed-by-default pure-HTML `<details>` route-path diffs) + row-expanded RFC 4180 CSV attachment (`csv_exporter.py`), paired with **Mailpit** in Docker Compose so delivered emails can be inspected live at `http://localhost:8025`
- **Concurrency Model**:
  - **Device Collection (I/O-bound)**: `ConcurrentDeviceCollector` uses bounded `asyncio.Semaphore` + per-device timeout + partial-failure isolation across all CIs in a Change Request, offloading blocking I/O and parsing to worker threads.
  - **Comparison & Summarization Pipelines (CPU-bound)**: Pure, picklable single-responsibility pipelines offloaded via `PipelineExecutor` (`ProcessPoolExecutor`) to utilize multiple CPU cores without blocking the FastAPI event loop.
  - **Scheduler Concurrency Safety**: Async PostgreSQL `SELECT ... FOR UPDATE SKIP LOCKED` guarantees idempotent `T - 1h` pre-capture job claiming across replicas.

---

## Core Pipelines (Single Responsibility)

### Feature 1 — Comparison Pipeline (`backend/app/pipelines/comparison/`)
1. **`NormalizeStage`**: Canonicalize CIDRs and aggregate multi-path entries by `(VRF, Prefix)`.
2. **`DiffStage`**: Objective set/multiset (`Counter`) diff producing `removed`, `added`, `changed`, and exact path deltas.
3. **`ImportanceClassifierStage`**: Pluggable rules — `LargePrefixRule` (`mask <= /20` removed/changed) and `PreSpecifiedRouteRule` (exact match against user-managed watchlist).
4. **`NetworkAnalysisStage`**: Pluggable evidence-based analyzers (no speculative live-forwarding claims):
   - `LpmFallbackAnalyzer`: Checks post-change candidate covering supernets and observable recorded egress (explicitly flagging blank SD-WAN CSV egress as `covering_supernet_egress_unknown`).
   - `PathSelectionAnalyzer`: Compares lowest recorded `(AD, Metric, PeerPriority)` tiers, entry-count deltas, and per-interface recorded next-hop changes.
   - `ImpactAssessmentAnalyzer`: Computes affected IP space and internal risk metadata used for deterministic sorting (subjective `Severity` labels are omitted from the Web UI, HTML email, and CSV export in favor of `IMPORTANT` highlighting).
5. **`ReportAssemblyStage`**: Executive summary, prefix + entry-level deltas, prioritized `IMPORTANT` / normal sections, human-readable explanations, and stage timing telemetry.

### Feature 2 — Route Summary Pipeline (`backend/app/pipelines/summary/`)
1. **`FilterNormalizeStage`**: Excludes `0.0.0.0/0` (and `::/0`), canonicalizes CIDRs, deduplicates per VRF.
2. **`PrefixCollapseStage`**: Sorted monotonic stack retaining broadest existing covering prefixes and folding all covered sub-prefixes.
3. **`SupernetSuggestionStage`**: Optional adjacent CIDR aggregation suggestions via `ipaddress.collapse_addresses`.
4. **`SummaryFormatStage`**: Splits output into `summary_routes`, `remaining_routes`, and compression statistics.

---

## Performance & Concurrency Standards

Measured on a **2 vCPU (`x86_64`) / 2 GB RAM Linux** baseline via [backend/scripts/benchmark_performance.py](backend/scripts/benchmark_performance.py) (full per-stage breakdown and methodology in [doc/performance-benchmark.md](doc/performance-benchmark.md)):

```mermaid
xychart-beta
    title "Pipeline Latency vs Route Entries (2 vCPU x86_64) — Bars: Feature 1 Compare | Line: Feature 2 Core Summary"
    x-axis ["4.4k", "20k", "50k", "100k"]
    y-axis "Latency (ms)" 0 --> 4000
    bar [190, 774, 2054, 3543]
    line [44, 379, 904, 1661]
```

| Subsystem & Workload | Target SLO | Measured (2 vCPU Baseline) | Planning Unit Ratio |
| :--- | :--- | :--- | :--- |
| **Concurrent Device Collection** (50 devices @ 200 ms RTT, `Semaphore=10`) | `< 2,000 ms` (cap = 10) | **1,007.1 ms** (`9.93x` vs serial) | ~50 devices/s per 10 semaphore slots |
| **Feature 1 Comparison** (`4,442` routes) | `< 500 ms` · `< 10 MB` heap | **190.1 ms** · `2.58 MB` (`2.6x` margin) | ~350–410 ms & ~5.8 MB per 10k routes |
| **Feature 1 Comparison** (`100,000` routes) | `< 5,000 ms` · `< 128 MB` heap | **3,543.1 ms** · `58.08 MB` | ~17 comparisons/min per vCPU @ 100k |
| **Feature 2 Route Summary** (`4,411` routes, core) | `< 200 ms` · `< 5 MB` heap | **44.2 ms** · `1.22 MB` (`4.5x` margin) | ~165–190 ms & ~4.6 MB per 10k routes |
| **Feature 2 Route Summary** (`100,000` routes, core) | `< 2,500 ms` · `< 96 MB` heap | **1,661.3 ms** · `46.07 MB` | ~36 summaries/min per vCPU @ 100k |

---

## Preparing Sample Data (`backend/sample_data/`)

> **Why isn't sample CSV data committed to Git?**  
> Real network routing exports often contain sensitive internal IP plans and topology details, so `backend/sample_data/*.csv` is excluded via `.gitignore`. Place your own sample CSV files locally as described below, or run `cd backend && uv run python scripts/generate_synthetic_sample_data.py` to generate an equal-volume synthetic RFC 1918 dataset (`pytest` also falls back to this synthetic generator automatically when local CSVs are absent).

### 1. Target Directory & Expected Filenames

Place the two routing table CSV files in **`backend/sample_data/`**:

```text
backend/
└── sample_data/
    ├── .gitkeep
    ├── subnetsExample_beforeChange.csv   # Pre-change routing table snapshot
    └── subnetsExample_afterChange.csv    # Post-change routing table snapshot (also used by Feature 2 demo)
```

| File Path | Used By |
| :--- | :--- |
| `backend/sample_data/subnetsExample_beforeChange.csv` | EdgeConnect demo device `uec-abc-prd01` (`pre_change` phase), `/api/v1/comparisons/demo-csv`, and `pytest` EdgeConnect fixtures |
| `backend/sample_data/subnetsExample_afterChange.csv` | EdgeConnect demo device `uec-abc-prd01` (`post_change` & `adhoc` phases), `/api/v1/comparisons/demo-csv`, `/api/v1/route-summary/demo-csv`, and `pytest` |

*(Optional)* If you run via Docker Compose and prefer not to rebuild the image when swapping CSV files, you can bind-mount a host directory to `/app/sample_data` on the `backend` service or override `SAMPLE_DATA_DIR`.

### 2. CSV Format Specification (Aruba EdgeConnect / Silver Peak Export Format)

- **Encoding**: UTF-8 (with or without UTF-8 BOM — the parser automatically strips `\ufeff`).
- **Delimiter**: Standard RFC 4180 comma-separated values (`.csv`). Cells containing commas (such as `"50 (AD:15, PP:7)"`) **must** be enclosed in double quotes.
- **Multi-path support**: Multiple rows may share the same `Subnet/Mask` (representing ECMP or primary/backup paths with different metrics, ADs, or next-hops).

| Column Header | Required | Accepted Header Aliases | Format & Semantics |
| :--- | :---: | :--- | :--- |
| `Appliance` | Optional | `Device` | Source appliance hostname (e.g. `uec-abc-prd01`). |
| `Subnet/Mask` | **Yes** | `Prefix`, `Subnet`, `Network` | Valid IPv4 or IPv6 CIDR notation (e.g. `10.127.0.0/16`, `0.0.0.0/0`). Non-strict host bits are canonicalized automatically. |
| `Next Hop` | Optional | `NextHop` | Next-hop IP address (e.g. `10.162.183.217`). Leave empty for SD-WAN fabric overlay routes. |
| `Interface` | Optional | — | Outgoing interface name (e.g. `lan0`, `twan0`, `wan0`). Leave empty for SD-WAN fabric overlay routes. |
| `Metric` | Optional | — | Numeric metric or EdgeConnect string: `<metric>`, `<metric> (AD:<ad>)`, or `"<metric> (AD:<ad>, PP:<pp>)"`. Lower `(AD, Metric, PP)` indicates higher route preference. |
| `VRF` | Optional | `Segment` | Routing table / VRF isolation domain. Defaults to `default` when omitted. |
| `Protocol` | Optional | — | Routing protocol source (e.g. `bgp`, `ospf`, `static`). Defaults strictly to `unknown` when omitted (never heuristically inferred). |

#### Minimal Synthetic Example

If you do not have real EdgeConnect Orchestrator exports, you can create minimal test CSVs immediately:

**`backend/sample_data/subnetsExample_beforeChange.csv`**
```csv
Appliance,Subnet/Mask,Next Hop,Interface,Metric
uec-abc-prd01,0.0.0.0/0,10.162.183.217,lan0,50 (AD:1)
uec-abc-prd01,0.0.0.0/0,194.20.1.5,twan0,52 (AD:251)
uec-abc-prd01,10.127.0.0/16,,,"50 (AD:15, PP:7)"
uec-abc-prd01,10.127.0.0/16,,,150 (AD:15)
uec-abc-prd01,10.132.0.0/14,,,50 (AD:15)
uec-abc-prd01,10.76.12.0/23,,,50 (AD:15)
uec-abc-prd01,10.64.0.0/12,,,50 (AD:15)
uec-abc-prd01,10.1.0.0/16,,,50 (AD:15)
uec-abc-prd01,10.1.1.0/24,,,50 (AD:15)
```

**`backend/sample_data/subnetsExample_afterChange.csv`**
```csv
Appliance,Subnet/Mask,Next Hop,Interface,Metric
uec-abc-prd01,0.0.0.0/0,10.162.183.217,lan0,50 (AD:1)
uec-abc-prd01,0.0.0.0/0,194.20.1.1,twan0,52 (AD:251)
uec-abc-prd01,10.127.0.0/16,,,150 (AD:15)
uec-abc-prd01,10.127.0.0/16,,,200 (AD:15)
uec-abc-prd01,10.64.0.0/12,,,50 (AD:15)
uec-abc-prd01,10.1.0.0/16,,,50 (AD:15)
uec-abc-prd01,10.1.1.0/24,,,50 (AD:15)
uec-abc-prd01,10.156.43.128/25,,,50 (AD:15)
```

### 3. Other Supported Input Formats (Ad-hoc Upload & Paste)

In addition to EdgeConnect CSV exports, the **Ad-hoc CSV Compare** and **Route Summary** pages automatically detect and parse:
- **Cisco Nexus (`NX-OS`)**: Raw `show ip route vrf all` CLI output (including VRF headers and multi-path `*via` entries).
- **Cisco Router (`IOS` / `IOS-XE`)**: Raw `show ip route` CLI output (including connected routes and indented ECMP continuation lines).
- **Plain CIDR List**: One CIDR prefix per line (comments starting with `#` are ignored), useful for quick Feature 2 route summarization tests.

*(Note: The built-in simulated Cisco Nexus `nx-dc1-core01` and Cisco Router `rtr-hq-wan01` devices use self-contained synthetic CLI fixtures in `backend/app/adapters/devices/mock_fixtures.py` and work immediately even without CSV files.)*

---

## Quick Start (Docker Compose)

1. Place your sample CSV files in `backend/sample_data/` (see section above).
2. Start the full 4-container stack:

```bash
docker compose up --build
```

Once running:
- **Web UI**: http://localhost:3000
- **Backend OpenAPI Docs**: http://localhost:8000/docs
- **Mailpit Web Inbox (HTML Email Reports)**: http://localhost:8025

---

## Running Tests Locally

### Backend (`uv` + `pytest` + `ruff`)
```bash
cd backend
uv sync
uv run pytest -v
uv run ruff check app tests scripts
```

> **Note**: When `subnetsExample_beforeChange.csv` and `subnetsExample_afterChange.csv` are not present in `backend/sample_data/` (or when `CI_SYNTHETIC_SAMPLE_DATA=1` is set), `backend/tests/conftest.py` automatically generates an equal-volume synthetic dataset via `backend/scripts/generate_synthetic_sample_data.py`, so all 35 tests pass out of the box.

### Frontend (`Vitest` + React Testing Library)
```bash
cd frontend
npm install
npm test
npm run build
```
