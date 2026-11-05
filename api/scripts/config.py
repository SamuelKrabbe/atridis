"""Caminhos, ids do Drive e nomes de pastas usados pela sincronização"""
from pathlib import Path

# api/ (este arquivo está em api/scripts/)
PROJECT_ROOT = Path(__file__).resolve().parents[1]

GOOGLE_DRIVE_ROOT_FOLDER_ID = "1HxiYILFm0lO_kv2UkxVuadOVIAmcQ8oM"

# Chave da conta de serviço dos dois clientes. Fica fora do git: um checkout
# novo precisa recebê-la antes de sincronizar.
GOOGLE_CREDENTIALS = PROJECT_ROOT / "scripts" / "sync" / "credentials.json"

DATA_OUTPUT = PROJECT_ROOT / "data"

# As abas desta pasta vão direto para data/<name>, o único layout que
# DataLoader.from_csvs lê; as outras pastas ganham um diretório por planilha.
INSTANCE_FOLDER = "default"

# Subpastas da raiz do Drive que a sincronização copia para data/. Não inclua
# data/tests: seus fixtures são feitos no repositório (por
# scripts/build_test_datasets.py ou à mão) e a sincronização os apagaria.
ALLOWED_FOLDERS = (
    INSTANCE_FOLDER,
)
