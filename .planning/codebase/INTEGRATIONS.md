# External Integrations

**Analysis Date:** 2026-03-14

## APIs & External Services

**None detected** - KORPIS does not integrate with external APIs or cloud services.

## Data Storage

**Databases:**
- None - Application uses local file system only

**File Storage:**
- Local filesystem only
  - Text corpora stored as `.txt` files in `txt/` directory and root
  - Models persisted via Python pickle format
  - Legacy JSON export capability available

**Caching:**
- Pickle-based model persistence (not dynamic cache, but serialized model storage)
  - `models.pkl` - Dictionary of trained markovify Text objects indexed by model ID
  - `mods.pkl` - Alternative/backup model storage
  - `choices.txt` - Pickled list of (name, id) tuples for CLI display

## Authentication & Identity

**Auth Provider:**
- None - Application is CLI-only with no authentication layer

## Monitoring & Observability

**Error Tracking:**
- None

**Logs:**
- Console output only via print() and termcolor.cprint()
- No structured logging framework
- Status messages printed to stdout (e.g., "complete" in model creation workflows)

## CI/CD & Deployment

**Hosting:**
- Local execution only - no hosting platform integration

**CI Pipeline:**
- None

## Environment Configuration

**Required env vars:**
- None explicitly required
- Hardcoded path reference: `/usr/local/lib/python3.8/site-packages` may need adjustment per system

**Secrets location:**
- Not applicable - no API keys or credentials used

## Webhooks & Callbacks

**Incoming:**
- None

**Outgoing:**
- None

## Data Input/Output Formats

**Input:**
- Plain text files (`.txt`) - Source corpora read as-is
- Pickle files (`.pkl`) - Pre-trained model dictionaries
- User input via interactive CLI prompts

**Output:**
- Generated text to stdout
- Pickle files (`.pkl`) - Serialized models saved by `kv.newmodel()`
- JSON files (`.json`) - Legacy model export format (via `k3.py`, `kjson.py`)
- Text samples saved as numbered files (`1.txt`, `2.txt`, etc.)

---

*Integration audit: 2026-03-14*
